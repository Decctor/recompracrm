import type { TCreateStockMovementInput } from "@/app/api/inventory/movements/route";
import { getStockMovementDateIssue, resolveOutflowFromRemaining, roundQuantity } from "@/lib/stock/movement-natures";
import type { TStockLossReasonEnum, TStockMovementDirectionEnum, TStockMovementNatureEnum } from "@/schemas/enums";

export type TOutflowMode = "SAIU" | "SOBROU";

/** Um saldo escolhido na etapa de itens, com o que a etapa de quantidades preenche. */
export type TMovementLine = {
	key: string;
	productId: string;
	productVariantId: string | null;
	nome: string;
	varianteNome: string | null;
	unidade: string;
	imagemCapaUrl: string | null;
	/** Motivo só deste item; `null` herda o geral. */
	nature: TStockMovementNatureEnum | null;
	lossReason: TStockLossReasonEnum | null;
	/** Modo só deste item; `null` herda o geral. */
	mode: TOutflowMode | null;
	quantity: number | null;
	remaining: number | null;
	unitCost: number | null;
	lotId: string | null;
	newLot: { code: string; expirationDate: Date | null } | null;
};

/** O que a etapa de quantidades sabe do item pelo servidor (GET /api/inventory/movements/context). */
export type TMovementLineContext = {
	rastreamentoEstoqueAtivo: boolean;
	saldoAtual: number;
	saldoNaData: number;
	precoCusto: number | null;
	ultimaRecontagem: Date | string | null;
	baixaPorVenda: boolean;
	lotes: { id: string; codigoLote: string | null; quantidadeAtual: number; dataValidade: Date | string | null }[];
};

export type TResolvedMovementLine = {
	natureza: TStockMovementNatureEnum;
	mode: TOutflowMode;
	/** Quanto o item movimenta (no modo sobrou, calculado). `null` enquanto não há valor. */
	quantity: number | null;
	/** Sobrou exatamente o saldo: nada saiu, o item não entra na movimentação. */
	ignored: boolean;
	/** O que impede continuar, na linguagem da linha. */
	issue: string | null;
	/** Aviso que não bloqueia. */
	warning: string | null;
	/** Custo unitário que valora a linha na revisão (`null` = desconhecido ou oculto). */
	unitCost: number | null;
};

const EPSILON = 1e-9;

export function formatLineQuantity(value: number, unit: string) {
	return `${value.toLocaleString("pt-BR", { maximumFractionDigits: unit === "UN" ? 0 : 3 })} ${unit}`;
}

export function resolveMovementLine({
	line,
	direction,
	defaultNature,
	globalMode,
	context,
	movementDate,
	now,
}: {
	line: TMovementLine;
	direction: TStockMovementDirectionEnum;
	defaultNature: TStockMovementNatureEnum;
	globalMode: TOutflowMode;
	context: TMovementLineContext | null;
	movementDate: Date | null;
	now: Date;
}): TResolvedMovementLine {
	const natureza = line.nature ?? defaultNature;
	const inflow = direction === "ENTRADA";
	const mode: TOutflowMode = inflow ? "SAIU" : (line.mode ?? globalMode);
	const unit = line.unidade;

	let quantity: number | null = null;
	let ignored = false;
	let issue: string | null = null;

	if (mode === "SOBROU") {
		if (line.remaining == null) issue = "Informe quanto sobrou.";
		else if (context) {
			const outflow = resolveOutflowFromRemaining({ balanceAtDate: context.saldoNaData, remaining: line.remaining });
			if (outflow < -EPSILON) issue = `A sobra passa do saldo${movementDate ? " na data" : ""} (${formatLineQuantity(context.saldoNaData, unit)}).`;
			else if (outflow <= EPSILON) ignored = true;
			else quantity = outflow;
		}
	} else if (line.quantity == null || line.quantity <= 0) {
		issue = inflow ? "Informe quanto entrou." : "Informe quanto saiu.";
	} else {
		quantity = roundQuantity(line.quantity);
	}

	if (!issue && context && !context.rastreamentoEstoqueAtivo) issue = "Rastreamento de estoque desativado para este item.";
	if (!issue && context && !inflow && quantity != null && quantity > context.saldoAtual + EPSILON)
		issue = `Saldo insuficiente: disponível ${formatLineQuantity(context.saldoAtual, unit)}.`;
	if (!issue && context && !inflow && quantity != null && line.lotId) {
		const lot = context.lotes.find((candidate) => candidate.id === line.lotId);
		if (!lot) issue = "O lote escolhido não tem mais saldo.";
		else if (quantity > lot.quantidadeAtual + EPSILON) issue = `Maior que o saldo do lote (${formatLineQuantity(lot.quantidadeAtual, unit)}).`;
	}
	if (!issue && movementDate && context?.ultimaRecontagem) {
		const dateIssue = getStockMovementDateIssue({ date: movementDate, now, lastAdjustmentAt: new Date(context.ultimaRecontagem) });
		if (dateIssue) issue = dateIssue;
	}

	const warning = natureza === "VENDA" && context?.baixaPorVenda ? "Este item já baixa pelas vendas do PDV. Lançar a venda aqui baixa de novo." : null;

	const unitCost = natureza === "BONIFICACAO" ? 0 : inflow ? (line.unitCost ?? context?.precoCusto ?? null) : (context?.precoCusto ?? null);

	return { natureza, mode, quantity, ignored, issue, warning, unitCost };
}

/** Corpo do POST: só os campos que valem para a direção e o modo de cada linha. */
export function buildCreateStockMovementPayload({
	direction,
	defaultNature,
	globalMode,
	movementDate,
	notes,
	lines,
	canViewCosts,
}: {
	direction: TStockMovementDirectionEnum;
	defaultNature: TStockMovementNatureEnum;
	globalMode: TOutflowMode;
	movementDate: Date | null;
	notes: string;
	lines: TMovementLine[];
	canViewCosts: boolean;
}): TCreateStockMovementInput {
	const inflow = direction === "ENTRADA";
	return {
		direction,
		nature: defaultNature,
		movementDate: movementDate ? movementDate.toISOString() : null,
		notes: notes.trim() || null,
		items: lines.map((line) => {
			const natureza = line.nature ?? defaultNature;
			const mode: TOutflowMode = inflow ? "SAIU" : (line.mode ?? globalMode);
			const hasNewLot = inflow && !!line.newLot && (!!line.newLot.code.trim() || !!line.newLot.expirationDate);
			return {
				productId: line.productId,
				productVariantId: line.productVariantId,
				nature: line.nature,
				lossReason: natureza === "PERDA" ? line.lossReason : null,
				quantity: mode === "SAIU" ? line.quantity : null,
				remaining: mode === "SOBROU" ? line.remaining : null,
				unitCost: inflow && canViewCosts && natureza !== "BONIFICACAO" ? line.unitCost : null,
				lotId: inflow ? null : line.lotId,
				newLot:
					hasNewLot && line.newLot
						? { code: line.newLot.code.trim() || null, expirationDate: line.newLot.expirationDate ? line.newLot.expirationDate.toISOString() : null }
						: null,
			};
		}),
	};
}
