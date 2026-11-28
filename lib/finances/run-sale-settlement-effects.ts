import { processSaleAutomaticFiscalEmissionIfEligible, processSaleCashbackAccumulationIfEligible } from "@/lib/sales/sale-processing";
import { db } from "@/services/drizzle";
import { organizations } from "@/services/drizzle/schema";
import { eq } from "drizzle-orm";

/** Post-commit only. Each idempotent effect is attempted even if another fails. */
export async function runSaleSettlementEffects({
	organizationId,
	saleId,
	authorId = null,
}: {
	organizationId: string;
	saleId: string;
	authorId?: string | null;
}) {
	for (const effect of [
		() => processSaleCashbackAccumulationIfEligible({ organizationId, saleId, authorId }),
		async () => {
			const organization = await db.query.organizations.findFirst({ where: eq(organizations.id, organizationId) });
			if (organization) await processSaleAutomaticFiscalEmissionIfEligible({ organization, saleId, authorId });
		},
	]) {
		try {
			await effect();
		} catch (error) {
			console.error("[sale-settlement] efeitos pós-consumo falharam", {
				organizationId,
				saleId,
				error: error instanceof Error ? error.message : String(error),
			});
		}
	}
}
