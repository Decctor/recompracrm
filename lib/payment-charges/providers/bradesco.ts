import "server-only";
import type { TPaymentChargeProviderAdapter, TChargeOrderRef } from "./types";
import { createBradescoClient, BradescoRequestError } from "@/lib/integrations/bradesco/client";
import { bankDate } from "@/lib/integrations/bradesco/contracts";
import { buildBradescoQuery, buildBradescoRegistration, mapBradescoTitle } from "@/lib/integrations/bradesco/mapping";

export function buildBradescoAdapter(makeClient = createBradescoClient): TPaymentChargeProviderAdapter {
	function context(ref: TChargeOrderRef) {
		if (ref.configuracao.tipo !== "BRADESCO_COBRANCA") throw new Error("Integração Bradesco inválida.");
		return { client: makeClient(ref.configuracao), body: buildBradescoQuery(ref.configuracao, ref.numeroProvedor) };
	}
	async function fetchTitle(ref: TChargeOrderRef) {
		const { client, body } = context(ref);
		return mapBradescoTitle(await client.query(body), ref.numeroProvedor, false, ref.valor);
	}
	return {
		provider: "BRADESCO",
		capabilities: { metodos: ["BOLETO", "PIX"], registroNaAbertura: false, alteraVencimento: true, estorno: false, webhook: "GATILHO", divisao: false },
		async register(input) {
			// Always query first, including first submission: timeout/retry cannot mint a second title.
			try {
				return await fetchTitle(input);
			} catch (error) {
				// TODO(bank): homologate explicit title-not-found response. Ambiguous errors never register.
				if (!(error instanceof BradescoRequestError) || error.status !== 404) throw error;
			}
			const { client } = context(input);
			try {
				return mapBradescoTitle(await client.register(buildBradescoRegistration(input)), input.numeroProvedor, true, input.valor);
			} catch (error) {
				if (error instanceof BradescoRequestError && error.definitive) throw error;
				// Includes duplicate code 69 and transport timeout; query before any future submission.
				return fetchTitle(input);
			}
		},
		fetch: fetchTitle,
		async lookup(ref) {
			try {
				return await fetchTitle(ref);
			} catch (error) {
				// TODO(bank): same not-found contract as register; ambiguous errors keep throwing.
				if (error instanceof BradescoRequestError && error.status === 404) return null;
				throw error;
			}
		},
		async cancel(ref) {
			const before = await fetchTitle(ref);
			if (before.status !== "REGISTRADO") return before;
			const { client, body } = context(ref);
			await client.cancel({ ...body, codigoBaixa: 57 });
			return fetchTitle(ref); // Only authenticated confirmation of 57 permits local cancellation.
		},
		async changeDueDate(ref, date) {
			const before = await fetchTitle(ref);
			if (before.status !== "REGISTRADO") return before;
			const txid = before.artefatos?.pixTxid ?? ref.artefatos?.pixTxid;
			if (!txid) throw new Error("Txid do boleto não encontrado. Consulte o banco antes de alterar.");
			const { client, body } = context(ref);
			await client.alter({ ...body, dataVencimento: bankDate(date) }, txid);
			// TODO(bank): query must echo new due date before persisting it; never infer from HTTP 200.
			return fetchTitle(ref);
		},
		async fetchFees(ref) {
			if (ref.configuracao.tipo !== "BRADESCO_COBRANCA") return [];
			return [{ referencia: `tarifa-boleto:${ref.registroId}`, valor: ref.configuracao.cobranca.tarifaPorBoleto ?? 0, dataDisponibilidade: null }];
		},
		async resolveWebhook(request) {
			return { integrationId: new URL(request.url).pathname.split("/").at(-2)!, providerOrderId: null };
		},
	};
}
export const bradescoPaymentChargeProvider = buildBradescoAdapter();
