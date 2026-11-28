import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { consumePaidPaymentCharge } from "@/lib/payment-charges/consume";
import { db } from "@/services/drizzle";
import { paymentCharges, paymentChargeEvents, paymentChargeOrders, integrations } from "@/services/drizzle/schema";
import { desc, eq, and, or, inArray, lt, exists, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { certificateWarning } from "@/lib/integrations/bradesco/contracts";

const ResumePaymentChargeInputSchema = z.object({
	chargeId: z.string({ required_error: "Cobrança não informada.", invalid_type_error: "Cobrança inválida." }).min(1),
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
		),
		orderBy: desc(paymentCharges.dataInsercao),
		limit: 100,
		with: {
			integracao: { columns: { configuracao: true } },
			organizacao: { columns: { nome: true } },
			registros: { columns: { status: true, provedorPedidoId: true, erroMensagem: true, dataInsercao: true } },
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
			registros: row.registros,
		})),
		message: "Cobranças consultadas com sucesso.",
	};
}
export type TGetAdminPaymentChargesOutput = Awaited<ReturnType<typeof getAdminPaymentCharges>>;
async function resumePaymentCharge({ input }: { input: TResumePaymentChargeInput }) {
	const charge = await db.query.paymentCharges.findFirst({ where: eq(paymentCharges.id, input.chargeId), columns: { organizacaoId: true } });
	if (!charge) throw new createHttpError.NotFound("Cobrança não encontrada.");
	return {
		data: await consumePaidPaymentCharge({ organizationId: charge.organizacaoId, chargeId: input.chargeId }),
		message: "Consumo retomado com sucesso.",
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
