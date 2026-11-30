import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { consumePaidPaymentCharge } from "@/lib/payment-charges/consume";
import { synchronizePaymentChargeOrder } from "@/lib/payment-charges/register";
import { FEES_UNAVAILABLE_ERROR } from "@/lib/payment-charges/fees";
import { PAGARME_REFUNDED_ON_CANCEL } from "@/lib/payment-charges/providers/pagarme";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeEvents, paymentChargeOrders, integrations } from "@/services/drizzle/schema";
import { desc, eq, and, or, inArray, isNotNull, gt, lt, exists, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { certificateWarning } from "@/lib/integrations/bradesco/contracts";

const ResumePaymentChargeInputSchema = z.object({
	chargeId: z.string({ required_error: "Cobrança não informada.", invalid_type_error: "Cobrança inválida." }).min(1),
	action: z
		.enum(["RETOMAR_CONSUMO", "RETENTAR_ESTORNO"], { required_error: "Ação não informada.", invalid_type_error: "Ação inválida." })
		.default("RETOMAR_CONSUMO"),
});
export type TResumePaymentChargeInput = z.infer<typeof ResumePaymentChargeInputSchema>;
async function getAdminPaymentCharges() {
	const rows = await db.query.paymentCharges.findMany({
		where: or(
			and(
				inArray(paymentCharges.status, ["ABERTA", "PAGA", "INCERTA"]),
				exists(
					db
						.select({ id: integrations.id })
						.from(integrations)
						.where(
							and(
								eq(integrations.id, paymentCharges.integracaoId),
								eq(integrations.tipo, "BRADESCO_COBRANCA"),
								sql`${integrations.configuracao}->>'certificadoValidade' <= ${new Date(Date.now() + 30 * 86_400_000).toISOString()}`,
							),
						),
				),
			),
			inArray(paymentCharges.status, ["INCERTA", "PAGA"]),
			exists(
				db
					.select({ id: paymentChargeOrders.id })
					.from(paymentChargeOrders)
					.where(
						and(
							eq(paymentChargeOrders.cobrancaId, paymentCharges.id),
							eq(paymentChargeOrders.status, "PENDENTE_REGISTRO"),
							lt(paymentChargeOrders.dataInsercao, new Date(Date.now() - 3_600_000)),
						),
					),
			),
			exists(
				db
					.select({ id: paymentChargeEvents.id })
					.from(paymentChargeEvents)
					.where(and(eq(paymentChargeEvents.cobrancaId, paymentCharges.id), eq(paymentChargeEvents.tipo, "PAGAMENTO_EXCEDENTE"))),
			),
			// Sale cancelled, customer not refunded yet: a refund that failed or is taking over an hour.
			exists(
				db
					.select({ id: paymentChargeOrders.id })
					.from(paymentChargeOrders)
					.where(
						and(
							eq(paymentChargeOrders.cobrancaId, paymentCharges.id),
							eq(paymentChargeOrders.status, "ESTORNO_SOLICITADO"),
							or(isNotNull(paymentChargeOrders.erroCodigo), lt(paymentChargeOrders.dataAtualizacao, new Date(Date.now() - 3_600_000))),
						),
					),
			),
			// The provider refused the registration of a charge that is still open.
			and(
				eq(paymentCharges.status, "ABERTA"),
				exists(
					db
						.select({ id: paymentChargeOrders.id })
						.from(paymentChargeOrders)
						.where(and(eq(paymentChargeOrders.cobrancaId, paymentCharges.id), eq(paymentChargeOrders.status, "FALHOU"))),
				),
			),
			// Paid, then disputed, refunded without the store asking, or refunded by our own cancellation
			// race. These are notices, not open work: they leave the list after 30 days.
			exists(
				db
					.select({ id: paymentChargeOrders.id })
					.from(paymentChargeOrders)
					.where(
						and(
							eq(paymentChargeOrders.cobrancaId, paymentCharges.id),
							inArray(paymentChargeOrders.provedorStatus, [
								"chargedback",
								"pending_refund",
								"disputed",
								"refund_pending",
								"partially_refunded",
								"CHARGEBACK_REQUESTED",
								"CHARGEBACK_DISPUTE",
								"AWAITING_CHARGEBACK_REVERSAL",
								"REFUND_REQUESTED",
								"REFUND_IN_PROGRESS",
								"AWAITING_CRITICAL_ACTION_AUTHORIZATION",
								"PARTIALLY_REFUNDED",
								PAGARME_REFUNDED_ON_CANCEL,
							]),
							gt(paymentChargeOrders.dataAtualizacao, new Date(Date.now() - 30 * 86_400_000)),
						),
					),
			),
			// Fees never arrived for a consumed charge: the store's books lack the fee outflow.
			and(
				eq(paymentCharges.status, "CONSUMIDA"),
				exists(
					db
						.select({ id: paymentChargeOrders.id })
						.from(paymentChargeOrders)
						.where(and(eq(paymentChargeOrders.cobrancaId, paymentCharges.id), eq(paymentChargeOrders.erroCodigo, FEES_UNAVAILABLE_ERROR))),
				),
			),
		),
		orderBy: desc(paymentCharges.dataInsercao),
		limit: 100,
		with: {
			integracao: { columns: { configuracao: true } },
			organizacao: { columns: { nome: true } },
			registros: {
				columns: { id: true, status: true, provedorPedidoId: true, provedorStatus: true, erroCodigo: true, erroMensagem: true, dataInsercao: true },
			},
			eventos: { where: (fields, { eq }) => eq(fields.tipo, "PAGAMENTO_EXCEDENTE"), columns: { id: true } },
		},
	});
	return {
		data: rows.map((row) => ({
			id: row.id,
			avisoCertificado:
				row.integracao.configuracao?.tipo === "BRADESCO_COBRANCA" ? certificateWarning(row.integracao.configuracao.certificadoValidade) : null,
			vendaId: row.vendaId,
			organizacao: row.organizacao.nome,
			status: row.status,
			valor: row.valor,
			dataInsercao: row.dataInsercao,
			excedente: row.eventos.length > 0,
			estornoPendente: row.registros.some((order) => order.status === "ESTORNO_SOLICITADO"),
			estornoFalhou: row.registros.some((order) => order.status === "ESTORNO_SOLICITADO" && order.erroCodigo === "ESTORNO_FALHOU"),
			contestado: row.registros.some((order) =>
				["chargedback", "disputed", "CHARGEBACK_REQUESTED", "CHARGEBACK_DISPUTE", "AWAITING_CHARGEBACK_REVERSAL"].includes(order.provedorStatus ?? ""),
			),
			devolvidoNoCancelamento: row.registros.some((order) => order.provedorStatus === PAGARME_REFUNDED_ON_CANCEL),
			taxasIndisponiveis: row.registros.some((order) => order.erroCodigo === FEES_UNAVAILABLE_ERROR),
			registros: row.registros,
		})),
		message: "Cobranças consultadas com sucesso.",
	};
}
export type TGetAdminPaymentChargesOutput = Awaited<ReturnType<typeof getAdminPaymentCharges>>;
async function resumePaymentCharge({ input }: { input: TResumePaymentChargeInput }) {
	const charge = await db.query.paymentCharges.findFirst({ where: eq(paymentCharges.id, input.chargeId), columns: { organizacaoId: true } });
	if (!charge) throw new createHttpError.NotFound("Cobrança não encontrada.");
	if (input.action === "RETENTAR_ESTORNO") {
		const order = await db.query.paymentChargeOrders.findFirst({
			where: and(eq(paymentChargeOrders.cobrancaId, input.chargeId), eq(paymentChargeOrders.status, "ESTORNO_SOLICITADO")),
		});
		if (!order) throw new createHttpError.Conflict("Esta cobrança não tem devolução pendente.");
		// Fresh attempt budget. A refund already made in the portal is observed and closed here.
		await db
			.update(paymentChargeOrders)
			.set({ tentativasSincronizacao: 0, erroCodigo: null, erroMensagem: null, proximaSincronizacaoEm: new Date() })
			.where(eq(paymentChargeOrders.id, order.id));
		await synchronizePaymentChargeOrder(charge.organizacaoId, order.id);
		return { data: { chargeId: input.chargeId }, message: "Devolução consultada no provedor." };
	}
	const result = await consumePaidPaymentCharge({ organizationId: charge.organizacaoId, chargeId: input.chargeId });
	return {
		data: result,
		message: result.conciliation ? "O pedido já estava cancelado: a cobrança foi para conciliação." : "Consumo retomado com sucesso.",
	};
}
export type TResumePaymentChargeOutput = Awaited<ReturnType<typeof resumePaymentCharge>>;
async function requireAdmin() {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.user.admin) throw new createHttpError.Forbidden("Acesso restrito a administradores.");
}
async function getRoute() {
	await requireAdmin();
	return NextResponse.json(await getAdminPaymentCharges());
}
async function postRoute(request: NextRequest) {
	await requireAdmin();
	return NextResponse.json(await resumePaymentCharge({ input: ResumePaymentChargeInputSchema.parse(await request.json()) }));
}
export const GET = appApiHandler({ GET: getRoute });
export const POST = appApiHandler({ POST: postRoute });
