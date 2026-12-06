import "dotenv/config";
import { sendOperatorAccessWhatsapp } from "@/lib/sellers/operator-access/send";
import { OPERATOR_ACCESS_PASSWORD_PATTERN } from "@/lib/sellers/operator-access/template";
import { db } from "@/services/drizzle";
import { sellers } from "@/services/drizzle/schema";
import { and, asc, eq } from "drizzle-orm";

// Envia o número de operador (template recompracrm_numero_operador) a vários vendedores de uma
// organização — o mesmo envio do botão do cadastro, em lote.
//
// Uso:
//   npx tsx ./scripts/send-operator-access.ts --org <organizacaoId> --passwords 00001-00010 --dry-run
//   npx tsx ./scripts/send-operator-access.ts --org <organizacaoId> --passwords 00001-00010
//
// `--passwords` limita aos PINs da faixa (inclusive); sem ele, vão todos os ativos com PIN de 5
// dígitos e telefone. Envia um por vez e segue quando um falha.
//
// O número da plataforma é do Syncroniza Sends: rode com o token do número guardado no banco do
// Sends (`phones.whatsapp_token`) em META_ACCESS_TOKEN e sem SENDS_APP_URL — o upload do cabeçalho
// não passa pelo proxy.

function readArgument(name: string) {
	const index = process.argv.indexOf(name);
	return index >= 0 ? process.argv[index + 1] : undefined;
}

function parsePasswordRange(value: string | undefined) {
	if (!value) return null;
	const [from, to] = value.split("-");
	if (!from || !to || !OPERATOR_ACCESS_PASSWORD_PATTERN.test(from) || !OPERATOR_ACCESS_PASSWORD_PATTERN.test(to)) {
		throw new Error("--passwords deve ser uma faixa como 00001-00010.");
	}
	return { from, to };
}

async function main() {
	const organizacaoId = readArgument("--org");
	if (!organizacaoId) throw new Error("Informe --org <organizacaoId>.");
	const passwordRange = parsePasswordRange(readArgument("--passwords"));
	const isDryRun = process.argv.includes("--dry-run");

	const rows = await db.query.sellers.findMany({
		where: and(eq(sellers.organizacaoId, organizacaoId), eq(sellers.ativo, true)),
		columns: { id: true, nome: true, telefone: true, senhaOperador: true },
		orderBy: [asc(sellers.senhaOperador)],
	});
	const targets = rows.filter((seller) => {
		if (!OPERATOR_ACCESS_PASSWORD_PATTERN.test(seller.senhaOperador) || !seller.telefone) return false;
		if (!passwordRange) return true;
		return seller.senhaOperador >= passwordRange.from && seller.senhaOperador <= passwordRange.to;
	});

	console.log(`[INFO] ${targets.length} vendedor(es) selecionado(s).`);
	for (const seller of targets) console.log(`  ${seller.senhaOperador}  ${seller.nome}  ${seller.telefone}`);
	if (isDryRun) {
		console.log("[DRY-RUN] Nenhuma mensagem enviada.");
		return;
	}

	let failures = 0;
	for (const seller of targets) {
		try {
			const result = await sendOperatorAccessWhatsapp({ organizacaoId, sellerId: seller.id });
			console.log(`[OK] ${seller.nome} → ${result.telefone} (${result.whatsappMessageId})`);
		} catch (error) {
			failures += 1;
			console.error(`[FALHA] ${seller.nome}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	console.log(`[INFO] Enviadas: ${targets.length - failures}. Falhas: ${failures}.`);
	if (failures > 0) process.exitCode = 1;
}

void main()
	.catch((error) => {
		console.error("[SEND_OPERATOR_ACCESS_ERROR]", error instanceof Error ? error.message : error);
		process.exitCode = 1;
	})
	.finally(() => process.exit());
