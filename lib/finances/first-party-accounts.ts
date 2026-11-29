import type { DBTransaction } from "@/services/drizzle";
import { financialAccounts, type TFinancialAccount } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import { getDefaultFinancialAccountConfiguration } from "./financial-account-configuration";

/**
 * Contas financeiras "first-party": criadas e gerenciadas pelo sistema, identificadas por uma
 * chave estável em `financialAccounts.chaveSistema` (contas do usuário ficam com chave null).
 * O índice único (organizacao, chave) garante idempotência do provisionamento mesmo com
 * corrida entre webhook/cron.
 */

export const FIRST_PARTY_ACCOUNT_KEYS = {
	/** Conta de repasse do iFood (clearing): dinheiro que está com o iFood até o repasse. */
	IFOOD: "IFOOD",
	PAGARME: (integrationId: string): `PAGARME:${string}` => `PAGARME:${integrationId}`,
	ASAAS: (integrationId: string): `ASAAS:${string}` => `ASAAS:${integrationId}`,
	STRIPE: (integrationId: string): `STRIPE:${string}` => `STRIPE:${integrationId}`,
} as const;
export type TFirstPartyAccountKey = "IFOOD" | `PAGARME:${string}` | `STRIPE:${string}` | `ASAAS:${string}`;

const FIRST_PARTY_ACCOUNT_BLUEPRINTS: Record<"IFOOD", Pick<TFinancialAccount, "nome" | "descricao" | "tipo">> = {
	IFOOD: {
		nome: "iFood",
		descricao: "Conta de repasse do iFood (criada automaticamente pela integração). Recebíveis dos pedidos pagos online ficam aqui até o repasse.",
		tipo: "CARTEIRA_DIGITAL",
	},
};

export async function ensureFirstPartyFinancialAccount(
	tx: DBTransaction,
	{ organizationId, key, alias }: { organizationId: string; key: TFirstPartyAccountKey; alias?: string },
): Promise<{ id: string }> {
	const existing = await tx.query.financialAccounts.findFirst({
		where: and(eq(financialAccounts.organizacaoId, organizationId), eq(financialAccounts.chaveSistema, key)),
		columns: { id: true },
	});
	if (existing) return existing;

	const blueprint =
		key === "IFOOD"
			? FIRST_PARTY_ACCOUNT_BLUEPRINTS.IFOOD
			: {
					nome: `${key.startsWith("ASAAS:") ? "Asaas" : key.startsWith("STRIPE:") ? "Stripe" : "Pagar.me"} — ${alias ?? key.split(":")[1]}`,
					descricao: "Conta de repasse criada automaticamente pela integração.",
					tipo: "CARTEIRA_DIGITAL" as const,
				};
	const inserted = await tx
		.insert(financialAccounts)
		.values({
			organizacaoId: organizationId,
			nome: blueprint.nome,
			descricao: blueprint.descricao,
			tipo: blueprint.tipo,
			chaveSistema: key,
			configuracao: getDefaultFinancialAccountConfiguration(blueprint.tipo),
			saldoInicial: 0,
			dataSaldoInicial: new Date(),
		})
		// Corrida entre processos (webhook + cron): o índice único resolve — quem perder relê.
		.onConflictDoNothing({ target: [financialAccounts.organizacaoId, financialAccounts.chaveSistema] })
		.returning({ id: financialAccounts.id });

	if (inserted[0]) return inserted[0];

	const raced = await tx.query.financialAccounts.findFirst({
		where: and(eq(financialAccounts.organizacaoId, organizationId), eq(financialAccounts.chaveSistema, key)),
		columns: { id: true },
	});
	if (!raced) throw new Error(`Falha ao provisionar conta financeira first-party "${key}" para a organização ${organizationId}.`);
	return raced;
}
