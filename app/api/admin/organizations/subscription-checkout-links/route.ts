import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { cancelSubscriptionCheckoutLink, issueSubscriptionCheckoutLink } from "@/lib/subscriptions/checkout-links";
import { SubscriptionAddonEnum, SubscriptionBasePlanEnum, SubscriptionCycleEnum } from "@/schemas/enums";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

/**
 * Link de assinatura de uma organização, no admin (ACESSO E COBRANÇA): emitir e cancelar. O link vivo
 * chega ao modal pelo GET de ../subscription-access. Ver lib/subscriptions/checkout-links.ts.
 */

// Create

const CreateSubscriptionCheckoutLinkInputSchema = z.object({
	organizationId: z.string({
		required_error: "ID da organização não informado.",
		invalid_type_error: "Tipo inválido para ID da organização.",
	}),
	link: z.object({
		planoBase: SubscriptionBasePlanEnum,
		ciclo: SubscriptionCycleEnum,
		adicionais: z.array(SubscriptionAddonEnum, { invalid_type_error: "Tipo inválido para adicionais." }),
		dataExpiracao: z
			.string({ invalid_type_error: "Tipo inválido para data de expiração." })
			.datetime({ message: "Data de expiração inválida." })
			.optional()
			.nullable()
			.transform((value) => (value ? new Date(value) : null)),
	}),
});
export type TCreateSubscriptionCheckoutLinkInput = z.input<typeof CreateSubscriptionCheckoutLinkInputSchema>;

async function createSubscriptionCheckoutLink({
	input,
	session,
}: {
	input: z.infer<typeof CreateSubscriptionCheckoutLinkInputSchema>;
	session: TAuthUserSession;
}) {
	const { organizationId, link } = input;
	if (link.dataExpiracao && link.dataExpiracao.getTime() <= Date.now()) {
		throw new createHttpError.BadRequest("A data de expiração precisa estar no futuro.");
	}

	const { link: issued, url } = await issueSubscriptionCheckoutLink({
		organizationId,
		selection: { planoBase: link.planoBase, ciclo: link.ciclo, adicionais: link.adicionais },
		dataExpiracao: link.dataExpiracao,
		userId: session.user.id,
	});

	console.log("[INFO] [ADMIN_SUBSCRIPTION_CHECKOUT_LINK] Link de assinatura emitido.", {
		organizationId,
		linkId: issued.id,
		adminId: session.user.id,
		planoBase: issued.planoBase,
		ciclo: issued.ciclo,
		adicionais: issued.adicionais,
	});

	return {
		data: { insertedId: issued.id, url },
		message: "Link de assinatura emitido.",
	};
}
export type TCreateSubscriptionCheckoutLinkOutput = Awaited<ReturnType<typeof createSubscriptionCheckoutLink>>;

async function createSubscriptionCheckoutLinkRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.user.admin) throw new createHttpError.Forbidden("Acesso restrito a administradores.");

	const input = CreateSubscriptionCheckoutLinkInputSchema.parse(await request.json());
	const result = await createSubscriptionCheckoutLink({ input, session });
	return NextResponse.json(result);
}

// Delete

const DeleteSubscriptionCheckoutLinkInputSchema = z.object({
	organizationId: z.string({
		required_error: "ID da organização não informado.",
		invalid_type_error: "Tipo inválido para ID da organização.",
	}),
});
export type TDeleteSubscriptionCheckoutLinkInput = z.infer<typeof DeleteSubscriptionCheckoutLinkInputSchema>;

async function deleteSubscriptionCheckoutLink({ input, session }: { input: TDeleteSubscriptionCheckoutLinkInput; session: TAuthUserSession }) {
	const cancelledId = await cancelSubscriptionCheckoutLink({ organizationId: input.organizationId });
	console.log("[INFO] [ADMIN_SUBSCRIPTION_CHECKOUT_LINK] Link de assinatura cancelado.", {
		organizationId: input.organizationId,
		linkId: cancelledId,
		adminId: session.user.id,
	});
	return {
		data: { deletedId: cancelledId },
		message: "Link de assinatura cancelado.",
	};
}
export type TDeleteSubscriptionCheckoutLinkOutput = Awaited<ReturnType<typeof deleteSubscriptionCheckoutLink>>;

async function deleteSubscriptionCheckoutLinkRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.user.admin) throw new createHttpError.Forbidden("Acesso restrito a administradores.");

	const input = DeleteSubscriptionCheckoutLinkInputSchema.parse({ organizationId: request.nextUrl.searchParams.get("organizationId") });
	const result = await deleteSubscriptionCheckoutLink({ input, session });
	return NextResponse.json(result);
}

export const POST = appApiHandler({ POST: createSubscriptionCheckoutLinkRoute });
export const DELETE = appApiHandler({ DELETE: deleteSubscriptionCheckoutLinkRoute });
