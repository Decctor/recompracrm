import type { TStockMovementOriginEnum, TStockMovementTypeEnum } from "@/schemas/enums";
import type { DBTransaction } from "@/services/drizzle";
import { productStockLots } from "@/services/drizzle/schema";
import { and, asc, eq, gt, isNull, or, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { applyStockMovement, type TStockMovementDetails } from "./apply-stock-movement";

type StockLotConsumptionLinks = {
	compraId?: string | null;
	compraItemId?: string | null;
	vendaId?: string | null;
	vendaItemId?: string | null;
	producaoId?: string | null;
	producaoEntradaId?: string | null;
	producaoSaidaId?: string | null;
};

type ConsumeStockLotsByFefoParams = {
	trx: DBTransaction;
	organizationId: string;
	userId: string | null;
	produtoId: string;
	produtoVarianteId?: string | null;
	quantidade: number;
	reason: string;
	movementType?: TStockMovementTypeEnum;
	unitCost?: number | null;
	links?: StockLotConsumptionLinks;
	allowPartial?: boolean;
	origin?: TStockMovementOriginEnum;
	details?: TStockMovementDetails;
	/** Inclui lotes vencidos (perda: o vencido é justamente o que se perde). Padrão: só lotes válidos. */
	includeExpired?: boolean;
	/** Data em que o lote precisa estar válido (saída retroativa). Padrão: agora. */
	validAt?: Date | null;
	/** Custo de cada lote baixado, no lugar de `unitCost` (perda sem custo médio usa o custo de origem do lote). */
	resolveLotUnitCost?: (lot: { compraItemId: string | null }) => Promise<number | null>;
};

export type TConsumedStockLot = {
	loteId: string;
	codigoLote: string | null;
	quantidadeConsumida: number;
	quantidadeAnterior: number;
	quantidadePosterior: number;
	dataValidade: Date | null;
	unitCost: number | null;
	/** Custo unitário gravado na baixa deste lote (`custo_unitario_movimentado`). */
	movedUnitCost: number | null;
	applied: boolean;
};

export async function consumeStockLotsByFefo({
	trx,
	organizationId,
	userId,
	produtoId,
	produtoVarianteId,
	quantidade,
	reason,
	movementType = "SAIDA",
	unitCost = null,
	links,
	allowPartial = false,
	origin = "SISTEMA",
	details,
	includeExpired = false,
	validAt,
	resolveLotUnitCost,
}: ConsumeStockLotsByFefoParams): Promise<TConsumedStockLot[]> {
	if (quantidade <= 0) throw new createHttpError.BadRequest("Quantidade para consumo por lote deve ser maior que zero.");

	const variantCondition = produtoVarianteId ? eq(productStockLots.produtoVarianteId, produtoVarianteId) : isNull(productStockLots.produtoVarianteId);
	const availableLots = await trx.query.productStockLots.findMany({
		where: and(
			eq(productStockLots.organizacaoId, organizationId),
			eq(productStockLots.produtoId, produtoId),
			variantCondition,
			eq(productStockLots.status, "ATIVO"),
			gt(productStockLots.quantidadeAtual, 0),
			includeExpired ? undefined : or(isNull(productStockLots.dataValidade), gt(productStockLots.dataValidade, validAt ?? new Date())),
		),
		orderBy: [sql`${productStockLots.dataValidade} ASC NULLS LAST`, asc(productStockLots.dataInsercao), asc(productStockLots.id)],
	});

	const totalAvailable = availableLots.reduce((total, lot) => total + lot.quantidadeAtual, 0);
	if (!allowPartial && totalAvailable < quantidade) {
		throw new createHttpError.BadRequest("Saldo em lotes insuficiente para consumir a quantidade informada.");
	}

	const consumedLots: TConsumedStockLot[] = [];
	let remainingQuantity = quantidade;

	for (const lot of availableLots) {
		if (remainingQuantity <= 0) break;

		const quantityToConsume = Math.min(remainingQuantity, lot.quantidadeAtual);
		const nextQuantity = lot.quantidadeAtual - quantityToConsume;
		const lotUnitCost = resolveLotUnitCost ? await resolveLotUnitCost({ compraItemId: lot.compraItemId ?? null }) : unitCost;

		const movement = await applyStockMovement({
			trx,
			organizationId,
			userId,
			produtoId: lot.produtoId,
			produtoVarianteId: lot.produtoVarianteId,
			signedQuantity: -quantityToConsume,
			movementType,
			reason,
			unitCost: lotUnitCost,
			links: {
				...links,
				loteId: lot.id,
			},
			validateSufficientStock: true,
			origin,
			details,
		});

		await trx
			.update(productStockLots)
			.set({
				quantidadeAtual: nextQuantity,
				// Lote que acaba numa perda foi descartado, como na perda com lote escolhido.
				status: nextQuantity <= 0 ? (details?.natureza === "PERDA" ? "DESCARTADO" : "ESGOTADO") : lot.status,
			})
			.where(and(eq(productStockLots.id, lot.id), eq(productStockLots.organizacaoId, organizationId)));

		consumedLots.push({
			loteId: lot.id,
			codigoLote: lot.codigoLote,
			quantidadeConsumida: quantityToConsume,
			quantidadeAnterior: lot.quantidadeAtual,
			quantidadePosterior: nextQuantity,
			dataValidade: lot.dataValidade,
			unitCost: movement.previousUnitCost,
			movedUnitCost: lotUnitCost,
			applied: movement.applied,
		});

		remainingQuantity -= quantityToConsume;
	}

	return consumedLots;
}

type ConsumeStockLotByIdParams = Omit<ConsumeStockLotsByFefoParams, "allowPartial"> & { loteId: string };

/**
 * Baixa de um lote escolhido (ex.: saldo reincorporado numa produção). Consome até o saldo atual do
 * lote e devolve `null` quando o lote não está mais disponível (esgotado, inativo ou vencido) — o
 * chamador decide o que fazer com o restante (a conclusão de produção segue para FEFO e depois para o
 * saldo geral).
 */
export async function consumeStockLotById({
	trx,
	organizationId,
	userId,
	loteId,
	produtoId,
	produtoVarianteId,
	quantidade,
	reason,
	movementType = "SAIDA",
	unitCost = null,
	links,
	origin = "SISTEMA",
}: ConsumeStockLotByIdParams): Promise<TConsumedStockLot | null> {
	if (quantidade <= 0) throw new createHttpError.BadRequest("Quantidade para consumo por lote deve ser maior que zero.");

	const lot = await trx.query.productStockLots.findFirst({
		where: and(eq(productStockLots.id, loteId), eq(productStockLots.organizacaoId, organizationId)),
	});
	if (!lot) return null;
	if (lot.produtoId !== produtoId || (lot.produtoVarianteId ?? null) !== (produtoVarianteId ?? null)) {
		throw new createHttpError.BadRequest("Lote informado não pertence ao produto consumido.");
	}
	if (lot.status !== "ATIVO" || lot.quantidadeAtual <= 0) return null;
	// Vencido depois de escolhido (produção planejada e concluída dias depois): não baixa — a mesma regra
	// do FEFO, que nunca consome lote vencido. O chamador segue para os lotes válidos.
	if (lot.dataValidade && lot.dataValidade <= new Date()) return null;

	const quantityToConsume = Math.min(quantidade, lot.quantidadeAtual);
	const nextQuantity = lot.quantidadeAtual - quantityToConsume;

	const movement = await applyStockMovement({
		trx,
		organizationId,
		userId,
		produtoId: lot.produtoId,
		produtoVarianteId: lot.produtoVarianteId,
		signedQuantity: -quantityToConsume,
		movementType,
		reason,
		unitCost,
		links: {
			...links,
			loteId: lot.id,
		},
		validateSufficientStock: true,
		origin,
	});

	await trx
		.update(productStockLots)
		.set({
			quantidadeAtual: nextQuantity,
			status: nextQuantity <= 0 ? "ESGOTADO" : lot.status,
		})
		.where(and(eq(productStockLots.id, lot.id), eq(productStockLots.organizacaoId, organizationId)));

	return {
		loteId: lot.id,
		codigoLote: lot.codigoLote,
		quantidadeConsumida: quantityToConsume,
		quantidadeAnterior: lot.quantidadeAtual,
		quantidadePosterior: nextQuantity,
		dataValidade: lot.dataValidade,
		unitCost: movement.previousUnitCost,
		movedUnitCost: unitCost,
		applied: movement.applied,
	};
}
