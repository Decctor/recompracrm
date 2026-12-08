import type { TSellerCompetitionIdentityDisplayEnum, TSellerCompetitionValueDisplayEnum } from "@/schemas/enums";
import type { TSellerMetricValues } from "./metrics";

/**
 * O anonimato é decidido aqui, no servidor, e o dado escondido nem sai dele.
 *
 * "Borrado" nunca é um blur por cima do nome real: texto borrado às vezes se recupera, e o tamanho do
 * nome já entrega a pessoa. A tela e a imagem do WhatsApp recebem `nome: null` e desenham um
 * placeholder do mesmo tamanho para todo mundo.
 *
 * Dois eixos independentes, porque são incômodos diferentes:
 * - identidade (`NOMINAL`/`ANONIMA`): quem está acima de mim;
 * - magnitude (`VALORES`/`SO_PONTOS`): quanto o colega vendeu. Vale mesmo com nomes visíveis.
 */

export type TStandingRow = {
	vendedorId: string;
	nome: string;
	avatarUrl: string | null;
	posicao: number;
	pontuacao: number;
	pontosParaProxima: number | null;
	metricas: TSellerMetricValues;
	premiacaoDescricao?: string | null;
	premiacaoValor?: number | null;
};

export type TStandingViewRow = {
	/** `null` quando a linha é de outro vendedor e a competição esconde quem é. */
	vendedorId: string | null;
	nome: string | null;
	avatarUrl: string | null;
	posicao: number;
	pontuacao: number;
	pontosParaProxima: number | null;
	/** `null` quando os valores dos outros não são mostrados. */
	metricas: TSellerMetricValues | null;
	premiacaoDescricao: string | null;
	premiacaoValor: number | null;
	ehVoce: boolean;
};

export type TStandingsViewer =
	/** Gestor: vê tudo, sempre. */
	| { tipo: "GESTOR" }
	/** Um vendedor: vê a si mesmo inteiro e os outros conforme a competição. */
	| { tipo: "VENDEDOR"; vendedorId: string };

export function buildStandingsView({
	rows,
	viewer,
	exibicaoIdentidade,
	exibicaoValores,
}: {
	rows: TStandingRow[];
	viewer: TStandingsViewer;
	exibicaoIdentidade: TSellerCompetitionIdentityDisplayEnum;
	exibicaoValores: TSellerCompetitionValueDisplayEnum;
}): TStandingViewRow[] {
	return rows.map((row) => {
		const isSelf = viewer.tipo === "VENDEDOR" && viewer.vendedorId === row.vendedorId;
		const seesIdentity = viewer.tipo === "GESTOR" || isSelf || exibicaoIdentidade === "NOMINAL";
		const seesValues = viewer.tipo === "GESTOR" || isSelf || exibicaoValores === "VALORES";
		// Prêmio em dinheiro é magnitude; a descrição sem valor acompanha a identidade (um "folga no sábado" anônimo não identifica ninguém).
		return {
			vendedorId: seesIdentity ? row.vendedorId : null,
			nome: seesIdentity ? row.nome : null,
			avatarUrl: seesIdentity ? row.avatarUrl : null,
			posicao: row.posicao,
			pontuacao: row.pontuacao,
			pontosParaProxima: row.pontosParaProxima,
			metricas: seesValues ? row.metricas : null,
			premiacaoDescricao: row.premiacaoDescricao ?? null,
			premiacaoValor: seesValues ? (row.premiacaoValor ?? null) : null,
			ehVoce: isSelf,
		};
	});
}

/**
 * O placar resumido (imagem do WhatsApp, cartões): os cinco primeiros, ou — se quem vê está abaixo
 * deles — o pódio, uma reticência e a linha dele. O placar é de quem recebe: a linha dele sempre
 * aparece.
 */
export function selectCompactStandingRows(rows: TStandingViewRow[], maximumRows = 5): (TStandingViewRow | "GAP")[] {
	const self = rows.find((row) => row.ehVoce);
	if (!self || rows.slice(0, maximumRows).includes(self)) return rows.slice(0, maximumRows);
	return [...rows.slice(0, 3), "GAP", self];
}
