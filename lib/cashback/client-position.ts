import { formatCashbackValue, formatDecimalPlaces, formatToMoney } from "@/lib/formatting";
import type { TCashbackProgramEntity } from "@/services/drizzle/schema";
import { hasAnyCashbackRedemptionSurface } from "./redemption-policy";

/**
 * A posição do cliente no programa de cashback, lida em voz alta para quem conversa com ele —
 * hoje o agente de IA. Funções puras sobre o programa e o saldo: "falta quanto para este
 * prêmio?", "quanto preciso comprar para chegar lá?", "quanto de desconto consigo usar?".
 *
 * Tudo que sai daqui é uma leitura da regra cadastrada, nunca uma promessa: bônus de campanha,
 * acúmulo por parceiro e regras futuras podem mudar o resultado, por isso a estimativa de compra
 * vai rotulada como estimativa.
 */
export type TCashbackPositionProgram = Pick<
	TCashbackProgramEntity,
	| "terminologia"
	| "acumuloTipo"
	| "acumuloValor"
	| "acumuloRegraValorMinimo"
	| "modalidadeDescontosPermitida"
	| "modalidadeRecompensasPermitida"
	| "resgateLimiteTipo"
	| "resgateLimiteValor"
	| "resgateRegraValorMinimo"
	| "resgatePermitirViaPos"
	| "resgatePermitirViaPontoIntegracao"
	| "resgatePermitirViaLojaDigital"
>;

function roundCurrency(value: number) {
	return Math.round(value * 100) / 100;
}

/** Arredonda para cima nos centavos: a estimativa nunca pode ficar abaixo do que de fato falta. */
function ceilCurrency(value: number) {
	return Math.ceil(value * 100 - 1e-9) / 100;
}

export type TCashbackPurchaseEstimate = {
	/** Valor total em compras (R$) estimado para fechar a diferença. `null` quando a regra é por quantidade sem valor mínimo. */
	valorCompras: number | null;
	/** Quantidade de compras, quando o acúmulo é fixo por venda. */
	quantidadeCompras: number | null;
	descricao: string;
};

/**
 * Quanto o cliente precisa comprar para acumular `gap` na moeda do programa, pela regra de
 * acúmulo cadastrada. `null` quando o programa não acumula (valor zero) — aí não há caminho.
 */
export function estimatePurchaseToAccumulate({
	program,
	gap,
}: {
	program: Pick<TCashbackPositionProgram, "acumuloTipo" | "acumuloValor" | "acumuloRegraValorMinimo">;
	gap: number;
}): TCashbackPurchaseEstimate | null {
	if (gap <= 0) return { valorCompras: 0, quantidadeCompras: 0, descricao: "Já alcançado." };
	if (program.acumuloValor <= 0) return null;
	const minimum = Math.max(0, program.acumuloRegraValorMinimo);

	if (program.acumuloTipo === "PERCENTUAL") {
		// Uma compra abaixo do mínimo não acumula nada: a compra estimada nunca fica abaixo dele.
		const purchaseTotal = Math.max(ceilCurrency((gap * 100) / program.acumuloValor), minimum);
		return {
			valorCompras: purchaseTotal,
			quantidadeCompras: null,
			descricao: `Cerca de ${formatToMoney(purchaseTotal)} em compras (estimativa pela regra de acúmulo de ${formatDecimalPlaces(program.acumuloValor)}% por compra${
				minimum > 0 ? `, válida para compras a partir de ${formatToMoney(minimum)}` : ""
			}).`,
		};
	}

	// FIXO: cada venda que passa do mínimo acumula o mesmo valor, então a conta é em compras.
	const purchaseCount = Math.ceil(gap / program.acumuloValor - 1e-9);
	const purchaseTotal = minimum > 0 ? roundCurrency(purchaseCount * minimum) : null;
	return {
		valorCompras: purchaseTotal,
		quantidadeCompras: purchaseCount,
		descricao: `${purchaseCount} compra${purchaseCount === 1 ? "" : "s"}${
			minimum > 0 ? ` de pelo menos ${formatToMoney(minimum)} cada` : ""
		} (estimativa pela regra de acúmulo fixo por compra).`,
	};
}

export type TCashbackPrizeGap = {
	resgatavel: boolean;
	/** Quanto falta de saldo, na moeda do programa. Zero quando já dá para resgatar. */
	falta: number;
	compraEstimada: TCashbackPurchaseEstimate | null;
};

/** Posição do cliente diante de um prêmio: dá para resgatar, ou falta quanto e como chegar lá. */
export function describeCashbackPrizeGap({
	program,
	prizeValue,
	availableBalance,
}: {
	program: Pick<TCashbackPositionProgram, "acumuloTipo" | "acumuloValor" | "acumuloRegraValorMinimo">;
	prizeValue: number;
	availableBalance: number;
}): TCashbackPrizeGap {
	const gap = roundCurrency(Math.max(0, prizeValue - availableBalance));
	const redeemable = gap <= 0;
	return {
		resgatavel: redeemable,
		falta: gap,
		compraEstimada: redeemable ? null : estimatePurchaseToAccumulate({ program, gap }),
	};
}

