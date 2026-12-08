import type { TCouponEntity, TCouponTargetEntity } from "@/services/drizzle/schema";
import type { TCouponBenefitTypeEnum, TDeliveryModeEnum } from "@/schemas/enums";
import { formatCouponCalendarLabel } from "./calendar";
import { getCouponAvailabilityIssue } from "./engine";
import { type TShopReachContext, isCouponOutOfReachInShop } from "./shop-reach";

/**
 * Cupons em destaque na página inicial da loja digital (`coupons.destaqueLojaDigital`).
 *
 * A marcação é a decisão da loja; o que a faixa diz sai do próprio cupom. Por isso um cupom marcado
 * só aparece enquanto o visitante anônimo da vitrine conseguiria de fato usá-lo, e o texto é gerado
 * dos campos que o motor aplica — a faixa nunca promete o que o checkout recusaria.
 */

type THighlightableCoupon = Pick<TCouponEntity, "escopo" | "validacaoModo" | "resgatePermitirViaLojaDigital">;

/**
 * Por que um cupom marcado não pode aparecer na vitrine, independentemente do carrinho e do dia.
 * O cadastro mostra o motivo ao lado da marcação; a vitrine usa a mesma regra para filtrar.
 */
export function getShopHighlightIssue(coupon: THighlightableCoupon, audiencesCount = 0): string | null {
	if (!coupon.resgatePermitirViaLojaDigital) return "O cupom não é resgatável na loja digital.";
	if (coupon.escopo !== "GLOBAL") return "Cupons individuais dependem de quem os recebeu e não aparecem na vitrine.";
	if (coupon.validacaoModo !== "AUTOMATICA") return "Cupons de validação manual são resgatados no balcão e não aparecem na vitrine.";
	if (audiencesCount > 0) return "Cupons com público restrito (tags ou RFM) não aparecem para todos os visitantes da vitrine.";
	return null;
}

type TFeaturedCandidateTarget = Pick<TCouponTargetEntity, "papel" | "produtoId" | "produtoVarianteId" | "grupo">;

export type TShopFeaturedCandidate = Pick<
	TCouponEntity,
	| "id"
	| "ativo"
	| "escopo"
	| "validacaoModo"
	| "vigenciaInicio"
	| "vigenciaFim"
	| "condicaoCalendario"
	| "limiteResgatesTotal"
	| "limiteResgatesPorCliente"
	| "resgatePermitirViaPos"
	| "resgatePermitirViaPontoInteracao"
	| "resgatePermitirViaLojaDigital"
	| "destaqueLojaDigital"
	| "beneficioTipo"
	| "beneficioAplicacao"
	| "beneficioCompreQuantidade"
	| "beneficioLeveQuantidade"
	| "condicaoModalidadesEntrega"
	| "condicaoAlvosOperador"
	| "dataInsercao"
> & {
	alvos: TFeaturedCandidateTarget[];
	quantidadeAudiencias: number;
};

export const SHOP_FEATURED_COUPONS_LIMIT = 5;

/**
 * Filtra e ordena os candidatos. Ordem: o que acaba primeiro vem primeiro (sem prazo vai para o fim),
 * depois o mais recente. O limite por cliente não entra: o visitante ainda não se identificou.
 */
export function selectShopFeaturedCoupons<T extends TShopFeaturedCandidate>({
	coupons,
	totalRedemptionsByCouponId,
	reachContext,
	now = new Date(),
	limit = SHOP_FEATURED_COUPONS_LIMIT,
}: {
	coupons: T[];
	totalRedemptionsByCouponId: Map<string, number>;
	reachContext: TShopReachContext;
	now?: Date;
	limit?: number;
}): T[] {
	return coupons
		.filter((coupon) => {
			if (!coupon.destaqueLojaDigital) return false;
			if (getShopHighlightIssue(coupon, coupon.quantidadeAudiencias)) return false;
			const availabilityIssue = getCouponAvailabilityIssue({
				coupon,
				surface: "LOJA_DIGITAL",
				now,
				totalRedemptionsCount: totalRedemptionsByCouponId.get(coupon.id) ?? 0,
			});
			if (availabilityIssue) return false;
			return !isCouponOutOfReachInShop(coupon, reachContext);
		})
		.toSorted((a, b) => {
			const endA = a.vigenciaFim?.getTime() ?? Number.POSITIVE_INFINITY;
			const endB = b.vigenciaFim?.getTime() ?? Number.POSITIVE_INFINITY;
			if (endA !== endB) return endA - endB;
			return b.dataInsercao.getTime() - a.dataInsercao.getTime();
		})
		.slice(0, limit);
}

