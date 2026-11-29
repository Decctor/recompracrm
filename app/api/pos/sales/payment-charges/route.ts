import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { createPaymentCharge } from "@/lib/payment-charges/create";
import { cancelPaymentCharge, CANCELLATION_REQUEST_EVENT } from "@/lib/payment-charges/cancel";
import { assertPaymentChargesEnabled } from "@/lib/payment-charges/release";
import { consumePaidPaymentCharge } from "@/lib/payment-charges/consume";
import { buildPaymentChargePublicUrl } from "@/lib/payment-charges/tokens";
import { isOpenPaymentChargeStatus } from "@/lib/payment-charges/state-machine";
import { effectFinancialTransactionCore } from "@/lib/finances/effect-financial-transaction";
import { canEditFinances } from "@/lib/permissions/finances";
import { PaymentMethodEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { paymentCharges } from "@/services/drizzle/schema";
import { and, desc, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { waitUntil } from "@vercel/functions";
import { synchronizeSaleBoletoOutbox } from "@/lib/payment-charges/bradesco-outbox";
import { runBoletoAction } from "@/lib/payment-charges/boleto-actions";
import { getPaymentChargeProvider } from "@/lib/payment-charges/providers";

const text = (name: string) => z.string({ required_error: `${name} não informado.`, invalid_type_error: `${name} inválido.` }).min(1);
const GetSalePaymentChargesInputSchema = z.object({ saleId: text("Venda") });
export type TGetSalePaymentChargesInput = z.infer<typeof GetSalePaymentChargesInputSchema>;
const PaymentChargeActionInputSchema = z.object({
	saleId: text("Venda"),
	action: z.enum(["GERAR", "CANCELAR", "RETOMAR", "RECEBER", "ALTERAR_VENCIMENTO", "REEMITIR"], {
		required_error: "Ação não informada.",
		invalid_type_error: "Ação inválida.",
	}),
	dataVencimento: z.string({ invalid_type_error: "Vencimento inválido." }).datetime().optional(),
	chargeId: text("Cobrança").optional(),
	transactionId: text("Transação").optional(),
	integrationId: text("Integração").optional(),
	methods: z.array(PaymentMethodEnum).optional(),
	idempotencyKey: text("Chave de idempotência").max(200).optional(),
	metodo: PaymentMethodEnum.optional(),
	contaFinanceiraId: text("Conta financeira").optional(),
});
export type TPaymentChargeActionInput = z.infer<typeof PaymentChargeActionInputSchema>;
function resolveRefundState(orders: { status: string; erroCodigo: string | null; erroMensagem: string | null }[]) {
	const order = orders.find((item) => item.status === "ESTORNO_SOLICITADO");
	if (!order) return null;
	return { falhou: order.erroCodigo === "ESTORNO_FALHOU", mensagem: order.erroMensagem };
}
async function getSalePaymentCharges({ input, organizationId }: { input: TGetSalePaymentChargesInput; organizationId: string }) {
	const rows = await db.query.paymentCharges.findMany({
		where: and(eq(paymentCharges.organizacaoId, organizationId), eq(paymentCharges.vendaId, input.saleId)),
		orderBy: desc(paymentCharges.dataInsercao),
		with: {
			integracao: { columns: { tipo: true } },
			registros: { orderBy: (fields, { desc }) => desc(fields.dataInsercao) },
			eventos: {
				where: (fields, { inArray }) => inArray(fields.tipo, ["PAGAMENTO_EXCEDENTE", CANCELLATION_REQUEST_EVENT]),
				columns: { tipo: true },
			},
		},
	});
	return {
		data: rows.map((row) => ({
			id: row.id,
			boleto: row.integracao.tipo === "BRADESCO_COBRANCA",
			estornoIntegrado: getPaymentChargeProvider(row.integracao.tipo as "PAGARME" | "BRADESCO_COBRANCA" | "STRIPE_CONNECT" | "ASAAS").capabilities
				.estorno,
			urlPublica: isOpenPaymentChargeStatus(row.status) ? buildPaymentChargePublicUrl(row.id) : null,
			status: row.status,
			valor: row.valor,
			integracaoId: row.integracaoId,
			transacaoFinanceiraId: row.transacaoFinanceiraId,
			metodosAceitos: row.metodosAceitos,
			dataInsercao: row.dataInsercao,
			excedente: row.eventos.some((event) => event.tipo === "PAGAMENTO_EXCEDENTE"),
			// Requested but not yet confirmed by the provider: the link is already closed.
			cancelamentoPendente: row.status === "ABERTA" && row.eventos.some((event) => event.tipo === CANCELLATION_REQUEST_EVENT),
			devolucao: resolveRefundState(row.registros),
			registros: row.registros.map((order) => ({
				id: order.id,
				status: order.status,
				provedorPedidoId: order.provedorPedidoId,
				dataVencimento: order.dataVencimento,
				linhaDigitavel: order.artefatos?.linhaDigitavel ?? null,
				erroMensagem: order.erroMensagem,
				dataInsercao: order.dataInsercao,
			})),
		})),
		message: "Cobranças consultadas com sucesso.",
	};
}
export type TGetSalePaymentChargesOutput = Awaited<ReturnType<typeof getSalePaymentCharges>>;
async function runPaymentChargeAction({ input, session }: { input: TPaymentChargeActionInput; session: TAuthUserSession }) {
	const organizationId = session.membership!.organizacao.id;
	if (input.action === "RECEBER" && !canEditFinances(session.membership!.permissoes))
		throw new createHttpError.Forbidden("Você não possui permissão para editar lançamentos financeiros.");
	if (input.action === "GERAR") {
		assertPaymentChargesEnabled(organizationId);
		if (!input.transactionId || !input.integrationId || !input.methods || !input.idempotencyKey)
			throw new createHttpError.BadRequest("Informe transação, integração, métodos e chave de idempotência.");
		const result = await db.transaction((tx) =>
			createPaymentCharge({
				tx,
				organizationId,
				saleId: input.saleId,
				transactionId: input.transactionId!,
				integrationId: input.integrationId!,
				methods: input.methods!,
				authorId: session.user.id,
				idempotencyKey: input.idempotencyKey,
				dueDate: input.dataVencimento ? new Date(input.dataVencimento) : null,
			}),
		);
		waitUntil(synchronizeSaleBoletoOutbox(organizationId, input.saleId));
		return { data: result, message: "Cobrança criada com sucesso." };
	}
	const charge = await db.query.paymentCharges.findFirst({
		where: and(eq(paymentCharges.id, input.chargeId ?? ""), eq(paymentCharges.organizacaoId, organizationId), eq(paymentCharges.vendaId, input.saleId)),
	});
	if (!charge) throw new createHttpError.NotFound("Cobrança não encontrada.");
	if (input.action === "ALTERAR_VENCIMENTO" || input.action === "REEMITIR") {
		if (!input.dataVencimento) throw new createHttpError.BadRequest("Informe o vencimento.");
		await runBoletoAction({
			organizationId,
			chargeId: charge.id,
			dueDate: new Date(input.dataVencimento),
			reissue: input.action === "REEMITIR",
			authorId: session.user.id,
		});
		return { data: { id: charge.id, urlPublica: buildPaymentChargePublicUrl(charge.id) }, message: "Boleto atualizado com sucesso." };
	}
	if (input.action === "RETOMAR") await consumePaidPaymentCharge({ organizationId, chargeId: charge.id });
	else {
		if (input.action === "RECEBER" && (!input.metodo || input.metodo === "A_DEFINIR" || !input.contaFinanceiraId || !charge.transacaoFinanceiraId))
			throw new createHttpError.BadRequest("Escolha o método e a conta financeira do recebimento.");
		await cancelPaymentCharge({ organizationId, chargeId: charge.id, authorId: session.user.id });
		if (input.action === "RECEBER")
			await effectFinancialTransactionCore({
				orgId: organizationId,
				transactionId: charge.transacaoFinanceiraId!,
				authorId: session.user.id,
				metodo: input.metodo,
				contaFinanceiraId: input.contaFinanceiraId,
				cancelledChargeId: charge.id,
			});
	}
	return { data: { id: charge.id, urlPublica: null }, message: "Cobrança atualizada com sucesso." };
}
export type TPaymentChargeActionOutput = Awaited<ReturnType<typeof runPaymentChargeAction>>;
async function requireSession(write: boolean) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (
		write
			? !session.membership.permissoes.vendas.criar
			: !session.membership.permissoes.vendas.visualizar && !session.membership.permissoes.vendas.criar
	)
		throw new createHttpError.Forbidden("Você não possui permissão para gerenciar cobranças.");
	return session;
}
async function getRoute(request: NextRequest) {
	const session = await requireSession(false);
	return NextResponse.json(
		await getSalePaymentCharges({
			input: GetSalePaymentChargesInputSchema.parse({ saleId: request.nextUrl.searchParams.get("saleId") }),
			organizationId: session.membership!.organizacao.id,
		}),
	);
}
async function postRoute(request: NextRequest) {
	const session = await requireSession(true);
	return NextResponse.json(await runPaymentChargeAction({ input: PaymentChargeActionInputSchema.parse(await request.json()), session }));
}
export const GET = appApiHandler({ GET: getRoute });
export const POST = appApiHandler({ POST: postRoute });
