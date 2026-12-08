/**
 * Definição única do template do ranking de vendedores no WhatsApp da plataforma.
 *
 * Compartilhado entre o script que registra o template na Meta
 * (`scripts/create-seller-ranking-template.ts`) e o código que envia: nome, idioma e parâmetros
 * precisam bater, e o texto aprovado não muda depois — só é substituído por outro template.
 *
 * Categoria marketing: é um informe recorrente de desempenho, não aviso sobre uma transação do
 * destinatário. A Meta reclassificaria uma submissão em utilidade, e a categoria errada é motivo de
 * recusa. Entra no plano base: o custo por mensagem é da plataforma.
 *
 * Um template para a parcial e para o resultado: muda só `tipo_ranking`. Corpo começa e termina com
 * texto fixo (a Meta recusa variável nas pontas).
 */
export const SELLER_RANKING_TEMPLATE_NAME = "recompracrm_ranking_vendedor";
export const SELLER_RANKING_TEMPLATE_CATEGORY = "marketing";
export const SELLER_RANKING_TEMPLATE_LANGUAGE = "pt_BR";

/** Domínio gravado no botão do template aprovado. O link resolve no mesmo ambiente do redirecionamento. */
export const SELLER_RANKING_PRODUCTION_ORIGIN = "https://recompracrm.com.br";

export const SELLER_RANKING_PARAM_NAMES = {
	vendedorNome: "vendedor_nome",
	tipoRanking: "tipo_ranking",
	competicaoTitulo: "competicao_titulo",
	organizacaoNome: "organizacao_nome",
	periodo: "periodo",
	posicao: "posicao",
	pontos: "pontos",
	destaque: "destaque",
} as const;

export const SELLER_RANKING_TEMPLATE_BODY_TEXT = `Olá, {{${SELLER_RANKING_PARAM_NAMES.vendedorNome}}}! Saiu o ranking (*{{${SELLER_RANKING_PARAM_NAMES.tipoRanking}}}*) da competição *{{${SELLER_RANKING_PARAM_NAMES.competicaoTitulo}}}* em {{${SELLER_RANKING_PARAM_NAMES.organizacaoNome}}}, referente a {{${SELLER_RANKING_PARAM_NAMES.periodo}}}.

Você está em *{{${SELLER_RANKING_PARAM_NAMES.posicao}}}*, com *{{${SELLER_RANKING_PARAM_NAMES.pontos}}}*. {{${SELLER_RANKING_PARAM_NAMES.destaque}}}

Toque no botão para ver o ranking completo e como cada ponto é calculado.`;

export const SELLER_RANKING_TEMPLATE_FOOTER_TEXT = "RecompraCRM";
export const SELLER_RANKING_TEMPLATE_BUTTON_TEXT = "Ver ranking";
/** A Meta anexa o código do link ao FINAL da URL do botão: `{{1}}` fecha a string. */
export const SELLER_RANKING_TEMPLATE_BUTTON_URL = `${SELLER_RANKING_PRODUCTION_ORIGIN}/redirects?link={{1}}`;

export type TSellerRankingMessageKind = "PARCIAL" | "RESULTADO";

export type TSellerRankingParamName = (typeof SELLER_RANKING_PARAM_NAMES)[keyof typeof SELLER_RANKING_PARAM_NAMES];
export type TSellerRankingMessageValues = Record<TSellerRankingParamName, string>;

const POINTS_FORMATTER = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

function firstName(name: string) {
	return name.trim().split(/\s+/)[0] || name.trim();
}

/**
 * Os valores do corpo para um vendedor, a partir da linha dele na própria visão do ranking. Uma
 * fonte só para o envio e para a prévia do cadastro: o que o gestor lê é o que chega.
 */
export function buildSellerRankingMessageValues({
	kind,
	vendedorNome,
	competicaoTitulo,
	organizacaoNome,
	periodo,
	participantes,
	own,
}: {
	kind: TSellerRankingMessageKind;
	vendedorNome: string;
	competicaoTitulo: string;
	organizacaoNome: string;
	periodo: string;
	participantes: number;
	own: { posicao: number; pontuacao: number; pontosParaProxima: number | null; premiacaoDescricao: string | null };
}): TSellerRankingMessageValues {
	return {
		[SELLER_RANKING_PARAM_NAMES.vendedorNome]: firstName(vendedorNome),
		[SELLER_RANKING_PARAM_NAMES.tipoRanking]: kind === "RESULTADO" ? "resultado final" : "parcial",
		[SELLER_RANKING_PARAM_NAMES.competicaoTitulo]: competicaoTitulo,
		[SELLER_RANKING_PARAM_NAMES.organizacaoNome]: organizacaoNome,
		[SELLER_RANKING_PARAM_NAMES.periodo]: periodo,
		[SELLER_RANKING_PARAM_NAMES.posicao]: formatRankingPosition({ posicao: own.posicao, participantes }),
		[SELLER_RANKING_PARAM_NAMES.pontos]: `${POINTS_FORMATTER.format(own.pontuacao)} pts`,
		[SELLER_RANKING_PARAM_NAMES.destaque]: buildRankingHighlight({
			kind,
			posicao: own.posicao,
			pontosParaProxima: own.pontosParaProxima,
			premiacaoDescricao: own.premiacaoDescricao,
		}),
	} as TSellerRankingMessageValues;
}

/** O corpo como o WhatsApp mostra: o texto aprovado com os valores no lugar das variáveis. */
export function renderSellerRankingMessageBody(values: TSellerRankingMessageValues) {
	return SELLER_RANKING_TEMPLATE_BODY_TEXT.replace(/\{\{(\w+)\}\}/g, (match, name: string) => (name in values ? values[name as TSellerRankingParamName] : match));
}

/** "2º lugar de 8". */
export function formatRankingPosition({ posicao, participantes }: { posicao: number; participantes: number }) {
	return participantes > 1 ? `${posicao}º lugar de ${participantes}` : `${posicao}º lugar`;
}

/**
 * A frase que mais motiva: a distância para a próxima posição. Quem lidera ouve que lidera; no
 * resultado final, o prêmio entra na frase.
 */
export function buildRankingHighlight({
	kind,
	posicao,
	pontosParaProxima,
	premiacaoDescricao,
}: {
	kind: TSellerRankingMessageKind;
	posicao: number;
	pontosParaProxima: number | null;
	premiacaoDescricao: string | null;
}) {
	const points = (value: number) => `${new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 }).format(value)} pts`;
	if (kind === "RESULTADO") {
		if (premiacaoDescricao) return `Parabéns, você foi premiado: ${premiacaoDescricao}.`;
		if (pontosParaProxima !== null) return `Faltaram ${points(pontosParaProxima)} para subir uma posição.`;
		return "Você terminou na liderança!";
	}
	if (pontosParaProxima === null) return posicao === 1 ? "Você está na liderança. Continue assim!" : "Continue assim!";
	return `Faltam ${points(pontosParaProxima)} para subir uma posição.`;
}
