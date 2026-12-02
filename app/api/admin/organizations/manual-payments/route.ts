import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { syncControlLifecycleSafely } from "@/lib/control/sync";
import { recomputeManualPaidPeriodEnd } from "@/lib/subscriptions/access";
import { OrganizationManualPaymentSchema } from "@/schemas/subscription-access";
import { db } from "@/services/drizzle";
import { organizationManualPayments } from "@/services/drizzle/schema";
import { waitUntil } from "@vercel/functions";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

/**
 * Pagamentos da assinatura recebidos fora do Stripe (boleto, PIX), lançados no admin. Cada inclusão
 * ou exclusão recalcula `organizations.assinaturaManualPagoFim` na mesma transação — é essa data que
 * a decisão de acesso lê (lib/subscriptions/manual-billing.ts).
 */

// Create

const CreateOrganizationManualPaymentInputSchema = z.object({
	organizationId: z.string({
		required_error: "ID da organização não informado.",
		invalid_type_error: "Tipo inválido para ID da organização.",
	}),
	payment: OrganizationManualPaymentSchema,
});
export type TCreateOrganizationManualPaymentInput = z.infer<typeof CreateOrganizationManualPaymentInputSchema>;

async function createOrganizationManualPayment({ input, session }: { input: TCreateOrganizationManualPaymentInput; session: TAuthUserSession }) {
	const { organizationId, payment } = input;

	const organization = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, organizationId),
		columns: { id: true, assinaturaCobranca: true },
	});
	if (!organization) throw new createHttpError.NotFound("Organização não encontrada.");
	// Um pagamento manual numa loja cobrada pelo Stripe liberaria acesso sem ninguém notar que a
	// cobrança mudou: a forma de cobrança vem primeiro.
	if (organization.assinaturaCobranca !== "MANUAL") {
		throw new createHttpError.BadRequest("Defina a cobrança da organização como manual antes de registrar pagamentos.");
	}

	const { insertedId, manualPaidPeriodEnd } = await db.transaction(async (trx) => {
		const [inserted] = await trx
			.insert(organizationManualPayments)
			.values({ ...payment, organizacaoId: organizationId, autorId: session.user.id })
			.returning({ id: organizationManualPayments.id });
		if (!inserted) throw new createHttpError.InternalServerError("Erro ao registrar o pagamento.");
		const manualPaidPeriodEnd = await recomputeManualPaidPeriodEnd({ executor: trx, organizationId });
		return { insertedId: inserted.id, manualPaidPeriodEnd };
	});

	console.log("[INFO] [ADMIN_MANUAL_PAYMENT] Pagamento manual registrado.", {
		organizationId,
		paymentId: insertedId,
		adminId: session.user.id,
		valor: payment.valor,
		periodoFim: payment.periodoFim,
	});

	return {
		data: { insertedId, assinaturaManualPagoFim: manualPaidPeriodEnd },
		message: "Pagamento registrado com sucesso.",
	};
}
export type TCreateOrganizationManualPaymentOutput = Awaited<ReturnType<typeof createOrganizationManualPayment>>;

async function createOrganizationManualPaymentRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.user.admin) throw new createHttpError.Forbidden("Acesso restrito a administradores.");

	const input = CreateOrganizationManualPaymentInputSchema.parse(await request.json());
	const result = await createOrganizationManualPayment({ input, session });
	waitUntil(syncControlLifecycleSafely(input.organizationId));
	return NextResponse.json(result);
}

// Delete

const DeleteOrganizationManualPaymentInputSchema = z.object({
	organizationId: z.string({
		required_error: "ID da organização não informado.",
		invalid_type_error: "Tipo inválido para ID da organização.",
	}),
	paymentId: z.string({
		required_error: "ID do pagamento não informado.",
		invalid_type_error: "Tipo inválido para ID do pagamento.",
	}),
});
export type TDeleteOrganizationManualPaymentInput = z.infer<typeof DeleteOrganizationManualPaymentInputSchema>;

async function deleteOrganizationManualPayment({ input, session }: { input: TDeleteOrganizationManualPaymentInput; session: TAuthUserSession }) {
	const { organizationId, paymentId } = input;

	const manualPaidPeriodEnd = await db.transaction(async (trx) => {
		const [deleted] = await trx
			.delete(organizationManualPayments)
			.where(and(eq(organizationManualPayments.id, paymentId), eq(organizationManualPayments.organizacaoId, organizationId)))
			.returning({ id: organizationManualPayments.id });
		if (!deleted) throw new createHttpError.NotFound("Pagamento não encontrado.");
		// A data pode recuar: o acesso que o pagamento excluído dava deixa de valer.
		return recomputeManualPaidPeriodEnd({ executor: trx, organizationId });
	});

	console.log("[INFO] [ADMIN_MANUAL_PAYMENT] Pagamento manual excluído.", { organizationId, paymentId, adminId: session.user.id });

	return {
		data: { deletedId: paymentId, assinaturaManualPagoFim: manualPaidPeriodEnd },
		message: "Pagamento excluído com sucesso.",
	};
}
export type TDeleteOrganizationManualPaymentOutput = Awaited<ReturnType<typeof deleteOrganizationManualPayment>>;

async function deleteOrganizationManualPaymentRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.user.admin) throw new createHttpError.Forbidden("Acesso restrito a administradores.");

	const searchParams = request.nextUrl.searchParams;
	const input = DeleteOrganizationManualPaymentInputSchema.parse({
		organizationId: searchParams.get("organizationId"),
		paymentId: searchParams.get("paymentId"),
	});
	const result = await deleteOrganizationManualPayment({ input, session });
	waitUntil(syncControlLifecycleSafely(input.organizationId));
	return NextResponse.json(result);
}

export const POST = appApiHandler({ POST: createOrganizationManualPaymentRoute });
export const DELETE = appApiHandler({ DELETE: deleteOrganizationManualPaymentRoute });
