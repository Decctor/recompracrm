import type { TGetFinancesCashFlowOutput } from "@/app/api/finances/analytics/cash-flow/route";
import type { TGetFinancesDreInput, TGetFinancesDreOutput } from "@/app/api/finances/analytics/dre/route";
import type {
	TGetFinancesReceivablesPayablesInput,
	TGetFinancesReceivablesPayablesOutput,
} from "@/app/api/finances/analytics/receivables-payables/route";
import axios from "axios";
import { useQuery } from "@tanstack/react-query";
import { useDebounceMemo } from "../hooks/use-debounce";

// ============================================================================
// DRE
// ============================================================================

async function fetchFinancesDre(input: TGetFinancesDreInput) {
	const searchParams = new URLSearchParams();
	searchParams.set("periodAfter", input.periodAfter.toISOString());
	searchParams.set("periodBefore", input.periodBefore.toISOString());
	const { data } = await axios.get<TGetFinancesDreOutput>(`/api/finances/analytics/dre?${searchParams.toString()}`);
	return data.data;
}

/** Consulta sem estado próprio: o período vem da URL da tela. */
export function useFinancesDreQuery({ params }: { params: TGetFinancesDreInput }) {
	const debouncedParams = useDebounceMemo(params, 500);
	return {
		...useQuery({
			queryKey: ["finances-analytics-dre", debouncedParams],
			queryFn: () => fetchFinancesDre(debouncedParams),
		}),
		queryKey: ["finances-analytics-dre", debouncedParams],
	};
}

// ============================================================================
// CASH FLOW
// ============================================================================

async function fetchFinancesCashFlow({ horizonDays }: { horizonDays: number }) {
	const searchParams = new URLSearchParams();
	searchParams.set("horizonDays", horizonDays.toString());
	const { data } = await axios.get<TGetFinancesCashFlowOutput>(`/api/finances/analytics/cash-flow?${searchParams.toString()}`);
	return data.data;
}

export function useFinancesCashFlowQuery({ horizonDays }: { horizonDays: number }) {
	return {
		...useQuery({
			queryKey: ["finances-analytics-cash-flow", horizonDays],
			queryFn: () => fetchFinancesCashFlow({ horizonDays }),
		}),
		queryKey: ["finances-analytics-cash-flow", horizonDays],
	};
}

// ============================================================================
// RECEIVABLES & PAYABLES
// ============================================================================

async function fetchFinancesReceivablesPayables(input: TGetFinancesReceivablesPayablesInput) {
	const searchParams = new URLSearchParams();
	searchParams.set("periodAfter", input.periodAfter.toISOString());
	searchParams.set("periodBefore", input.periodBefore.toISOString());
	const { data } = await axios.get<TGetFinancesReceivablesPayablesOutput>(`/api/finances/analytics/receivables-payables?${searchParams.toString()}`);
	return data.data;
}

/** Consulta sem estado próprio: o período vem da URL da tela. */
export function useFinancesReceivablesPayablesQuery({ params }: { params: TGetFinancesReceivablesPayablesInput }) {
	const debouncedParams = useDebounceMemo(params, 500);
	return {
		...useQuery({
			queryKey: ["finances-analytics-receivables-payables", debouncedParams],
			queryFn: () => fetchFinancesReceivablesPayables(debouncedParams),
		}),
		queryKey: ["finances-analytics-receivables-payables", debouncedParams],
	};
}
