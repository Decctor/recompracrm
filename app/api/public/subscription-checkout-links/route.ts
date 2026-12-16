import { appApiHandler } from "@/lib/app-api";
import { openSubscriptionCheckoutLink } from "@/lib/subscriptions/checkout-links";
import { hashPublicToken } from "@/lib/tabs";
import { enforcePublicRateLimit } from "@/lib/tabs/public-rate-limit";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

// ============================================================================
// Link de assinatura (/assinar/[token]): o clique em "ir para o pagamento". O token bruto viaja no
// body e é resolvido por hash. A situação é revalidada aqui (lib/subscriptions/checkout-links.ts):
// a página pode ter sido aberta antes do pagamento. Só o checkoutUrl sai por esta rota.
// ============================================================================

const OpenSubscriptionCheckoutLinkInputSchema = z.object({
	token: z
		.string({ required_error: "Token não informado.", invalid_type_error: "Tipo inválido para token." })
		.min(16, { message: "Token inválido." })
		.max(128, { message: "Token inválido." }),
});
export type TOpenSubscriptionCheckoutLinkInput = z.infer<typeof OpenSubscriptionCheckoutLinkInputSchema>;

async function openSubscriptionCheckoutLinkService({ input }: { input: TOpenSubscriptionCheckoutLinkInput }) {
	const { checkoutUrl } = await openSubscriptionCheckoutLink({ token: input.token });
	return {
		data: { checkoutUrl },
		message: "Redirecionando para o pagamento.",
	};
}
export type TOpenSubscriptionCheckoutLinkOutput = Awaited<ReturnType<typeof openSubscriptionCheckoutLinkService>>;

async function openSubscriptionCheckoutLinkRoute(request: NextRequest) {
	const clientIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
	const input = OpenSubscriptionCheckoutLinkInputSchema.parse(await request.json());
	enforcePublicRateLimit({ key: `subscription-checkout:${clientIp}:${hashPublicToken(input.token).slice(0, 16)}` });
	const result = await openSubscriptionCheckoutLinkService({ input });
	return NextResponse.json(result);
}

export const POST = appApiHandler({ POST: openSubscriptionCheckoutLinkRoute });
