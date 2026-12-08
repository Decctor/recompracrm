import { randomInt } from "node:crypto";
import { db, type DBTransaction } from "@/services/drizzle";
import { sellers } from "@/services/drizzle/schema";
import { eq } from "drizzle-orm";
import { drawOperatorPassword } from "./password";

type TExecutor = typeof db | DBTransaction;

/**
 * Uma senha de operador nova, forte e livre na organização. Todo vendedor nasce por aqui — convite,
 * criação da organização, cadastro manual sem senha, integração e importação de vendas — para que
 * nenhum nasça com `"0000"` ou com a posição dele na equipe.
 *
 * Inclui os inativos no "ocupado": reativar um vendedor não pode criar duas pessoas com a mesma
 * senha. Passe a transação quando ela já inseriu vendedores, para enxergá-los.
 */
export async function generateOperatorPassword({ executor = db, organizacaoId }: { executor?: TExecutor; organizacaoId: string }) {
	const existing = await executor.select({ senhaOperador: sellers.senhaOperador }).from(sellers).where(eq(sellers.organizacaoId, organizacaoId));
	return drawOperatorPassword({ taken: new Set(existing.map((seller) => seller.senhaOperador.trim())), randomInt });
}