/** Nome de um alvo para o cliente: o grupo, o produto ou "produto variante", lidos do cardápio. */
export type TShopFeaturedCatalogProduct = { id: string; nome: string; variantes: Array<{ id: string; nome: string }> };

export function resolveFeaturedTargetLabel(target: TFeaturedCandidateTarget, products: TShopFeaturedCatalogProduct[]): string | null {
	if (target.grupo) return target.grupo;
	if (target.produtoVarianteId) {
		for (const product of products) {
			const variant = product.variantes.find((item) => item.id === target.produtoVarianteId);
			if (variant) return `${product.nome} ${variant.nome}`;
		}
		return null;
	}
	if (target.produtoId) return products.find((product) => product.id === target.produtoId)?.nome ?? null;
	return null;
}

/** O que a vitrine recebe de cada cupom em destaque. */
export type TShopFeaturedCoupon = Pick<
	TCouponEntity,
	| "id"
	| "titulo"
	| "descricao"
	| "imagemCapaUrl"
	| "beneficioTipo"
	| "beneficioAplicacao"
	| "beneficioValor"
	| "beneficioDescontoMaximo"
	| "beneficioCompreQuantidade"
	| "beneficioLeveQuantidade"
	| "condicaoValorMinimoVenda"
	| "condicaoQuantidadeMinimaItens"
	| "condicaoPrimeiraCompra"
	| "condicaoAlvosOperador"
	| "condicaoCalendario"
	| "limiteResgatesPorCliente"
> & {
	condicaoModalidadesEntrega: TDeliveryModeEnum[];
	/** ISO: o mesmo valor chega pela renderização do servidor e pelo JSON da rota do catálogo. */
	vigenciaFim: string | null;
	alvos: Array<{ papel: TCouponTargetEntity["papel"]; rotulo: string }>;
};

/** O que o cadastro sabe de um alvo: o grupo, ou os nomes de produto e variante já carregados. */
type TFeaturedPreviewTarget = {
	papel: TCouponTargetEntity["papel"];
	grupo?: string | null;
	produtoNome?: string | null;
	produtoVarianteNome?: string | null;
	deletar?: boolean | null;
};

/** O cupom em edição: o estado do formulário deixa opcionais campos que o banco sempre tem. */
type TFeaturedPreviewCoupon = Pick<TShopFeaturedCoupon, "titulo" | "beneficioTipo" | "beneficioAplicacao" | "condicaoPrimeiraCompra" | "condicaoAlvosOperador"> & {
	descricao?: string | null;
	imagemCapaUrl?: string | null;
	beneficioValor?: number | null;
	beneficioDescontoMaximo?: number | null;
	beneficioCompreQuantidade?: number | null;
	beneficioLeveQuantidade?: number | null;
	condicaoValorMinimoVenda?: number | null;
	condicaoQuantidadeMinimaItens?: number | null;
	condicaoModalidadesEntrega?: TDeliveryModeEnum[] | null;
	condicaoCalendario?: TShopFeaturedCoupon["condicaoCalendario"];
	limiteResgatesPorCliente?: number | null;
	vigenciaFim?: Date | null;
};

/**
 * O cupom em edição no formato da vitrine, para a prévia do destaque no cadastro. Os rótulos dos
 * alvos vêm dos nomes que o formulário já tem (na vitrine eles vêm do cardápio). O resultado passa
 * pelo mesmo `describeFeaturedCoupon` da loja, então a prévia diz o que a faixa vai dizer.
 */
