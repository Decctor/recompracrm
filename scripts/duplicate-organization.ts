import "@/utils/scripts/load-next-env";

import { generateOrganizationPoiQrCodes } from "@/lib/organizations/poi-qr-codes";
import { getUniqueOrganizationSlug } from "@/lib/organizations/slug-server";
import type { TMessageTemplateContent } from "@/schemas/message-templates";
import { connection, db } from "@/services/drizzle";
import {
	accountsCharts,
	cashbackProgramPrizes,
	cashbackPrograms,
	financialAccounts,
	messageTemplates,
	organizationMembers,
	organizations,
	sellers,
	utils,
} from "@/services/drizzle/schema";
import { and, eq, isNull, or } from "drizzle-orm";

/**
 * Duplica o CADASTRO de uma organização para outra unidade (outro CNPJ): mesma configuração, mesma
 * equipe, mesma marca — nenhum dado de operação. A unidade nova começa vazia de clientes e vendas.
 *
 * Copia (com ids novos e todas as referências internas remapeadas):
 *   - a organização: logo, cores, nicho/canais, `configuracao` (recursos, preferências e os
 *     defaults de pagamento/contabilidade, que apontam para contas da própria org), `poiConfiguracao`,
 *     plano e período de teste. QR codes do POI são gerados de novo (carregam o id da org);
 *   - plano de contas (árvore) e contas financeiras;
 *   - vendedores e membros (mesmos usuários, mesmas permissões);
 *   - utils (CONFIG_RFM etc.);
 *   - programas de cashback e recompensas que não dependem de produto (produtos não são copiados);
 *   - templates de mensagem como RASCUNHO, sem o vínculo com números da Meta: cada número aprova
 *     o template de novo (o handle de mídia é efêmero e refeito na submissão).
 *
 * NÃO copia: clientes e tudo que depende deles (vendas, saldos, interações, eventos), campanhas
 * (apontam para número e template da origem), conexão WhatsApp (token/WABA da unidade de origem),
 * convites, arquivos, integrações, configuração fiscal (é por CNPJ), Stripe/cobrança manual/
 * isenção/cortesia (decisão comercial por unidade) e o vínculo com o Control (o cron horário cria).
 *
 * Por padrão só SIMULA: executa tudo dentro de uma transação e desfaz no fim, então a simulação
 * valida constraints de verdade. `--apply` grava.
 *
 * Uso:
 *   npx tsx --conditions=react-server ./scripts/duplicate-organization.ts --from=<id|slug> \
 *     --nome="..." --cnpj="00.000.000/0000-00" [--slug=...] [--telefone=...] [--email=...] \
 *     [--cep=...] [--estado=GO] [--cidade=...] [--bairro=...] [--logradouro=...] [--numero=...] [--complemento=...] \
 *     [--skip-templates=nome_a,nome_b] [--apply]
 */

const LOG = "[DUPLICATE ORG]";

class DryRunRollback extends Error {}

function getArgValue(name: string) {
	const prefix = `--${name}=`;
	return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length) ?? null;
}

function requireArg(name: string) {
	const value = getArgValue(name)?.trim();
	if (!value) throw new Error(`Informe --${name}.`);
	return value;
}

function onlyDigits(value: string) {
	return value.replace(/\D/g, "");
}

function formatCnpj(value: string) {
	const digits = onlyDigits(value);
	if (digits.length !== 14) throw new Error(`CNPJ inválido: ${value}`);
	return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
}

/** Troca, em qualquer profundidade, toda string que seja um id copiado pelo id novo. */
function remapIds<T>(value: T, idMap: Map<string, string>): T {
	if (typeof value === "string") return (idMap.get(value) ?? value) as T;
	if (Array.isArray(value)) return value.map((item) => remapIds(item, idMap)) as T;
	if (value && typeof value === "object" && !(value instanceof Date)) {
		return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, remapIds(item, idMap)])) as T;
	}
	return value;
}

