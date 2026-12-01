import { and, desc, eq, sql } from "drizzle-orm";
import type { DB, DBTransaction } from "@/services/drizzle";
import { clients } from "@/services/drizzle/schema";

/**
 * Dígitos do documento gravado. O cadastro guarda o CPF/CNPJ com ou sem máscara conforme a origem
 * (POI, painel, integrações), então toda comparação é pelos dígitos.
 *
 * Mantenha idêntica à expressão de `idx_clients_org_documento_digitos` (0170), senão o índice não
 * é usado. '[^0-9]' em vez de '\D': o escape seria cozido pelo JS e o Postgres receberia 'D'.
 */
export const clientDocumentDigitsSql = sql`regexp_replace(coalesce(${clients.cpfCnpj}, ''), '[^0-9]', '', 'g')`;

/**
 * O cliente da organização com este documento, ou `null`.
 *
 * O CPF não é único no cadastro (integrações e importações duplicaram pessoas), então a escolha
 * entre homônimos de documento precisa ser estável — `findFirst` sem ordem devolveria um qualquer,
 * e o saldo mostrado no balcão poderia mudar de uma visita para outra. Vence quem comprou por
 * último (é o cadastro em uso), depois o mais recente, depois o id para desempate final.
 */
export async function findClientIdByDocument({
	trx,
	organizacaoId,
	documento,
}: {
	trx: DB | DBTransaction;
	organizacaoId: string;
	documento: string;
}): Promise<string | null> {
	const digits = documento.replace(/\D/g, "");
	if (!digits) return null;
	const rows = await trx
		.select({ id: clients.id })
		.from(clients)
		.where(and(eq(clients.organizacaoId, organizacaoId), sql`${clientDocumentDigitsSql} = ${digits}`))
		.orderBy(sql`${clients.ultimaCompraData} desc nulls last`, sql`${clients.dataInsercao} desc nulls last`, desc(clients.id))
		.limit(1);
	return rows[0]?.id ?? null;
}
