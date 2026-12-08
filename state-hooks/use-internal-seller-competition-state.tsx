import { addDaysToKey, instantToDayKey, mondayOfWeekKey } from "@/lib/seller-competitions/calendar";
import { SELLER_COMPETITION_METRICS } from "@/lib/seller-competitions/metrics";
import type { TSellerCompetitionMetricEnum } from "@/schemas/enums";
import {
	SellerCompetitionCriterionSchema,
	SellerCompetitionPeriodInputSchema,
	SellerCompetitionPrizeSchema,
	SellerCompetitionSchema,
} from "@/schemas/seller-competitions";
import { useCallback, useState } from "react";
import { z } from "zod";

/**
 * Estado do formulário de competição. Critérios e prêmios não são linhas filhas (vivem no jsonb da
 * competição), então não carregam `id`/`deletar`: remover é tirar do array.
 */
const SellerCompetitionStateSchema = z.object({
	competition: SellerCompetitionSchema.pick({
		titulo: true,
		descricao: true,
		recorrencia: true,
		escopoParticipantes: true,
		exibicaoIdentidade: true,
		exibicaoValores: true,
		envioRanking: true,
	}),
	criteria: z.array(SellerCompetitionCriterionSchema),
	prizes: z.array(SellerCompetitionPrizeSchema),
	period: SellerCompetitionPeriodInputSchema,
	participantIds: z.array(z.string({ invalid_type_error: "Tipo inválido para ID do vendedor." })),
});
export type TSellerCompetitionState = z.infer<typeof SellerCompetitionStateSchema>;
export type TSellerCompetitionStatePrize = TSellerCompetitionState["prizes"][number];

/** A próxima segunda: uma competição semanal nasce começando numa semana inteira. */
function resolveDefaultStartDay() {
	const today = instantToDayKey(new Date());
	const monday = mondayOfWeekKey(today);
	return monday === today ? today : addDaysToKey(monday, 7);
}

function buildDefaultState(initialState?: Partial<TSellerCompetitionState>): TSellerCompetitionState {
	return {
		competition: {
			titulo: initialState?.competition?.titulo ?? "",
			descricao: initialState?.competition?.descricao ?? null,
			recorrencia: initialState?.competition?.recorrencia ?? "SEMANAL",
			escopoParticipantes: initialState?.competition?.escopoParticipantes ?? "TODOS_ATIVOS",
			exibicaoIdentidade: initialState?.competition?.exibicaoIdentidade ?? "NOMINAL",
			exibicaoValores: initialState?.competition?.exibicaoValores ?? "SO_PONTOS",
			envioRanking: initialState?.competition?.envioRanking ?? { ativo: true, diaSemana: 1, hora: 9 },
		},
		criteria: initialState?.criteria ?? [{ metrica: "VALOR_VENDIDO", pontosPorUnidade: SELLER_COMPETITION_METRICS.VALOR_VENDIDO.pontosPorUnidadePadrao, parametros: null }],
		prizes: initialState?.prizes ?? [],
		period: initialState?.period ?? { startDay: resolveDefaultStartDay(), lastDay: null },
		participantIds: initialState?.participantIds ?? [],
	};
}

export function useInternalSellerCompetitionState({ initialState }: { initialState?: Partial<TSellerCompetitionState> } = {}) {
	const [state, setState] = useState<TSellerCompetitionState>(() => buildDefaultState(initialState));

	const updateCompetition = useCallback((changes: Partial<TSellerCompetitionState["competition"]>) => {
		setState((prev) => ({ ...prev, competition: { ...prev.competition, ...changes } }));
	}, []);

	const updatePeriod = useCallback((changes: Partial<TSellerCompetitionState["period"]>) => {
		setState((prev) => ({ ...prev, period: { ...prev.period, ...changes } }));
	}, []);

	const addCriterion = useCallback((metrica: TSellerCompetitionMetricEnum) => {
		setState((prev) =>
			prev.criteria.some((criterion) => criterion.metrica === metrica)
				? prev
				: { ...prev, criteria: [...prev.criteria, { metrica, pontosPorUnidade: SELLER_COMPETITION_METRICS[metrica].pontosPorUnidadePadrao, parametros: null }] },
		);
	}, []);

	const updateCriterion = useCallback((index: number, changes: Partial<TSellerCompetitionState["criteria"][number]>) => {
		setState((prev) => ({ ...prev, criteria: prev.criteria.map((criterion, current) => (current === index ? { ...criterion, ...changes } : criterion)) }));
	}, []);

	const removeCriterion = useCallback((index: number) => {
		setState((prev) => ({ ...prev, criteria: prev.criteria.filter((_, current) => current !== index) }));
	}, []);

	const addPrize = useCallback((tipo: TSellerCompetitionStatePrize["tipo"]) => {
		setState((prev) => {
			if (tipo === "PONTUACAO_MINIMA") {
				const highest = Math.max(0, ...prev.prizes.flatMap((prize) => (prize.tipo === "PONTUACAO_MINIMA" ? [prize.pontos] : [])));
				return { ...prev, prizes: [...prev.prizes, { tipo, pontos: highest > 0 ? highest * 2 : 100, descricao: "", valor: null }] };
			}
			// O pódio é contínuo: o próximo prêmio é sempre o do lugar seguinte ao último premiado.
			const lastPosition = Math.max(0, ...prev.prizes.flatMap((prize) => (prize.tipo === "POSICAO" ? [prize.posicao] : [])));
			return { ...prev, prizes: [...prev.prizes, { tipo, posicao: lastPosition + 1, descricao: "", valor: null }] };
		});
	}, []);

	const updatePrize = useCallback((index: number, prize: TSellerCompetitionStatePrize) => {
		setState((prev) => ({ ...prev, prizes: prev.prizes.map((current, currentIndex) => (currentIndex === index ? prize : current)) }));
	}, []);

	/** Tirar o 2º lugar de um pódio de três sobe o 3º para 2º: posição premiada sem buraco no meio. */
	const removePrize = useCallback((index: number) => {
		setState((prev) => {
			const removed = prev.prizes[index];
			const remaining = prev.prizes.filter((_, current) => current !== index);
			if (removed?.tipo !== "POSICAO") return { ...prev, prizes: remaining };
			return {
				...prev,
				prizes: remaining.map((prize) => (prize.tipo === "POSICAO" && prize.posicao > removed.posicao ? { ...prize, posicao: prize.posicao - 1 } : prize)),
			};
		});
	}, []);

	const updateParticipantIds = useCallback((participantIds: string[]) => {
		setState((prev) => ({ ...prev, participantIds }));
	}, []);

	const redefineState = useCallback((next: TSellerCompetitionState) => setState(next), []);
	const resetState = useCallback(() => setState(buildDefaultState()), []);

	return {
		state,
		updateCompetition,
		updatePeriod,
		addCriterion,
		updateCriterion,
		removeCriterion,
		addPrize,
		updatePrize,
		removePrize,
		updateParticipantIds,
		redefineState,
		resetState,
	};
}
export type TUseInternalSellerCompetitionState = ReturnType<typeof useInternalSellerCompetitionState>;
