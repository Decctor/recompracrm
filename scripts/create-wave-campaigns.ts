import "dotenv/config";
import { createCampaign, CreateCampaignWithInlineCouponInputSchema } from "@/app/api/campaigns/route";
import { assertWhatsappPhoneCanSendCampaigns } from "@/lib/campaigns/dispatch/interruption";
import { resolveCampaignAudienceClientIds } from "@/lib/campaigns/filters";
import type { TCampaignFiltersTree } from "@/schemas/campaigns";
import { db } from "@/services/drizzle";
import { campaigns, clients, messageTemplates, whatsappConnectionPhones, whatsappConnections } from "@/services/drizzle/schema";
import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";

// Cria uma campanha de USO ÚNICO por onda, todas com o mesmo template e o filtro FATIA com a mesma
// divisão: faixas que não se cruzam garantem que nenhum cliente receba duas ondas. O envio é o do
// motor normal (relógio no bloco agendado → expansão → envio), sem lotes manuais.
//
// Uso:
//   npx tsx ./scripts/create-wave-campaigns.ts --org <id> --template <nome> --title "Reinauguração Ituiutaba" \
//     --seed reinauguracao-dez --waves 2026-12-09@18:00:0-25,2026-12-10@18:00:25-50,2026-12-11@19:00:50-100
//   (sem --apply: só simula — audiência de cada onda, sobreposição e o que seria criado)
//   --apply      cria as campanhas (inativas, a menos que --activate)
//   --activate   cria ativas, ou ativa as já criadas com o mesmo título. Ativa = o relógio dispara no
//                bloco do dia. SÓ depois que o filtro FATIA estiver em produção: o código antigo não
//                conhece a condição e mandaria para a base inteira.
//   --author <id> autor das campanhas (padrão: autor do template)
//   --phone <id>  telefone de conexão (padrão: o único número ativo da org com o template aprovado)

type TWave = { index: number; dateKey: string; block: string; inicio: number; fim: number };

function readArgument(name: string) {
	const index = process.argv.indexOf(name);
	return index >= 0 ? process.argv[index + 1] : undefined;
}

