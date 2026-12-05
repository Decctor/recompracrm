import type { TStockLossReasonEnum, TStockMovementTypeEnum } from "@/schemas/enums";

/**
 * Motivos de perda da movimentação. Desde o fluxo de movimentação, a perda manual grava o motivo
 * escolhido (`perdaMotivo`); ele vence. Sem ele (descartes antigos, recontagens), vale o que a
 * própria movimentação prova:
 * - descarte de um lote cuja validade já tinha passado → validade vencida
 * - ajuste negativo (só a recontagem lança AJUSTE) → ajuste de recontagem
 * - o resto → descarte manual (o texto livre segue disponível para exibição)
 */
export const STOCK_LOSS_REASONS = {
	VALIDADE_VENCIDA: "Validade vencida",
	AVARIA: "Avaria",
	TEMPERATURA: "Falha de temperatura",
	EXTRAVIO: "Extravio",
	AJUSTE_RECONTAGEM: "Ajuste de recontagem",
	DESCARTE_MANUAL: "Descarte manual",
} as const;
export type TStockLossReason = keyof typeof STOCK_LOSS_REASONS;

export function inferStockLossReason({
	tipo,
	dataMovimentacao,
	loteDataValidade,
	perdaMotivo = null,
}: {
	tipo: TStockMovementTypeEnum;
	dataMovimentacao: Date;
	loteDataValidade: Date | null;
	perdaMotivo?: TStockLossReasonEnum | null;
}): TStockLossReason {
	if (perdaMotivo === "VENCIMENTO") return "VALIDADE_VENCIDA";
	if (perdaMotivo === "AVARIA" || perdaMotivo === "TEMPERATURA" || perdaMotivo === "EXTRAVIO") return perdaMotivo;
	if (perdaMotivo === "OUTRO") return "DESCARTE_MANUAL";
	if (tipo === "AJUSTE") return "AJUSTE_RECONTAGEM";
	if (loteDataValidade && loteDataValidade.getTime() <= dataMovimentacao.getTime()) return "VALIDADE_VENCIDA";
	return "DESCARTE_MANUAL";
}
