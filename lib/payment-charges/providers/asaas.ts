import "server-only";
import { z } from "zod";
import { createAsaasClient } from "@/lib/integrations/asaas/client";
import { AsaasPaymentSchema, buildAsaasPayment, mapAsaasPayment } from "@/lib/integrations/asaas/mapping";
import { PaymentChargeProviderError } from "./errors";
import type { TChargeOrderRef, TPaymentChargeProviderAdapter } from "./types";

export function createAsaasPaymentChargeProvider(factory = createAsaasClient): TPaymentChargeProviderAdapter {
	function client(ref: TChargeOrderRef) {
		if (ref.configuracao.tipo !== "ASAAS") throw new Error("Configuração Asaas inválida.");
		return factory(ref.configuracao);
	}
	async function read(ref: TChargeOrderRef) {
		if (ref.provedorPedidoId) {
			const payment = AsaasPaymentSchema.parse(await client(ref).request(`/payments/${encodeURIComponent(ref.provedorPedidoId)}`));
			if (payment.externalReference !== ref.registroId) throw new Error("Referência Asaas divergente do registro.");
			return payment;
		}
		let offset = 0;
		let found: z.infer<typeof AsaasPaymentSchema> | null = null;
		for (;;) {
			const query = new URLSearchParams({ externalReference: ref.registroId, limit: "100", offset: String(offset) });
			const page = z.object({ data: z.array(AsaasPaymentSchema), hasMore: z.boolean() }).parse(await client(ref).request(`/payments?${query}`));
			for (const payment of page.data.filter((row) => row.externalReference === ref.registroId)) {
				if (found && found.id !== payment.id) throw new Error("Mais de uma cobrança Asaas encontrada. Concilie no portal.");
				found = payment;
			}
			if (!page.hasMore) return found;
			if (!page.data.length) throw new Error("Paginação Asaas inválida.");
			offset += page.data.length;
		}
	}
	async function required(ref: TChargeOrderRef) {
		const payment = await read(ref);
		if (!payment) throw new Error("Cobrança Asaas ainda não localizada.");
		return payment;
	}
	return {
		provider: "ASAAS",
		capabilities: {
			metodos: ["PIX", "CARTAO_CREDITO", "BOLETO"],
			registroNaAbertura: true,
			alteraVencimento: false,
			estorno: true,
			webhook: "CONSULTAR",
			divisao: false,
		},
		async register(input) {
			let existing;
			try {
				existing = await read(input);
			} catch (error) {
				if (input.registroEnviadoEm) throw new Error("Não foi possível consultar o registro Asaas já enviado.", { cause: error });
				throw error;
			}
			if (existing) return mapAsaasPayment(existing);
			// Asaas externalReference is a filter, not a provider idempotency guarantee.
			// After an ambiguous attempt, only lookup is safe: never blindly POST again.
			if (input.registroEnviadoEm) throw new Error("Registro Asaas incerto. Concilie no portal antes de tentar novamente.");
			if (!input.pagador?.documento) throw new PaymentChargeProviderError("Informe o documento do pagador para cobrar pelo Asaas.", true);
			// Validate before creating any provider customer.
			buildAsaasPayment(input, "validation");
			const query = new URLSearchParams({ cpfCnpj: input.pagador.documento, limit: "100" });
			const customers = z
				.object({ data: z.array(z.object({ id: z.string(), cpfCnpj: z.string().nullable().optional() })) })
				.parse(await client(input).request(`/customers?${query}`));
			const customer =
				customers.data.find((row) => row.cpfCnpj?.replace(/\D/g, "") === input.pagador!.documento) ??
				z.object({ id: z.string() }).parse(
					await client(input).request("/customers", "POST", {
						name: input.pagador.nome,
						cpfCnpj: input.pagador.documento,
						email: input.pagador.email ?? undefined,
						notificationDisabled: true,
					}),
				);
			if (!input.reserveMutation) throw new Error("Reserva durável do registro Asaas não informada.");
			await input.reserveMutation("REGISTRO");
			const created = AsaasPaymentSchema.parse(await client(input).request("/payments", "POST", buildAsaasPayment(input, customer.id)));
			if (created.externalReference !== input.registroId) throw new Error("Referência Asaas divergente do registro enviado.");
			return mapAsaasPayment(created);
		},
		async fetch(ref) {
			return mapAsaasPayment(await required(ref));
		},
		async lookup(ref) {
			const payment = await read(ref);
			if (!payment && ref.registroEnviadoEm) throw new Error("Não foi possível comprovar ausência após tentativa Asaas incerta.");
			return payment ? mapAsaasPayment(payment) : null;
		},
		async cancel(ref) {
			const payment = await required(ref);
			const current = mapAsaasPayment(payment);
			if (current.status !== "REGISTRADO") return current;
			let failure: unknown;
			try {
				await client(ref).request(`/payments/${encodeURIComponent(payment.id)}`, "DELETE");
			} catch (error) {
				failure = error;
			}
			const after = mapAsaasPayment(await required({ ...ref, provedorPedidoId: payment.id }));
			if (failure && after.status === "REGISTRADO") throw failure;
			return after;
		},
		async refund(ref, valor) {
			const payment = await required(ref);
			if (
				payment.status === "REFUNDED" ||
				["REFUND_REQUESTED", "REFUND_IN_PROGRESS"].includes(payment.status) ||
				payment.refunds?.some((row) => ["PENDING", "AWAITING_CRITICAL_ACTION_AUTHORIZATION"].includes(row.status))
			)
				return mapAsaasPayment(payment);
			if (
				!["CONFIRMED", "RECEIVED"].includes(payment.status) ||
				payment.billingType === "BOLETO" ||
				payment.refunds?.length ||
				Math.round(payment.value * 100) !== Math.round(valor * 100) ||
				Math.round((ref.valor ?? valor) * 100) !== Math.round(valor * 100)
			)
				throw new PaymentChargeProviderError("Estorno Asaas exige valor integral sem divergências; boleto requer devolução assistida no portal.", true);
			if (ref.estornoEnviadoEm) throw new PaymentChargeProviderError("Estorno Asaas incerto. Consulte e concilie no portal.", true);
			if (!ref.reserveMutation) throw new Error("Reserva durável do estorno Asaas não informada.");
			await ref.reserveMutation("ESTORNO");
			await client(ref).request(`/payments/${encodeURIComponent(payment.id)}/refund`, "POST", { value: valor });
			return mapAsaasPayment(await required({ ...ref, provedorPedidoId: payment.id }));
		},
		async fetchFees(ref) {
			const payment = await required(ref);
			if (!["RECEIVED", "REFUNDED"].includes(payment.status) || payment.netValue == null) return [];
			const fee = Math.round((payment.value - payment.netValue) * 100) / 100;
			if (fee < 0) throw new Error("Taxa Asaas inválida.");
			return [{ referencia: payment.id, valor: fee, dataDisponibilidade: payment.creditDate ? new Date(`${payment.creditDate}T12:00:00-03:00`) : null }];
		},
		async resolveWebhook() {
			return null;
		},
	};
}
export const asaasPaymentChargeProvider = createAsaasPaymentChargeProvider();
