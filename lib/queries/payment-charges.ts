import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import type { TGetPagarmeIntegrationsOutput } from "@/app/api/integrations/pagarme/route";
import type { TGetSalePaymentChargesOutput } from "@/app/api/pos/sales/payment-charges/route";
import type { TGetPaymentChargesAvailabilityOutput } from "@/app/api/payment-charges/availability/route";

/** Release gate (lib/payment-charges/release.ts). `false` while loading, so nothing flashes in. */
export function usePaymentChargesAvailability() {
	const queryKey = ["payment-charges-availability"];
	const query = useQuery({
		queryKey,
		queryFn: async () => (await axios.get<TGetPaymentChargesAvailabilityOutput>("/api/payment-charges/availability")).data.data,
		staleTime: 5 * 60_000,
	});
	return { ...query, enabled: query.data?.enabled ?? false, queryKey };
}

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

export function useStripeConnectIntegrations(enabled = true) {
	const queryKey = ["stripe-connect-integrations"];
	return {
		...useQuery({
			queryKey,
			queryFn: async () =>
				(await axios.get<import("@/app/api/integrations/stripe-connect/route").TGetStripeConnectIntegrationsOutput>("/api/integrations/stripe-connect"))
					.data.data,
			enabled,
		}),
		queryKey,
	};
}
export function useOnlinePaymentIntegrations(enabled = true) {
	const pagarme = usePagarmeIntegrations(enabled);
	const stripe = useStripeConnectIntegrations(enabled);
	const asaas = useAsaasIntegrations(enabled);
	return {
		data: [...(pagarme.data ?? []), ...(stripe.data ?? []), ...(asaas.data ?? [])],
		isLoading: pagarme.isLoading || stripe.isLoading || asaas.isLoading,
		isError: pagarme.isError || stripe.isError || asaas.isError,
		error: pagarme.error ?? stripe.error ?? asaas.error,
	};
}

export function useAsaasIntegrations(enabled = true) {
	const queryKey = ["asaas-integrations"];
	return {
		...useQuery({
			queryKey,
			enabled,
			queryFn: async () =>
				(await axios.get<import("@/app/api/integrations/asaas/route").TGetAsaasIntegrationsOutput>("/api/integrations/asaas")).data.data,
		}),
		queryKey,
	};
}
