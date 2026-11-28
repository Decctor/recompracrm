import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/services/drizzle";
import { paymentCharges, sales } from "@/services/drizzle/schema";
import { processConfirmedSaleCancellation } from "@/lib/sales/sale-processing/process-confirmed-sale-cancellation";
import { processSaleConfirmationPostCommit } from "@/lib/sales/sale-processing/process-sale-confirmation";

/** Effects are post-commit and independently idempotent (print-job keys are per sale).
 * Preparation tickets retain their existing EM_PREPARO policy; release itself is NAO_INICIADO.
 */
export async function runShopOrderReleaseEffects({ organizationId, saleId }: { organizationId: string; saleId: string }) {
	try {
		const organization = await db.query.organizations.findFirst({ where: (fields, { eq }) => eq(fields.id, organizationId) });
		if (!organization) return;
		await processSaleConfirmationPostCommit({ organization, saleId, saleAuthorId: null });
	} catch (error) {
		console.error("[shop] Falha nos efeitos após liberação do pedido pago.", { saleId, error });
	}
}

/** Retryable after a crash between gateway cancellation and commercial cancellation.
 * The cancellation service locks the sale and reverses benefits once, in one transaction.
 */
export async function cancelExpiredShopOrders() {
	const pending = await db
		.select({ organizationId: paymentCharges.organizacaoId, saleId: sales.id })
		.from(paymentCharges)
		.innerJoin(sales, and(eq(sales.id, paymentCharges.vendaId), eq(sales.organizacaoId, paymentCharges.organizacaoId)))
		.where(
			and(
				eq(paymentCharges.origem, "LOJA"),
				eq(paymentCharges.status, "EXPIRADA"),
				eq(sales.statusVenda, "CONFIRMADA"),
				eq(sales.statusAtendimento, "AGUARDANDO_PAGAMENTO"),
			),
		)
		.orderBy(asc(paymentCharges.dataEncerramento))
		.limit(30);
	let failed = 0;
	for (const row of pending) {
		try {
			await processConfirmedSaleCancellation({ ...row, authorId: null, reason: "Pagamento não realizado" });
		} catch (error) {
			failed++;
			console.error("[shop] Cancelamento de pedido expirado pendente de nova tentativa.", { saleId: row.saleId, error });
		}
	}
	return { processed: pending.length, failed };
}
