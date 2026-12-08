import type { TSellerCompetitionCriterion, TSellerCompetitionPrize } from "@/schemas/seller-competitions";
import { roundTo, type TSellerMetricValues } from "./metrics";

/**
 * Pontuação, posições e prêmios. Um modo só: pontos por unidade de cada métrica, somados. É a regra
 * que o vendedor consegue fazer de cabeça — e a transparência é o que motiva.
 */

export function computeScore({ criteria, values }: { criteria: Pick<TSellerCompetitionCriterion, "metrica" | "pontosPorUnidade">[]; values: TSellerMetricValues }) {
	let total = 0;
	for (const criterion of criteria) total += (values[criterion.metrica] ?? 0) * criterion.pontosPorUnidade;
	return roundTo(total, 2);
}

export type TScoredSeller = {
	vendedorId: string;
	nome: string;
	avatarUrl: string | null;
	pontuacao: number;
	metricas: TSellerMetricValues;
};

export type TRankedSeller = TScoredSeller & {
	/** Mesma pontuação, mesma posição; a seguinte pula (1, 1, 3). */
	posicao: number;
	/** Pontos que faltam para alcançar a pontuação imediatamente acima; `null` para quem lidera. */
	pontosParaProxima: number | null;
};

/**
 * Ordena e numera. Empate divide a posição e a posição seguinte pula — assim um prêmio de 2º lugar
 * não vai para o terceiro melhor quando dois empatam em 1º. A ordem entre empatados é pelo nome,
 * só para a lista ser estável.
 */
export function rankSellers(sellers: TScoredSeller[]): TRankedSeller[] {
	const sorted = [...sellers].sort(
		(a, b) => b.pontuacao - a.pontuacao || a.nome.localeCompare(b.nome, "pt-BR") || a.vendedorId.localeCompare(b.vendedorId),
	);
	const ranked: TRankedSeller[] = [];
	for (let index = 0; index < sorted.length; index++) {
		const seller = sorted[index]!;
		const previous = ranked[index - 1];
		const posicao = previous && previous.pontuacao === seller.pontuacao ? previous.posicao : index + 1;
		const nextHigher = sorted.slice(0, index).findLast((candidate) => candidate.pontuacao > seller.pontuacao);
		ranked.push({
			...seller,
			posicao,
			pontosParaProxima: nextHigher ? roundTo(nextHigher.pontuacao - seller.pontuacao, 2) : null,
		});
	}
	return ranked;
}

export type TPrizeAward = { descricao: string; valor: number | null };

/**
 * Prêmios de um vendedor. Posição: quem está nela (empatados recebem o prêmio da posição cada um).
 * Pontuação mínima: todo mundo que alcançou. Os dois somam. Sem ponto nenhum, sem prêmio: quando o
 * time inteiro zera, ninguém "vence" a semana.
 */
export function resolvePrizeAward({ posicao, pontuacao, prizes }: { posicao: number; pontuacao: number; prizes: TSellerCompetitionPrize[] }): TPrizeAward | null {
	if (pontuacao <= 0) return null;
	const matched = prizes.filter((prize) => (prize.tipo === "POSICAO" ? prize.posicao === posicao : pontuacao >= prize.pontos));
	if (matched.length === 0) return null;
	const monetary = matched.filter((prize) => (prize.valor ?? 0) > 0);
	return {
		descricao: matched.map((prize) => prize.descricao.trim()).join(" + "),
		valor: monetary.length > 0 ? roundTo(monetary.reduce((total, prize) => total + (prize.valor ?? 0), 0), 2) : null,
	};
}

/** Uma linha de prêmio legível: "1º lugar", "a partir de 500 pts". */
export function describePrizeCondition(prize: TSellerCompetitionPrize): string {
	return prize.tipo === "POSICAO" ? `${prize.posicao}º lugar` : `A partir de ${new Intl.NumberFormat("pt-BR").format(prize.pontos)} pts`;
}