export function buildFeaturedCouponPreview({ coupon, targets }: { coupon: TFeaturedPreviewCoupon; targets: TFeaturedPreviewTarget[] }): TShopFeaturedCoupon {
	return {
		id: "preview",
		titulo: coupon.titulo.trim() || "Título do cupom",
		descricao: coupon.descricao ?? null,
		imagemCapaUrl: coupon.imagemCapaUrl ?? null,
		beneficioTipo: coupon.beneficioTipo,
		beneficioAplicacao: coupon.beneficioAplicacao,
		beneficioValor: coupon.beneficioValor ?? null,
		beneficioDescontoMaximo: coupon.beneficioDescontoMaximo ?? null,
		beneficioCompreQuantidade: coupon.beneficioCompreQuantidade ?? null,
		beneficioLeveQuantidade: coupon.beneficioLeveQuantidade ?? null,
		condicaoValorMinimoVenda: coupon.condicaoValorMinimoVenda ?? null,
		condicaoQuantidadeMinimaItens: coupon.condicaoQuantidadeMinimaItens ?? null,
		condicaoPrimeiraCompra: coupon.condicaoPrimeiraCompra,
		condicaoAlvosOperador: coupon.condicaoAlvosOperador,
		condicaoCalendario: coupon.condicaoCalendario ?? null,
		condicaoModalidadesEntrega: coupon.condicaoModalidadesEntrega ?? [],
		limiteResgatesPorCliente: coupon.limiteResgatesPorCliente ?? null,
		vigenciaFim: coupon.vigenciaFim ? coupon.vigenciaFim.toISOString() : null,
		alvos: targets.flatMap((target) => {
			if (target.deletar) return [];
			const productLabel = target.produtoNome ? [target.produtoNome, target.produtoVarianteNome].filter(Boolean).join(" ") : null;
			const rotulo = target.grupo || productLabel;
			return rotulo ? [{ papel: target.papel, rotulo }] : [];
		}),
	};
}

const SAO_PAULO_DAY_MONTH = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

/** "R$ 80" para valor redondo, "R$ 39,90" com centavos: a faixa é curta e "R$ 80,00" pesa. */
export function formatFeaturedMoney(value: number): string {
	const hasCents = Math.round(value * 100) % 100 !== 0;
	return `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: hasCents ? 2 : 0, maximumFractionDigits: 2 })}`;
}

