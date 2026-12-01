import { formatCashbackValue, formatToMoney } from "@/lib/formatting";
import type { TRedemptionLimit } from "../types";

export function getLimitDescription(limit: TRedemptionLimit): string | null {
	const minimum = limit.valorMinimoCompra > 0 ? `Resgate em compras a partir de ${formatToMoney(limit.valorMinimoCompra)}` : null;
	if (!limit.tipo || limit.valor === null) return minimum;
	const maximum =
		limit.tipo === "FIXO" ? `Limite máximo: ${formatCashbackValue(limit.valor, limit.terminologia)}` : `Limite máximo: ${limit.valor}% do valor da compra`;
	return minimum ? `${maximum} · ${minimum}` : maximum;
}
