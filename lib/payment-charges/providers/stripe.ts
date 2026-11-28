import "server-only";
import { createStripeConnectClient, StripeConnectRequestError, type TStripeConnectClient } from "@/lib/integrations/stripe-connect/client";
import {
	buildStripeSession,
	getStripeCharge,
	getStripeIntent,
	mapStripeSession,
	stripeRefundPending,
} from "@/lib/integrations/stripe-connect/mapping";
import { PaymentChargeProviderError } from "./errors";
import type { TChargeOrderRef, TPaymentChargeProviderAdapter } from "./types";

export function createStripePaymentChargeProvider(
	factory: (account: string) => TStripeConnectClient = createStripeConnectClient,
): TPaymentChargeProviderAdapter {
	function client(ref: TChargeOrderRef) {
		if (ref.configuracao.tipo !== "STRIPE_CONNECT") throw new Error("Configuração Stripe inválida.");
		return factory(ref.configuracao.contaStripeId);
	}
	async function read(ref: TChargeOrderRef) {
		const api = client(ref);
		if (ref.provedorPedidoId) return api.getSession(ref.provedorPedidoId);
		if (!ref.dataInsercao) throw new Error("Data do registro Stripe não informada.");
		let cursor: string | undefined;
		const seen = new Set<string>();
		do {
			const page = await api.listSessions({
				created: { gte: Math.floor(ref.dataInsercao.getTime() / 1000) - 300 },
				limit: 100,
				...(cursor ? { starting_after: cursor } : {}),
			});
			const match = page.data.find((session) => session.client_reference_id === String(ref.numeroProvedor));
			if (match) return api.getSession(match.id);
			if (!page.has_more) return null;
			cursor = page.data.at(-1)?.id;
			if (!cursor || seen.has(cursor)) throw new Error("Paginação Stripe inválida.");
			seen.add(cursor);
		} while (cursor);
		return null;
	}
	async function required(ref: TChargeOrderRef) {
		const session = await read(ref);
		if (!session) throw new Error("Sessão Stripe ainda não localizada.");
		return session;
	}
	return {
		provider: "STRIPE_CONNECT",
		capabilities: {
			metodos: ["CARTAO_CREDITO", "PIX", "BOLETO"],
			registroNaAbertura: true,
			alteraVencimento: false,
			estorno: true,
			webhook: "CONSULTAR",
			divisao: false,
		},
		async register(input) {
			const existing = await read(input);
			if (existing) return mapStripeSession(existing);
			const created = await client(input).createSession(buildStripeSession(input), `payment-charge-order:${input.registroId}`);
			return mapStripeSession(await client(input).getSession(created.id));
		},
		async lookup(ref) {
			try {
				const session = await read(ref);
				return session ? mapStripeSession(session) : null;
			} catch (error) {
				if (ref.provedorPedidoId && error instanceof StripeConnectRequestError && error.status === 404 && error.code === "resource_missing") return null;
				throw error;
			}
		},
		async fetch(ref) {
			return mapStripeSession(await required(ref));
		},
		async cancel(ref) {
			const session = await required(ref);
			let failure: unknown;
			try {
				if (session.status === "open") await client(ref).expireSession(session.id);
				else if (session.status === "complete" && session.payment_status === "unpaid") {
					const intent = getStripeIntent(session);
					if (intent && intent.status !== "canceled") await client(ref).cancelIntent(intent.id);
				}
			} catch (error) {
				failure = error;
			}
			const after = mapStripeSession(await client(ref).getSession(session.id));
			if (failure && after.status === "REGISTRADO") throw failure;
			return after;
		},
		async refund(ref, valor) {
			const session = await required(ref);
			const intent = getStripeIntent(session);
			const charge = getStripeCharge(session);
			if (stripeRefundPending(session) || charge?.refunded) return mapStripeSession(session);
			const cents = Math.round(valor * 100);
			if (
				session.payment_status !== "paid" ||
				!intent ||
				!charge ||
				intent.amount_received !== cents ||
				charge.amount !== cents ||
				charge.amount_refunded !== 0 ||
				(ref.valor !== undefined && Math.round(ref.valor * 100) !== cents)
			)
				throw new PaymentChargeProviderError("Estorno requer conciliação do pagamento no portal Stripe.", true);
			await client(ref).refund(intent.id, cents, `charge-refund:${ref.registroId}:${cents}`);
			return mapStripeSession(await client(ref).getSession(session.id));
		},
		async fetchFees(ref) {
			const session = await required(ref);
			const charge = getStripeCharge(session);
			const balance = charge?.balance_transaction;
			if (!balance || typeof balance === "string") return [];
			return [
				{
					referencia: balance.id,
					valor: (balance.fee + (getStripeIntent(session)?.application_fee_amount ?? 0)) / 100,
					dataDisponibilidade: new Date(balance.available_on * 1000),
				},
			];
		},
		// The platform webhook resolves account -> integration after signature verification.
		async resolveWebhook() {
			return null;
		},
	};
}
export const stripePaymentChargeProvider = createStripePaymentChargeProvider();