function formatPercent(value: number): string {
	return value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

function joinLabels(labels: string[]): string {
	if (labels.length <= 1) return labels[0] ?? "";
	return `${labels.slice(0, -1).join(", ")} e ${labels[labels.length - 1]}`;
}

/** Até dois nomes por extenso; daí em diante "A e mais N", para caber na faixa. */
function shortLabels(labels: string[]): string {
	if (labels.length <= 2) return joinLabels(labels);
	return `${labels[0]} e mais ${labels.length - 1}`;
}

function splitTargets(coupon: Pick<TShopFeaturedCoupon, "alvos">) {
	const gifts = coupon.alvos.filter((target) => target.papel === "BENEFICIADO").map((target) => target.rotulo);
	const eligible = coupon.alvos.filter((target) => target.papel === "ELEGIVEL").map((target) => target.rotulo);
	return { gifts, eligible };
}

const ITEM_SCOPED: TCouponBenefitTypeEnum[] = ["PRECO_FIXO", "COMPRE_X_LEVE_Y"];

/**
 * O benefício vale só para alguns itens: preço fixo e leve-pague sempre; desconto fixo/percentual
 * quando aplicado em `ITENS_ELEGIVEIS` (o motor desconta só dos beneficiados, senão dos elegíveis).
 */
function isItemScoped(coupon: Pick<TShopFeaturedCoupon, "beneficioTipo" | "beneficioAplicacao">): boolean {
	if (ITEM_SCOPED.includes(coupon.beneficioTipo)) return true;
	return (
		coupon.beneficioAplicacao === "ITENS_ELEGIVEIS" && (coupon.beneficioTipo === "DESCONTO_PERCENTUAL" || coupon.beneficioTipo === "DESCONTO_FIXO")
	);
}

/** A oferta em uma frase curta, sem as regras: "Entrega grátis", "Camisetas por R$ 39,90". */
function describeOffer(coupon: TShopFeaturedCoupon): string {
	const { gifts, eligible } = splitTargets(coupon);
	const value = coupon.beneficioValor ?? 0;
	const discountScope = isItemScoped(coupon) ? (gifts.length > 0 ? gifts : eligible) : [];
	const discountSuffix = discountScope.length > 0 ? ` em ${shortLabels(discountScope)}` : "";
	switch (coupon.beneficioTipo) {
		case "FRETE_GRATIS":
			return "Entrega grátis";
		case "DESCONTO_PERCENTUAL":
			return `${formatPercent(value)}% de desconto${discountSuffix}`;
		case "DESCONTO_FIXO":
			return `${formatFeaturedMoney(value)} de desconto${discountSuffix}`;
		case "PRECO_FIXO": {
			const scope = gifts.length > 0 ? gifts : eligible;
			return scope.length > 0 ? `${shortLabels(scope)} por ${formatFeaturedMoney(value)}` : `Por ${formatFeaturedMoney(value)}`;
		}
		case "COMPRE_X_LEVE_Y": {
			const scope = gifts.length > 0 ? gifts : eligible;
			const offer = `Leve ${coupon.beneficioLeveQuantidade ?? 0}, pague ${coupon.beneficioCompreQuantidade ?? 0}`;
			return scope.length > 0 ? `${offer} em ${shortLabels(scope)}` : offer;
		}
		case "BRINDE":
			return gifts.length === 1 ? `${gifts[0]} de brinde` : "Brinde à sua escolha";
	}
}

/**
 * Texto da faixa e regras da tela de detalhes, gerados dos campos que o motor aplica.
 *
 * `resumo` = a oferta + a condição que mais pesa (valor mínimo, senão quantidade mínima) + primeira
 * compra. `regras` = todas as condições, uma por linha, na ordem em que o cliente as encontra.
 */
export function describeFeaturedCoupon(coupon: TShopFeaturedCoupon): { resumo: string; regras: string[] } {
	const { gifts, eligible } = splitTargets(coupon);
	const minValue = coupon.condicaoValorMinimoVenda ?? 0;
	const minItems = coupon.condicaoQuantidadeMinimaItens ?? 0;

	let resumo = describeOffer(coupon);
	if (minValue > 0) resumo += ` acima de ${formatFeaturedMoney(minValue)}`;
	else if (minItems > 1) resumo += ` a partir de ${minItems} itens`;
	if (coupon.condicaoPrimeiraCompra) resumo += " na primeira compra";

	const regras: string[] = [];
	const modes = coupon.condicaoModalidadesEntrega;
	if (coupon.beneficioTipo === "FRETE_GRATIS" || (modes.length > 0 && modes.every((mode) => mode === "ENTREGA"))) {
		regras.push("Só em pedidos com entrega");
	} else if (modes.length > 0 && modes.every((mode) => mode === "RETIRADA")) {
		regras.push("Só em pedidos para retirada");
	}
	if (minValue > 0) regras.push(`Pedido a partir de ${formatFeaturedMoney(minValue)}`);
	if (minItems > 1) regras.push(`A partir de ${minItems} itens no carrinho`);

	if (coupon.beneficioTipo === "BRINDE") {
		if (gifts.length > 1) regras.push(`Brinde à escolha: ${joinLabels(gifts)}`);
		if (eligible.length > 0) regras.push(describeEligibility(eligible, coupon.condicaoAlvosOperador));
	} else if (isItemScoped(coupon)) {
		// Com alvos beneficiados, os elegíveis são condição à parte; sem eles, são o próprio escopo.
		if (gifts.length > 0) {
			regras.push(`Vale para: ${joinLabels(gifts)}`);
			if (eligible.length > 0) regras.push(describeEligibility(eligible, coupon.condicaoAlvosOperador));
		} else if (eligible.length > 0) {
			regras.push(`Vale para: ${joinLabels(eligible)}`);
		}
	} else if (eligible.length > 0) {
		regras.push(describeEligibility(eligible, coupon.condicaoAlvosOperador));
	}

	if (coupon.beneficioTipo === "DESCONTO_PERCENTUAL" && (coupon.beneficioDescontoMaximo ?? 0) > 0) {
		regras.push(`Desconto máximo de ${formatFeaturedMoney(coupon.beneficioDescontoMaximo ?? 0)}`);
	}
	if (coupon.condicaoPrimeiraCompra) regras.push("Só na primeira compra");
	const perClient = coupon.limiteResgatesPorCliente;
	if (perClient === 1) regras.push("Uma vez por cliente");
	else if (perClient && perClient > 1) regras.push(`Até ${perClient} vezes por cliente`);
	// A faixa só mostra o cupom nos dias em que ele vale; a regra avisa quais são os outros.
	const calendarLabel = formatCouponCalendarLabel(coupon.condicaoCalendario);
	if (calendarLabel) regras.push(calendarLabel);
	if (coupon.vigenciaFim) regras.push(`Válido até ${SAO_PAULO_DAY_MONTH.format(new Date(coupon.vigenciaFim))}`);

	return { resumo, regras };
}

function describeEligibility(labels: string[], operator: TShopFeaturedCoupon["condicaoAlvosOperador"]): string {
	if (labels.length === 1) return `Com ${labels[0]} no carrinho`;
	return operator === "TODOS" ? `Com ${joinLabels(labels)} no carrinho` : `Com um destes no carrinho: ${joinLabels(labels)}`;
}