export type TCashbackDiscountPosition = {
	permitido: boolean;
	/** Teto de saldo que pode virar desconto em uma compra. `null` quando o teto depende do valor da compra (limite percentual). */
	maximoPorCompra: number | null;
	/** Limite percentual sobre o valor de cada compra, quando houver. */
	limitePercentualDaCompra: number | null;
	/** Valor mínimo da compra (antes do cashback) para usar o saldo. `null` quando não há mínimo. */
	valorMinimoCompra: number | null;
	regra: string;
};

/**
 * Quanto do saldo o cliente pode usar como desconto, espelhando `getMaxCashbackToUse` do ponto de
 * interação: o menor entre saldo, valor da compra e o limite do programa. Em programas de pontos
 * o teto sai em pontos — o resgate trata um ponto como um real, e é assim que o caixa aplica.
 */
export function describeCashbackDiscount({
	program,
	availableBalance,
}: {
	program: Pick<
		TCashbackPositionProgram,
		"terminologia" | "modalidadeDescontosPermitida" | "resgateLimiteTipo" | "resgateLimiteValor" | "resgateRegraValorMinimo"
	>;
	availableBalance: number;
}): TCashbackDiscountPosition {
	if (!program.modalidadeDescontosPermitida) {
		return {
			permitido: false,
			maximoPorCompra: null,
			limitePercentualDaCompra: null,
			valorMinimoCompra: null,
			regra: "O programa não usa o saldo como desconto.",
		};
	}
	const minimumPurchase = getCashbackRedemptionMinimumPurchase(program);
	const minimumClause = minimumPurchase !== null ? ` Só vale em compras a partir de ${formatToMoney(minimumPurchase)}.` : "";
	const balance = roundCurrency(Math.max(0, availableBalance));
	const terminology = program.terminologia;
	const limitValue = program.resgateLimiteValor ?? 0;
	const limitPercent = program.resgateLimiteTipo === "PERCENTUAL" && limitValue > 0 ? limitValue : null;
	const limitFixed = program.resgateLimiteTipo === "FIXO" && limitValue > 0 ? limitValue : null;

	if (balance <= 0) {
		return {
			permitido: true,
			maximoPorCompra: 0,
			limitePercentualDaCompra: limitPercent,
			valorMinimoCompra: minimumPurchase,
			regra: "O cliente ainda não tem saldo para usar como desconto.",
		};
	}

	if (limitPercent !== null) {
		return {
			permitido: true,
			maximoPorCompra: null,
			limitePercentualDaCompra: limitPercent,
			valorMinimoCompra: minimumPurchase,
			regra: `Pode usar até ${formatCashbackValue(balance, terminology)} do saldo como desconto, limitado a ${formatDecimalPlaces(limitPercent)}% do valor de cada compra.${minimumClause}`,
		};
	}

	const maxPerPurchase = limitFixed !== null ? Math.min(balance, limitFixed) : balance;
	const cappedByLimit = limitFixed !== null && limitFixed < balance;
	return {
		permitido: true,
		maximoPorCompra: roundCurrency(maxPerPurchase),
		limitePercentualDaCompra: null,
		valorMinimoCompra: minimumPurchase,
		regra:
			(cappedByLimit
				? `Pode usar até ${formatCashbackValue(maxPerPurchase, terminology)} do saldo como desconto por compra (limite do programa; o restante fica para as próximas compras).`
				: `Pode usar até ${formatCashbackValue(maxPerPurchase, terminology)} do saldo como desconto, até o valor da compra.`) + minimumClause,
	};
}

export type TCashbackRedemptionMaximumProgram = Pick<
	TCashbackPositionProgram,
	"modalidadeDescontosPermitida" | "resgateLimiteTipo" | "resgateLimiteValor" | "resgateRegraValorMinimo"
>;

/** Mínimo da compra para usar o cashback como desconto, ou `null` quando o programa não tem mínimo. */
export function getCashbackRedemptionMinimumPurchase(program: Pick<TCashbackPositionProgram, "resgateRegraValorMinimo">): number | null {
	const minimum = program.resgateRegraValorMinimo ?? 0;
	return minimum > 0 ? minimum : null;
}

/**
 * Mensagem quando a compra não alcança o mínimo para usar o cashback como desconto; `null` quando
 * alcança. "A partir de": a compra igual ao mínimo pode resgatar. A base é o valor antes do
 * desconto de cashback, a mesma do limite percentual.
 */
export function getCashbackRedemptionMinimumBlockReason({
	program,
	valueBeforeCashback,
}: {
	program: Pick<TCashbackPositionProgram, "resgateRegraValorMinimo">;
	valueBeforeCashback: number;
}): string | null {
	const minimum = getCashbackRedemptionMinimumPurchase(program);
	if (minimum === null || valueBeforeCashback + 1e-9 >= minimum) return null;
	return `Resgate de cashback disponível em compras a partir de ${formatToMoney(minimum)}.`;
}

