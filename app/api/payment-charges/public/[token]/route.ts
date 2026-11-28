import { appApiHandler } from "@/lib/app-api";
import { createPublicRequestLimiter } from "@/lib/http/rate-limit";
import { getPaymentChargeToken, hashPaymentChargeToken, verifyPaymentChargeToken } from "@/lib/payment-charges/tokens";
import { registerPaymentCharge } from "@/lib/payment-charges/register";
import { isValidCPF } from "@/lib/validation";
import { PaymentChargePayerSchema } from "@/schemas/payment-charges";
import { db } from "@/services/drizzle";
import { paymentCharges } from "@/services/drizzle/schema";
import { eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

const TokenSchema = z
	.string({ required_error: "Token não informado.", invalid_type_error: "Token inválido." })
	.regex(/^[A-Za-z0-9_-]{43}$/, "Link inválido.");
const CreatePublicPaymentOrderInputSchema = z.object({
	token: TokenSchema,
	payer: PaymentChargePayerSchema.extend({
		documento: z.string({ required_error: "CPF não informado.", invalid_type_error: "CPF inválido." }).refine(isValidCPF, "CPF inválido."),
		email: z.string({ required_error: "E-mail não informado.", invalid_type_error: "E-mail inválido." }).email(),
		telefone: z
			.string({ required_error: "Telefone não informado.", invalid_type_error: "Telefone inválido." })
			.regex(/^\d{10,13}$/, "Telefone inválido."),
	}),
});
export type TCreatePublicPaymentOrderInput = z.infer<typeof CreatePublicPaymentOrderInputSchema>;
async function findCharge(token: string) {
	const charge = await db.query.paymentCharges.findFirst({
		where: eq(paymentCharges.tokenPublicoHash, hashPaymentChargeToken(token)),
		with: {
			organizacao: { columns: { nome: true, logoUrl: true, corPrimaria: true, telefone: true } },
			venda: {
				columns: { id: true },
				with: { itens: { columns: { id: true, quantidade: true, valorVendaTotalLiquido: true }, with: { produto: { columns: { descricao: true } } } } },
			},
		},
	});
	if (
		!charge ||
		!verifyPaymentChargeToken(token, charge.tokenPublicoHash) ||
		!verifyPaymentChargeToken(getPaymentChargeToken(charge.id), charge.tokenPublicoHash)
	)
		throw new createHttpError.NotFound("Link de pagamento não encontrado.");
	return charge;
}
async function getPublicPaymentCharge({ token }: { token: string }) {
	const charge = await findCharge(token);
	return {
		data: {
			id: charge.id,
			status: charge.status,
			expirada: charge.status === "ABERTA" && charge.dataExpiracao !== null && charge.dataExpiracao <= new Date(),
			valor: charge.valor,
			moeda: charge.moeda,
			dataPagamento: charge.dataPagamento,
			metodoPago: charge.metodoPago,
			parcelasPagas: charge.parcelasPagas,
			dataExpiracao: charge.dataExpiracao,
			organizacao: charge.organizacao,
			itens: charge.venda.itens.map((item) => ({
				id: item.id,
				nome: item.produto.descricao,
				quantidade: item.quantidade,
				valor: item.valorVendaTotalLiquido,
			})),
		},
		message: "Cobrança consultada com sucesso.",
	};
}
export type TGetPublicPaymentChargeOutput = Awaited<ReturnType<typeof getPublicPaymentCharge>>;
async function createPublicPaymentOrder({ input }: { input: TCreatePublicPaymentOrderInput }) {
	const charge = await findCharge(input.token);
	return {
		data: await registerPaymentCharge({
			organizationId: charge.organizacaoId,
			chargeId: charge.id,
			payer: input.payer,
		}),
		message: "Pagamento preparado com sucesso.",
	};
}
export type TCreatePublicPaymentOrderOutput = Awaited<ReturnType<typeof createPublicPaymentOrder>>;
const reads = createPublicRequestLimiter({ limit: 90, windowMs: 60_000 });
const writes = createPublicRequestLimiter({ limit: 10, windowMs: 60_000 });
function inputToken(request: NextRequest, write = false) {
	const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
	if (!(write ? writes : reads).allow(ip)) throw new createHttpError.TooManyRequests("Muitas tentativas. Aguarde um minuto.");
	return TokenSchema.parse(request.nextUrl.pathname.split("/").at(-1));
}
async function getRoute(request: NextRequest) {
	return NextResponse.json(await getPublicPaymentCharge({ token: inputToken(request) }), {
		headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
	});
}
async function postRoute(request: NextRequest) {
	const token = inputToken(request, true);
	return NextResponse.json(
		await createPublicPaymentOrder({ input: CreatePublicPaymentOrderInputSchema.parse({ ...(await request.json()), token }) }),
		{ headers: { "Cache-Control": "no-store" } },
	);
}
export const GET = appApiHandler({ GET: getRoute });
export const POST = appApiHandler({ POST: postRoute });
export const runtime = "nodejs";
