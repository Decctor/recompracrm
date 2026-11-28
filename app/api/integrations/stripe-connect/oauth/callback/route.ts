import { appApiHandler } from "@/lib/app-api";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { ensureFirstPartyFinancialAccount, FIRST_PARTY_ACCOUNT_KEYS } from "@/lib/finances/first-party-accounts";
import { requireStripeIntegrationSession } from "@/lib/integrations/stripe-connect/session";
import { createStripeConnectOAuthClient } from "@/lib/integrations/stripe-connect/client";
import { STRIPE_CONNECT_STATE_COOKIE, verifyStripeConnectState } from "@/lib/integrations/stripe-connect/oauth";
import { assertPaymentChargesEnabled } from "@/lib/payment-charges/release";
import { StripeConnectIntegrationConfigSchema } from "@/schemas/integrations";
import { db } from "@/services/drizzle";
import { integrations } from "@/services/drizzle/schema";
import { and, eq, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";

const CreateStripeConnectIntegrationInputSchema = z.object({
	code: z.string({ required_error: "Código não informado.", invalid_type_error: "Código inválido." }).min(1),
});
export type TCreateStripeConnectIntegrationInput = z.infer<typeof CreateStripeConnectIntegrationInputSchema>;
async function createStripeConnectIntegration({ input, session }: { input: TCreateStripeConnectIntegrationInput; session: TAuthUserSession }) {
	const token = await createStripeConnectOAuthClient().exchange(input.code);
	const account = token.stripe_user_id;
	if (!account?.startsWith("acct_") || typeof token.livemode !== "boolean" || token.scope !== "read_write")
		throw new Error("Autorização Stripe inválida.");
	// Access/refresh tokens and store keys are deliberately never persisted or logged.
	return db.transaction(async (tx) => {
		await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`stripe-connect:${account}`}))`);
		const existing = await tx.query.integrations.findFirst({
			where: and(eq(integrations.tipo, "STRIPE_CONNECT"), eq(integrations.refExterno, account)),
		});
		const orgId = session.membership!.organizacao.id;
		if (existing && existing.organizacaoId !== orgId) throw new Error("Conta Stripe vinculada a outra organização.");
		const id = existing?.id ?? crypto.randomUUID();
		const previous = existing ? StripeConnectIntegrationConfigSchema.parse(existing.configuracao) : null;
		const clearing = await ensureFirstPartyFinancialAccount(tx, { organizationId: orgId, key: FIRST_PARTY_ACCOUNT_KEYS.STRIPE(id), alias: account });
		const configuracao = StripeConnectIntegrationConfigSchema.parse({
			tipo: "STRIPE_CONNECT",
			contaStripeId: account,
			livemode: token.livemode,
			contaFinanceiraId: previous?.contaFinanceiraId ?? clearing.id,
			cobranca: previous?.cobranca ?? { metodos: ["CARTAO_CREDITO"], validadeRegistroMinutos: 60 },
			taxaPlataformaBps: previous?.taxaPlataformaBps ?? 0,
		});
		const values = { ativo: true, dataDesativacao: null, status: "CONECTADO" as const, refExterno: account, configuracao };
		if (existing) await tx.update(integrations).set(values).where(eq(integrations.id, id));
		else
			await tx
				.insert(integrations)
				.values({ ...values, id, tipo: "STRIPE_CONNECT", apelido: `Stripe ${account}`, organizacaoId: orgId, autorId: session.user.id });
		return { id };
	});
}
export type TCreateStripeConnectIntegrationOutput = Awaited<ReturnType<typeof createStripeConnectIntegration>>;

/** Every exit, including session/gate/provider/database failures, is a redirect. */
async function callbackRoute(request: NextRequest) {
	const back = (result: string) =>
		NextResponse.redirect(new URL(`/dashboard/integrations?stripe=${result}`, process.env.NEXT_PUBLIC_APP_URL ?? request.url));
	try {
		const store = await cookies();
		const expected = store.get(STRIPE_CONNECT_STATE_COOKIE)?.value;
		store.set(STRIPE_CONNECT_STATE_COOKIE, "", { path: "/api/integrations/stripe-connect/oauth", maxAge: 0 });
		const session = await requireStripeIntegrationSession(true);
		assertPaymentChargesEnabled(session.membership!.organizacao.id);
		if (!verifyStripeConnectState(request.nextUrl.searchParams.get("state"), expected, session.membership!.organizacao.id)) return back("expirado");
		if (request.nextUrl.searchParams.has("error")) return back("recusado");
		const input = CreateStripeConnectIntegrationInputSchema.parse({ code: request.nextUrl.searchParams.get("code") });
		await createStripeConnectIntegration({ input, session });
		return back("conectado");
	} catch {
		return back("erro");
	}
}
export const GET = appApiHandler({ GET: callbackRoute });
