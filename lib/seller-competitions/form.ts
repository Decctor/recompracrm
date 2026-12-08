import type { TCreateSellerCompetitionInput } from "@/app/api/seller-competitions/route";
import type { TSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { resolveCompetitionBounds } from "./periods";

/**
 * O formulário da competição fora do React: o envelope enviado às rotas e a validação por etapa,
 * que o builder usa para saber onde parar e a página da competição para saber o que aplicar.
 * Puro — testado em `seller-competitions.test.ts`.
 */

/** Descrição de um prêmio em dinheiro quando o gestor não escreve outra. Sem o valor: ele é magnitude e o anonimato pode escondê-lo. */
export const CASH_PRIZE_DEFAULT_DESCRIPTION = "Bônus em dinheiro";

export const SELLER_COMPETITION_FORM_SECTIONS = ["FORMATO", "PONTUACAO", "PREMIOS", "PARTICIPANTES", "VISIBILIDADE"] as const;
export type TSellerCompetitionFormSection = (typeof SELLER_COMPETITION_FORM_SECTIONS)[number];

/** Prêmio em dinheiro sem descrição sai com a descrição padrão; texto aparado em todos. */
function normalizePrizes(prizes: TSellerCompetitionState["prizes"]): TSellerCompetitionState["prizes"] {
	return prizes.map((prize) => {
		const descricao = prize.descricao.trim();
		const isCash = prize.valor !== null && prize.valor !== undefined;
		return { ...prize, descricao: descricao || (isCash ? CASH_PRIZE_DEFAULT_DESCRIPTION : descricao) };
	});
}

/** O estado do formulário no envelope das rotas de criar e editar. */
export function buildSellerCompetitionPayload(state: TSellerCompetitionState): Omit<TCreateSellerCompetitionInput, "publish"> {
	const descricao = state.competition.descricao?.trim();
	return {
		competition: {
			...state.competition,
			titulo: state.competition.titulo.trim(),
			descricao: descricao ? descricao : null,
			criterios: state.criteria,
			premiacoes: normalizePrizes(state.prizes),
		},
		period: state.period,
		participantIds: state.competition.escopoParticipantes === "SELECIONADOS" ? state.participantIds : [],
	};
}

/** Erros de uma seção, na ordem em que aparecem na tela. Lista vazia = seção pronta. */
export function validateSellerCompetitionSection(state: TSellerCompetitionState, section: TSellerCompetitionFormSection): string[] {
	const errors: string[] = [];
	switch (section) {
		case "FORMATO": {
			if (state.competition.titulo.trim().length < 2) errors.push("Dê um nome à competição.");
			const bounds = resolveCompetitionBounds({ recorrencia: state.competition.recorrencia, startDay: state.period.startDay, lastDay: state.period.lastDay });
			if (!bounds.ok) errors.push(bounds.erro);
			break;
		}
		case "PONTUACAO": {
			if (state.criteria.length === 0) errors.push("Escolha ao menos um critério de pontuação.");
			if (state.criteria.some((criterion) => !(criterion.pontosPorUnidade > 0))) errors.push("Todo critério precisa valer mais que zero pontos.");
			break;
		}
		case "PREMIOS": {
			for (const prize of state.prizes) {
				const isCash = prize.valor !== null && prize.valor !== undefined;
				const name = prize.tipo === "POSICAO" ? `O prêmio do ${prize.posicao}º lugar` : `O prêmio de ${prize.pontos} pontos`;
				if (prize.tipo === "PONTUACAO_MINIMA" && !(prize.pontos > 0)) errors.push("A pontuação de uma meta precisa ser maior que zero.");
				if (isCash && !((prize.valor ?? 0) > 0)) errors.push(`${name} precisa de um valor.`);
				if (!isCash && !prize.descricao.trim()) errors.push(`${name} precisa de uma descrição.`);
			}
			const positions = state.prizes.flatMap((prize) => (prize.tipo === "POSICAO" ? [prize.posicao] : []));
			if (new Set(positions).size !== positions.length) errors.push("Cada posição pode ter um prêmio só.");
			break;
		}
		case "PARTICIPANTES": {
			if (state.competition.escopoParticipantes === "SELECIONADOS" && state.participantIds.length === 0) errors.push("Marque ao menos um vendedor.");
			break;
		}
		case "VISIBILIDADE":
			break;
	}
	return errors;
}

/** A primeira seção com erro, ou null quando o formulário inteiro está pronto. */
export function findFirstInvalidSellerCompetitionSection(state: TSellerCompetitionState): TSellerCompetitionFormSection | null {
	return SELLER_COMPETITION_FORM_SECTIONS.find((section) => validateSellerCompetitionSection(state, section).length > 0) ?? null;
}

/** A competição gravada (`GET ?id=`) no formato do formulário. */
export type TSellerCompetitionRecord = Pick<TSellerCompetitionState["competition"], "titulo" | "descricao" | "recorrencia" | "escopoParticipantes" | "exibicaoIdentidade" | "exibicaoValores" | "envioRanking"> & {
	criterios: TSellerCompetitionState["criteria"];
	premiacoes: TSellerCompetitionState["prizes"];
	periodo: { startDay: string; lastDay: string | null };
	participantesIds: string[];
};

export function mapSellerCompetitionToState(record: TSellerCompetitionRecord): TSellerCompetitionState {
	return {
		competition: {
			titulo: record.titulo,
			descricao: record.descricao,
			recorrencia: record.recorrencia,
			escopoParticipantes: record.escopoParticipantes,
			exibicaoIdentidade: record.exibicaoIdentidade,
			exibicaoValores: record.exibicaoValores,
			envioRanking: record.envioRanking,
		},
		criteria: record.criterios,
		prizes: record.premiacoes,
		period: { startDay: record.periodo.startDay, lastDay: record.periodo.lastDay },
		participantIds: record.participantesIds,
	};
}

/**
 * O que uma seção da página da competição envia: o rascunho dela por cima do que está gravado. A rota
 * de atualização recebe a competição inteira; reenviar as outras seções a partir do servidor (e não do
 * rascunho delas) é o que deixa duas seções abertas ao mesmo tempo sem se atropelar.
 */
export function mergeSellerCompetitionSection({
	saved,
	draft,
	section,
}: {
	saved: TSellerCompetitionState;
	draft: TSellerCompetitionState;
	section: TSellerCompetitionFormSection;
}): TSellerCompetitionState {
	switch (section) {
		case "FORMATO":
			return {
				...saved,
				competition: { ...saved.competition, titulo: draft.competition.titulo, descricao: draft.competition.descricao, recorrencia: draft.competition.recorrencia },
				period: draft.period,
			};
		case "PONTUACAO":
			return { ...saved, criteria: draft.criteria };
		case "PREMIOS":
			return { ...saved, prizes: draft.prizes };
		case "PARTICIPANTES":
			return { ...saved, competition: { ...saved.competition, escopoParticipantes: draft.competition.escopoParticipantes }, participantIds: draft.participantIds };
		case "VISIBILIDADE":
			return {
				...saved,
				competition: {
					...saved.competition,
					exibicaoIdentidade: draft.competition.exibicaoIdentidade,
					exibicaoValores: draft.competition.exibicaoValores,
					envioRanking: draft.competition.envioRanking,
				},
			};
	}
}
