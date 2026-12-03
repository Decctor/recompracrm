import "server-only";
import type { TPaymentChargeProviderAdapter, TChargeOrderRef } from "./types";
import { createBradescoClient, isBradescoTitleNotFound } from "@/lib/integrations/bradesco/client";
import {
	buildBradescoDueDateChange,
	buildBradescoQuery,
	buildBradescoRegistration,
	buildBradescoWriteOff,
	mapBradescoQuery,
	mapBradescoRegistration,
} from "@/lib/integrations/bradesco/mapping";

export function buildBradescoAdapter(makeClient = createBradescoClient): TPaymentChargeProviderAdapter {
	function context(ref: TChargeOrderRef) {
		if (ref.configuracao.tipo !== "BRADESCO_COBRANCA") throw new Error("Integração Bradesco inválida.");
		return { client: makeClient(ref.configuracao), config: ref.configuracao };
	}
	async function fetchTitle(ref: TChargeOrderRef) {
		const { client, config } = context(ref);
		return mapBradescoQuery(await client.query(buildBradescoQuery(config, ref.numeroProvedor)), ref.numeroProvedor, ref.valor);
	}
	/** null only on the bank's explicit "título inexistente" (CBTT0552); anything else throws. */
	async function lookupTitle(ref: TChargeOrderRef) {
		try {
			return await fetchTitle(ref);
		} catch (error) {
			if (isBradescoTitleNotFound(error)) return null;
			throw error;
		}
	}
	return {
		provider: "BRADESCO",
		capabilities: { metodos: ["BOLETO", "PIX"], registroNaAbertura: false, alteraVencimento: true, estorno: false, webhook: "GATILHO", divisao: false },
		async register(input) {
			// Always query first, including the first submission: a retry after a timeout must
			// never mint a second title for the same nosso número.
			const existing = await lookupTitle(input);
			if (existing) return existing;
			const { client } = context(input);
			try {
				return mapBradescoRegistration(await client.register(buildBradescoRegistration(input)), input.numeroProvedor, input.valor);
			} catch (error) {
				// Timeouts, "título já cadastrado" and refusals alike: ask the bank what exists now.
				// Only an explicit "inexistente" lets the original error (definitive or not) stand.
				const after = await lookupTitle(input);
				if (after) return after;
				throw error;
			}
		},
		fetch: fetchTitle,
		lookup: lookupTitle,
		async cancel(ref) {
			const before = await fetchTitle(ref);
			if (before.status !== "REGISTRADO") return before;
			const { client, config } = context(ref);
			await client.cancel(buildBradescoWriteOff(config, ref.numeroProvedor));
			return fetchTitle(ref); // Only an authenticated query reporting 57 permits local cancellation.
		},
		async changeDueDate(ref, date) {
			const before = await fetchTitle(ref);
			if (before.status !== "REGISTRADO") return before;
			// The query never returns the txid; it comes from the registration's artifacts.
			const txid = ref.artefatos?.pixTxid ?? before.artefatos?.pixTxid;
			if (!txid) throw new Error("Txid do boleto não encontrado. Consulte o banco antes de alterar.");
			const { client, config } = context(ref);
			await client.alter(buildBradescoDueDateChange(config, ref.numeroProvedor, date, ref.valor), txid);
			// Callers persist the new due date only when this query echoes it; never infer from HTTP 200.
			return fetchTitle(ref);
		},
		async fetchFees(ref) {
			if (ref.configuracao.tipo !== "BRADESCO_COBRANCA") return [];
			return [{ referencia: `tarifa-boleto:${ref.registroId}`, valor: ref.configuracao.cobranca.tarifaPorBoleto ?? 0, dataDisponibilidade: null }];
		},
		async resolveWebhook() {
			// The webhook route resolves the integration by its secret and syncs the order itself.
			return null;
		},
	};
}
export const bradescoPaymentChargeProvider = buildBradescoAdapter();
