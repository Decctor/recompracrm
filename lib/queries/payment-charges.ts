import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import type { TGetPagarmeIntegrationsOutput } from "@/app/api/integrations/pagarme/route";
import type { TGetSalePaymentChargesOutput } from "@/app/api/pos/sales/payment-charges/route";

export function usePagarmeIntegrations(enabled = true) {
	const queryKey = ["pagarme-integrations"];
	return {
		...useQuery({ queryKey, queryFn: async () => (await axios.get<TGetPagarmeIntegrationsOutput>("/api/integrations/pagarme")).data.data, enabled }),
		queryKey,
	};
}
export function useSalePaymentCharges(saleId: string) {
	const queryKey = ["sale-payment-charges", saleId];
	return {
		...useQuery({
			queryKey,
			queryFn: async () =>
				(await axios.get<TGetSalePaymentChargesOutput>(`/api/pos/sales/payment-charges?${new URLSearchParams({ saleId })}`)).data.data,
			refetchInterval: 10_000,
		}),
		queryKey,
	};
}