/** Pais antes dos filhos, para a FK de `idContaPai` existir na hora do insert. */
function sortParentsFirst<T extends { id: string; idContaPai: string | null }>(rows: T[]) {
	const byId = new Map(rows.map((row) => [row.id, row]));
	const sorted: T[] = [];
	const visited = new Set<string>();
	const visit = (row: T) => {
		if (visited.has(row.id)) return;
		visited.add(row.id);
		const parent = row.idContaPai ? byId.get(row.idContaPai) : undefined;
		if (parent) visit(parent);
		sorted.push(row);
	};
	for (const row of rows) visit(row);
	return sorted;
}

async function main() {
	const apply = process.argv.includes("--apply");
	const from = requireArg("from");
	const nome = requireArg("nome");
	const cnpj = formatCnpj(requireArg("cnpj"));
	const skipTemplates = new Set(
		(getArgValue("skip-templates") ?? "")
			.split(",")
			.map((name) => name.trim())
			.filter(Boolean),
	);

	const source = await db.query.organizations.findFirst({
		where: or(eq(organizations.id, from), eq(organizations.slug, from)),
	});
	if (!source) throw new Error(`Organização de origem não encontrada: ${from}`);

	const cnpjInUse = await db.query.organizations.findFirst({
		where: eq(organizations.cnpj, cnpj),
		columns: { id: true, nome: true },
	});
	if (cnpjInUse) throw new Error(`O CNPJ ${cnpj} já está cadastrado na organização ${cnpjInUse.nome} (${cnpjInUse.id}).`);

	const slug = await getUniqueOrganizationSlug({ base: getArgValue("slug") || nome });
	const newOrganizationId = crypto.randomUUID();
	const idMap = new Map<string, string>([[source.id, newOrganizationId]]);

	console.log(`${LOG} Origem: ${source.nome} (${source.id}) · CNPJ ${source.cnpj}`);
	console.log(`${LOG} Destino: ${nome} · CNPJ ${cnpj} · slug ${slug} · id ${newOrganizationId}`);
	console.log(`${LOG} Modo: ${apply ? "APLICAR" : "SIMULAÇÃO (nada é gravado)"}`);

	const summary: Record<string, number> = {};

	try {
		await db.transaction(async (tx) => {
			// 1. Organização. Primeiro sem `configuracao` remapeada: os ids das contas ainda não existem.
			const {
				id: _id,
				dataInsercao: _dataInsercao,
				stripeConta: _stripeConta,
				stripeCustomerId: _stripeCustomerId,
				stripeSubscriptionId: _stripeSubscriptionId,
				stripeSubscriptionStatus: _stripeSubscriptionStatus,
				stripeSubscriptionStatusUltimaAlteracao: _stripeSubscriptionStatusUltimaAlteracao,
				assinaturaPeriodoPagoFim: _assinaturaPeriodoPagoFim,
				assinaturaAcessoProvisorioFim: _assinaturaAcessoProvisorioFim,
				assinaturaCobranca: _assinaturaCobranca,
				assinaturaManualPagoFim: _assinaturaManualPagoFim,
				assinaturaIsenta: _assinaturaIsenta,
				assinaturaCortesiaFim: _assinaturaCortesiaFim,
				assinaturaConcessaoMotivo: _assinaturaConcessaoMotivo,
				assinaturaConcessaoAutorId: _assinaturaConcessaoAutorId,
				assinaturaConcessaoData: _assinaturaConcessaoData,
				dealId: _dealId,
				integracaoTipo: _integracaoTipo,
				integracaoConfiguracao: _integracaoConfiguracao,
				integracaoDataUltimaSincronizacao: _integracaoDataUltimaSincronizacao,
				fiscalProvedor: _fiscalProvedor,
				fiscalEmissaoAutomatica: _fiscalEmissaoAutomatica,
				fiscalConfiguracao: _fiscalConfiguracao,
				pagamentoProvedor: _pagamentoProvedor,
				pagamentoConfiguracao: _pagamentoConfiguracao,
				poiQrCodeKioskDataUrl: _poiQrCodeKioskDataUrl,
				poiQrCodeMobileDataUrl: _poiQrCodeMobileDataUrl,
				...copiedOrganization
			} = source;

			await tx.insert(organizations).values({
				...copiedOrganization,
				id: newOrganizationId,
				nome,
				slug,
				cnpj,
				telefone: getArgValue("telefone") ?? source.telefone,
				email: getArgValue("email") ?? source.email,
				localizacaoCep: getArgValue("cep"),
				localizacaoEstado: getArgValue("estado"),
				localizacaoCidade: getArgValue("cidade"),
				localizacaoBairro: getArgValue("bairro"),
				localizacaoLogradouro: getArgValue("logradouro"),
				localizacaoNumero: getArgValue("numero"),
				localizacaoComplemento: getArgValue("complemento"),
				// Integração e ERP ficam desligados até a unidade conectar os seus.
				dadosViaIntegracoes: false,
				dadosViaERP: false,
				dataOnboardingConclusao: source.dataOnboardingConclusao ? new Date() : null,
				...(await generateOrganizationPoiQrCodes({ orgId: newOrganizationId })),
			});
			summary.organizations = 1;

			// 2. Plano de contas (árvore) e contas financeiras.
			const sourceAccountCharts = await tx.select().from(accountsCharts).where(eq(accountsCharts.organizacaoId, source.id));
			for (const account of sourceAccountCharts) idMap.set(account.id, crypto.randomUUID());
			for (const { dataInsercao: _d, ...account } of sortParentsFirst(sourceAccountCharts)) {
				await tx.insert(accountsCharts).values({
					...account,
					id: idMap.get(account.id) as string,
					organizacaoId: newOrganizationId,
					idContaPai: account.idContaPai ? (idMap.get(account.idContaPai) ?? null) : null,
				});
			}
			summary.accountsCharts = sourceAccountCharts.length;

			const sourceFinancialAccounts = await tx.select().from(financialAccounts).where(eq(financialAccounts.organizacaoId, source.id));
			for (const { dataInsercao: _d, ...account } of sourceFinancialAccounts) {
				const newId = crypto.randomUUID();
				idMap.set(account.id, newId);
				await tx.insert(financialAccounts).values({
					...remapIds(account, idMap),
					id: newId,
					organizacaoId: newOrganizationId,
					// Saldo de abertura é da conta da origem; a unidade nova começa do zero hoje.
					saldoInicial: 0,
					dataSaldoInicial: new Date(),
				});
			}
			summary.financialAccounts = sourceFinancialAccounts.length;

			// 3. Vendedores e membros (vendedor antes: membro pode apontar para ele).
			const sourceSellers = await tx.select().from(sellers).where(eq(sellers.organizacaoId, source.id));
			for (const { dataInsercao: _d, ...seller } of sourceSellers) {
				const newId = crypto.randomUUID();
				idMap.set(seller.id, newId);
				await tx.insert(sellers).values({ ...seller, id: newId, organizacaoId: newOrganizationId });
			}
			summary.sellers = sourceSellers.length;

			const sourceMembers = await tx.select().from(organizationMembers).where(eq(organizationMembers.organizacaoId, source.id));
			for (const { dataInsercao: _d, ...member } of sourceMembers) {
				await tx.insert(organizationMembers).values({
					...member,
					id: crypto.randomUUID(),
					organizacaoId: newOrganizationId,
					usuarioVendedorId: member.usuarioVendedorId ? (idMap.get(member.usuarioVendedorId) ?? null) : null,
				});
			}
			summary.organizationMembers = sourceMembers.length;

			// 4. Utils (CONFIG_RFM etc.).
			const sourceUtils = await tx.select().from(utils).where(eq(utils.organizacaoId, source.id));
			for (const { dataInsercao: _d, dataUltimaAtualizacao: _u, ...util } of sourceUtils) {
				await tx.insert(utils).values({ ...util, id: crypto.randomUUID(), organizacaoId: newOrganizationId });
			}
			summary.utils = sourceUtils.length;

			// 5. Programas de cashback e recompensas sem produto vinculado.
			const sourcePrograms = await tx.select().from(cashbackPrograms).where(eq(cashbackPrograms.organizacaoId, source.id));
			for (const { dataInsercao: _d, dataAtualizacao: _a, ...program } of sourcePrograms) {
				const newId = crypto.randomUUID();
				idMap.set(program.id, newId);
				await tx.insert(cashbackPrograms).values({ ...program, id: newId, organizacaoId: newOrganizationId });
			}
			summary.cashbackPrograms = sourcePrograms.length;

			const sourcePrizes = await tx
				.select()
				.from(cashbackProgramPrizes)
				.where(
					and(
						eq(cashbackProgramPrizes.organizacaoId, source.id),
						isNull(cashbackProgramPrizes.produtoId),
						isNull(cashbackProgramPrizes.produtoVarianteId),
					),
				);
			for (const { dataInsercao: _d, ...prize } of sourcePrizes) {
				await tx.insert(cashbackProgramPrizes).values({
					...prize,
					id: crypto.randomUUID(),
					organizacaoId: newOrganizationId,
					programaId: idMap.get(prize.programaId) as string,
				});
			}
			summary.cashbackProgramPrizes = sourcePrizes.length;

			// 6. Templates como rascunho, sem aprovação por número.
			const sourceTemplates = await tx.select().from(messageTemplates).where(eq(messageTemplates.organizacaoId, source.id));
			const copiedTemplates = sourceTemplates.filter((template) => !skipTemplates.has(template.nome));
			for (const { dataInsercao: _d, dataAtualizacao: _a, ...template } of copiedTemplates) {
				const conteudo: TMessageTemplateContent = template.conteudo.cabecalho
					? { ...template.conteudo, cabecalho: { ...template.conteudo.cabecalho, conteudoMidiaHandle: null } }
					: template.conteudo;
				await tx.insert(messageTemplates).values({
					...template,
					id: crypto.randomUUID(),
					organizacaoId: newOrganizationId,
					status: "RASCUNHO",
					alerta: null,
					metadados: { porNumeroTelefone: {} },
					conteudo,
				});
			}
			summary.messageTemplates = copiedTemplates.length;
			const skippedTemplates = sourceTemplates.filter((template) => skipTemplates.has(template.nome)).map((template) => template.nome);
			if (skippedTemplates.length) console.log(`${LOG} Templates não copiados: ${skippedTemplates.join(", ")}`);
			const unknownSkips = [...skipTemplates].filter((name) => !sourceTemplates.some((template) => template.nome === name));
			if (unknownSkips.length) console.warn(`${LOG} --skip-templates sem template correspondente: ${unknownSkips.join(", ")}`);

			// 7. Configuração com os ids das contas novas (defaults de pagamento e contabilidade).
			await tx
				.update(organizations)
				.set({ configuracao: remapIds(source.configuracao, idMap) })
				.where(eq(organizations.id, newOrganizationId));

			// Nenhuma referência à origem pode sobrar na configuração.
			const [created] = await tx.select({ configuracao: organizations.configuracao }).from(organizations).where(eq(organizations.id, newOrganizationId));
			const leftovers = [...idMap.keys()].filter((oldId) => JSON.stringify(created?.configuracao ?? {}).includes(oldId));
			if (leftovers.length) throw new Error(`Configuração ainda aponta para ids da origem: ${leftovers.join(", ")}`);

			if (!apply) throw new DryRunRollback();
		});
	} catch (error) {
		if (!(error instanceof DryRunRollback)) throw error;
	}

	console.table(summary);
	if (apply) {
		console.log(`${LOG} Criada: ${nome} (${newOrganizationId}) · /shop/${slug}`);
	} else {
		console.log(`${LOG} Simulação concluída e desfeita. Rode de novo com --apply para gravar.`);
	}
}

main()
	.catch((error) => {
		console.error(`${LOG} Falhou:`, error instanceof Error ? error.message : error);
		process.exitCode = 1;
	})
	.finally(() => connection.end());