function requireArgument(name: string) {
	const value = readArgument(name);
	if (!value) throw new Error(`Informe ${name}.`);
	return value;
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

function parseWaves(raw: string): TWave[] {
	const waves = raw.split(",").map((part, index) => {
		const match = part.trim().match(/^(\d{4}-\d{2}-\d{2})@(\d{2}:00)(?::|\/)(\d{1,3})-(\d{1,3})$/);
		if (!match) throw new Error(`Onda inválida "${part}". Formato: AAAA-MM-DD@HH:00:inicio-fim`);
		return { index: index + 1, dateKey: match[1], block: match[2], inicio: Number(match[3]), fim: Number(match[4]) };
	});
	const sorted = [...waves].sort((a, b) => a.inicio - b.inicio);
	for (let i = 1; i < sorted.length; i++) {
		if (sorted[i].inicio < sorted[i - 1].fim)
			throw new Error(`Faixas se cruzam: ${sorted[i - 1].inicio}-${sorted[i - 1].fim} e ${sorted[i].inicio}-${sorted[i].fim}.`);
	}
	return waves;
}

function waveTitle(baseTitle: string, wave: TWave) {
	const [year, month, day] = wave.dateKey.split("-").map(Number);
	const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
	return `${baseTitle} · Onda ${wave.index} (${weekday} ${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")})`;
}

function sliceFilter(seed: string, wave: TWave): TCampaignFiltersTree {
	return {
		tipo: "GRUPO",
		operador: "AND",
		itens: [{ tipo: "CONDICAO", condicao: { tipo: "FATIA", configuracao: { semente: seed, inicio: wave.inicio, fim: wave.fim } } }],
	};
}

type TTemplatePhoneMetadata = { porNumeroTelefone?: Record<string, { status?: string | null }> };

async function resolvePhone(organizationId: string, template: typeof messageTemplates.$inferSelect, phoneArgument?: string) {
	const approved = Object.entries((template.metadados as TTemplatePhoneMetadata | null)?.porNumeroTelefone ?? {})
		.filter(([, state]) => state?.status === "APROVADO")
		.map(([phoneId]) => phoneId);
	const candidates = phoneArgument ? approved.filter((id) => id === phoneArgument) : approved;
	if (candidates.length === 0)
		throw new Error(`Template ${template.nome} não está aprovado ${phoneArgument ? `no telefone ${phoneArgument}` : "em nenhum número"}.`);
	const phones = await db
		.select({ id: whatsappConnectionPhones.id, numero: whatsappConnectionPhones.numero, organizacaoId: whatsappConnections.organizacaoId })
		.from(whatsappConnectionPhones)
		.innerJoin(whatsappConnections, eq(whatsappConnections.id, whatsappConnectionPhones.conexaoId))
		.where(and(inArray(whatsappConnectionPhones.id, candidates), isNull(whatsappConnectionPhones.dataDesativacao)));
	const own = phones.filter((phone) => phone.organizacaoId === organizationId);
	if (own.length !== 1) throw new Error(`Esperava 1 número ativo da organização com o template aprovado; achei ${own.length}. Use --phone.`);
	return own[0];
}

async function main() {
	const organizationId = requireArgument("--org");
	const templateName = requireArgument("--template");
	const baseTitle = requireArgument("--title");
	const seed = requireArgument("--seed");
	const waves = parseWaves(requireArgument("--waves"));
	const apply = process.argv.includes("--apply");
	const activate = process.argv.includes("--activate");

	const template = await db.query.messageTemplates.findFirst({
		where: and(eq(messageTemplates.organizacaoId, organizationId), eq(messageTemplates.nome, templateName)),
	});
	if (!template) throw new Error(`Template ${templateName} não encontrado na organização.`);
	const phone = await resolvePhone(organizationId, template, readArgument("--phone"));
	const authorId = readArgument("--author") ?? template.autorId;

	console.log(`Organização ${organizationId} · template ${template.nome} · número ${phone.numero} (${phone.id}) · divisão "${seed}"`);

	const withPhone = new Set(
		(
			await db
				.select({ id: clients.id })
				.from(clients)
				.where(and(eq(clients.organizacaoId, organizationId), isNotNull(clients.telefone)))
		).map((row) => row.id),
	);
	const seen = new Map<string, number>();
	for (const wave of waves) {
		const ids = await resolveCampaignAudienceClientIds({ organizationId, segmentations: [], filters: sliceFilter(seed, wave) });
		let overlap = 0;
		for (const id of ids) {
			if (seen.has(id)) overlap++;
			seen.set(id, wave.index);
		}
		const reachable = ids.filter((id) => withPhone.has(id)).length;
		console.log(
			`  Onda ${wave.index}: ${wave.dateKey} ${wave.block} · faixa ${wave.inicio}–${wave.fim}% · ${ids.length} clientes (${reachable} com telefone) · repetidos em ondas anteriores: ${overlap}`,
		);
		if (overlap > 0) throw new Error("Sobreposição entre ondas; nada foi criado.");
	}

	for (const wave of waves) {
		const titulo = waveTitle(baseTitle, wave);
		const existing = await db.query.campaigns.findFirst({ where: and(eq(campaigns.organizacaoId, organizationId), eq(campaigns.titulo, titulo)) });
		if (existing) {
			if (activate && apply && !existing.ativo) {
				await assertWhatsappPhoneCanSendCampaigns(existing.whatsappConexaoTelefoneId);
				await db.update(campaigns).set({ ativo: true }).where(eq(campaigns.id, existing.id));
				console.log(`  ✓ ativada: ${titulo} (${existing.id})`);
			} else {
				console.log(`  = já existe: ${titulo} (${existing.id}, ${existing.ativo ? "ativa" : "inativa"})`);
			}
			continue;
		}
		const input = CreateCampaignWithInlineCouponInputSchema.parse({
			campaign: {
				ativo: activate,
				titulo,
				descricao: `Onda ${wave.index} de ${waves.length} do disparo "${baseTitle}" (template ${template.nome}). Fatia ${wave.inicio}–${wave.fim}% da divisão "${seed}": nenhuma outra onda fala com estes clientes.`,
				gatilhoTipo: "USO-UNICO",
				gatilhoUsoUnicoDataReferencia: wave.dateKey,
				execucaoAgendadaMedida: "DIAS",
				execucaoAgendadaValor: 0,
				execucaoAgendadaBloco: wave.block,
				permitirRecorrencia: false,
				limiteEnviosSemanais: null,
				whatsappConexaoTelefoneId: phone.id,
				whatsappTemplateId: template.id,
				atribuicaoModelo: "LAST_TOUCH",
				atribuicaoJanelaDias: 7,
				filtros: sliceFilter(seed, wave),
			},
			segmentations: [],
		});
		if (!apply) {
			console.log(`  · criaria${activate ? " ATIVA" : " inativa"}: ${titulo}`);
			continue;
		}
		const result = await createCampaign({ input, organizationId, authorId });
		console.log(`  ✓ criada${activate ? " ATIVA" : " inativa"}: ${titulo} (${result.data.insertedId})`);
	}
	if (!apply) console.log("\nSimulação. Rode de novo com --apply para criar.");
}

main()
	.then(() => process.exit(0))
	.catch((error) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	});