/**
 * Teto que a regra do programa dá a esta compra, sem olhar saldo nem o valor como teto: zero abaixo
 * do mínimo da compra; senão o limite fixo, o percentual sobre o valor antes do cashback, ou
 * infinito quando o programa não limita.
 */
function getCashbackRedemptionRuleMaximum({
	program,
	valueBeforeCashback,
	minimumBaseValue = valueBeforeCashback,
}: {
	program: Pick<TCashbackPositionProgram, "resgateLimiteTipo" | "resgateLimiteValor" | "resgateRegraValorMinimo">;
	valueBeforeCashback: number;
	minimumBaseValue?: number;
}): number {
	if (getCashbackRedemptionMinimumBlockReason({ program, valueBeforeCashback: minimumBaseValue })) return 0;
	const limitValue = program.resgateLimiteValor;
	if (!program.resgateLimiteTipo || limitValue === null || limitValue === undefined) return Number.POSITIVE_INFINITY;
	return program.resgateLimiteTipo === "FIXO" ? Math.max(0, limitValue) : Math.max(0, (valueBeforeCashback * limitValue) / 100);
}

/**
 * Quanto do saldo vira desconto NESTA compra: zero abaixo do valor mínimo da compra; acima dele, o
 * menor entre saldo, limite do programa (fixo, ou percentual sobre o valor antes do cashback) e o
 * próprio valor. Única conta do resgate como desconto — PDV, resgate avulso, ponto de interação,
 * loja digital e maquininha conferem por aqui; arredonda para baixo nos centavos para nunca passar
 * do teto que o servidor confere.
 */
export function getCashbackRedemptionMaximum({
	program,
	availableBalance,
	valueBeforeCashback,
	minimumBaseValue,
}: {
	program: TCashbackRedemptionMaximumProgram;
	availableBalance: number;
	valueBeforeCashback: number;
	/**
	 * Valor que o servidor desta superfície compara com o mínimo, quando difere da base do teto — o
	 * PDV confere sobre o total com acréscimos. Ausente = `valueBeforeCashback`.
	 */
	minimumBaseValue?: number;
}): number {
	if (!program.modalidadeDescontosPermitida) return 0;
	const ruleMaximum = getCashbackRedemptionRuleMaximum({ program, valueBeforeCashback, minimumBaseValue });
	const maximum = Math.max(0, Math.min(availableBalance, ruleMaximum, valueBeforeCashback));
	return Math.floor(maximum * 100 + 1e-9) / 100;
}

/**
 * Por que este resgate como desconto fere a regra do programa (mínimo da compra, limite fixo ou
 * percentual), ou `null` quando está dentro. Para os servidores que recebem o valor pronto do
 * cliente: saldo (consumo FIFO), modalidade e superfície são conferidos à parte por cada um.
 */
export function getCashbackRedemptionRuleViolation({
	program,
	redemptionValue,
	valueBeforeCashback,
	terminology,
}: {
	program: TCashbackRedemptionMaximumProgram;
	redemptionValue: number;
	valueBeforeCashback: number;
	terminology: TCashbackPositionProgram["terminologia"];
}): string | null {
	if (redemptionValue <= 0) return null;
	const minimumReason = getCashbackRedemptionMinimumBlockReason({ program, valueBeforeCashback });
	if (minimumReason) return minimumReason;
	const maximum = getCashbackRedemptionRuleMaximum({ program, valueBeforeCashback });
	// Comparação estrita, como as conferências que esta função substituiu: só absorve ruído de float.
	if (redemptionValue > maximum + 1e-9) {
		return `Valor de resgate excede o limite permitido. Máximo: ${formatCashbackValue(maximum, terminology)}`;
	}
	return null;
}

const SURFACE_LABELS: {
	flag: keyof Pick<TCashbackPositionProgram, "resgatePermitirViaPos" | "resgatePermitirViaPontoIntegracao" | "resgatePermitirViaLojaDigital">;
	label: string;
}[] = [
	{ flag: "resgatePermitirViaPos", label: "no caixa da loja (PDV)" },
	{ flag: "resgatePermitirViaPontoIntegracao", label: "no ponto de interação da loja (totem/QR code)" },
	{ flag: "resgatePermitirViaLojaDigital", label: "na loja digital" },
];

/**
 * Onde o cliente resgata, em palavras: o agente informa, não resgata, então precisa apontar o
 * lugar certo. Lista vazia = o programa só acumula (validado no cadastro, mas o dado é legado).
 */
export function listCashbackRedemptionSurfaceLabels(
	program: Pick<TCashbackPositionProgram, "resgatePermitirViaPos" | "resgatePermitirViaPontoIntegracao" | "resgatePermitirViaLojaDigital">,
): string[] {
	if (!hasAnyCashbackRedemptionSurface(program)) return [];
	return SURFACE_LABELS.filter(({ flag }) => program[flag]).map(({ label }) => label);
}
