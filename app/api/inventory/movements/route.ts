import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { canMoveInventory } from "@/lib/permissions/inventory";
import { acceptIncomingCost, canViewCosts, maskCost } from "@/lib/permissions/sensitive-data";
import { applyStockMovement, type TStockMovementDetails } from "@/lib/stock/apply-stock-movement";
import { consumeStockLotsByFefo } from "@/lib/stock/consume-stock-lots-fefo";
import {
	getStockMovementDateIssue,
	getStockMovementNatureDirection,
	getStockMovementSignedQuantity,
	getStockMovementTypeForNature,
	resolveBalanceAtDate,
	resolveOutflowFromRemaining,
	STOCK_MOVEMENT_NATURES,
} from "@/lib/stock/movement-natures";
import { stockEntityKey } from "@/lib/stock/stock-entity-key";
import { registerStockLossAccountingEntry, resolveStockLossUnitCost } from "@/lib/stock/stock-loss-accounting";
import { StockLossReasonEnum, StockMovementDirectionEnum, StockMovementNatureEnum } from "@/schemas/enums";
import { db, type DBTransaction } from "@/services/drizzle";
import { productStockLots, productStockTransactions, productVariants, products } from "@/services/drizzle/schema";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

// 1. Input schema ---------------------------------------------------------------------------------

const CreateStockMovementItemInputSchema = z.object({
	productId: z
		.string({ required_error: "ID do produto não informado.", invalid_type_error: "Tipo inválido para ID do produto." })
		.min(1, { message: "ID do produto não informado." }),
	productVariantId: z.string({ invalid_type_error: "Tipo inválido para ID da variante." }).optional().nullable(),
	// Motivo só deste item; vazio usa o motivo geral da movimentação.
	nature: StockMovementNatureEnum.optional().nullable(),
	lossReason: StockLossReasonEnum.optional().nullable(),
	// Exatamente um dos dois: quanto movimentou, ou (saídas) quanto sobrou na data.
	quantity: z
		.number({ invalid_type_error: "Tipo inválido para quantidade." })
		.positive({ message: "Quantidade deve ser maior que zero." })
		.optional()
		.nullable(),
	remaining: z.number({ invalid_type_error: "Tipo inválido para sobra." }).min(0, { message: "A sobra não pode ser negativa." }).optional().nullable(),
	// Entradas: custo da unidade que entrou, compõe o custo médio. Vazio preserva o custo médio atual.
	unitCost: z
		.number({ invalid_type_error: "Tipo inválido para custo unitário." })
		.min(0, { message: "Custo unitário não pode ser negativo." })
		.optional()
		.nullable(),
	// Saídas: lote específico a baixar. Vazio distribui a baixa entre os lotes por FEFO.
	lotId: z.string({ invalid_type_error: "Tipo inválido para ID do lote." }).optional().nullable(),
	// Entradas: lote a criar para as unidades que entraram.
	newLot: z
		.object({
			code: z.string({ invalid_type_error: "Tipo inválido para código do lote." }).optional().nullable(),
			expirationDate: z
				.string({ invalid_type_error: "Tipo inválido para data de validade do lote." })
				.datetime({ message: "Data de validade do lote inválida." })
				.optional()
				.nullable()
				.transform((value) => (value ? new Date(value) : null)),
		})
		.optional()
		.nullable(),
});

const CreateStockMovementInputSchema = z
	.object({
		direction: StockMovementDirectionEnum,
		nature: StockMovementNatureEnum,
		movementDate: z
			.string({ invalid_type_error: "Tipo inválido para data da movimentação." })
			.datetime({ message: "Data da movimentação inválida." })
			.optional()
			.nullable()
			.transform((value) => (value ? new Date(value) : null)),
		notes: z
			.string({ invalid_type_error: "Tipo inválido para observação." })
			.optional()
			.nullable()
			.transform((value) => value?.trim() || null),
		items: z
			.array(CreateStockMovementItemInputSchema, {
				required_error: "Itens da movimentação não informados.",
				invalid_type_error: "Tipo inválido para itens da movimentação.",
			})
			.min(1, { message: "Informe ao menos um item para movimentar." }),
	})
	.superRefine((input, ctx) => {
		const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });
		if (getStockMovementNatureDirection(input.nature) !== input.direction) issue(["nature"], "O motivo não corresponde à direção da movimentação.");
		const inflow = input.direction === "ENTRADA";
		const seen = new Set<string>();
		input.items.forEach((item, index) => {
			const key = `${item.productId}:${item.productVariantId ?? ""}`;
			if (seen.has(key)) issue(["items", index], "O mesmo item aparece duas vezes na movimentação.");
			seen.add(key);
			const nature = item.nature ?? input.nature;
			if (getStockMovementNatureDirection(nature) !== input.direction) issue(["items", index, "nature"], "O motivo do item não corresponde à direção.");
			if (item.lossReason && nature !== "PERDA") issue(["items", index, "lossReason"], "Motivo de perda só vale para itens com motivo Perda.");
			const hasQuantity = item.quantity != null;
			const hasRemaining = item.remaining != null;
			if (hasQuantity === hasRemaining) issue(["items", index, "quantity"], "Informe a quantidade ou a sobra de cada item.");
			if (inflow && hasRemaining) issue(["items", index, "remaining"], "Entradas não usam sobra.");
			if (inflow && item.lotId) issue(["items", index, "lotId"], "Entradas não baixam lote existente.");
			if (!inflow && item.newLot) issue(["items", index, "newLot"], "Saídas não criam lote.");
			if (!inflow && item.unitCost != null)
				issue(["items", index, "unitCost"], "Saídas usam o custo médio atual; custo unitário não deve ser informado.");
		});
	});
export type TCreateStockMovementInput = z.input<typeof CreateStockMovementInputSchema>;
type TCreateStockMovementParsedInput = z.infer<typeof CreateStockMovementInputSchema>;

// 2. Service --------------------------------------------------------------------------------------

const QUANTITY_EPSILON = 1e-9;

// Trava a linha do produto/variante até o fim da transação: a checagem de saldo e a baixa
// precisam enxergar o mesmo saldo, mesmo com uma venda concorrente.
async function lockStockEntity({
	tx,
	organizationId,
	productId,
	productVariantId,
}: {
	tx: DBTransaction;
	organizationId: string;
	productId: string;
	productVariantId?: string | null;
}) {
	const [product] = await tx
		.select({
			nome: products.nome,
			quantidade: products.quantidade,
			precoCusto: products.precoCusto,
			rastreamentoEstoqueAtivo: products.rastreamentoEstoqueAtivo,
		})
		.from(products)
		.where(and(eq(products.id, productId), eq(products.organizacaoId, organizationId)))
		.for("update");
	if (!product) throw new createHttpError.NotFound("Produto não encontrado para movimentação de estoque.");
	if (!productVariantId) {
		return {
			nome: product.nome,
			quantidade: product.quantidade ?? 0,
			precoCusto: product.precoCusto ?? null,
			rastreamentoEstoqueAtivo: !!product.rastreamentoEstoqueAtivo,
		};
	}

	const [variant] = await tx
		.select({
			produtoId: productVariants.produtoId,
			nome: productVariants.nome,
			quantidade: productVariants.quantidade,
			precoCusto: productVariants.precoCusto,
			rastreamentoEstoqueAtivo: productVariants.rastreamentoEstoqueAtivo,
		})
		.from(productVariants)
		.where(and(eq(productVariants.id, productVariantId), eq(productVariants.organizacaoId, organizationId)))
		.for("update");
	if (!variant) throw new createHttpError.NotFound("Variante de produto não encontrada para movimentação de estoque.");
	if (variant.produtoId !== productId) throw new createHttpError.BadRequest("Variante informada não pertence ao produto.");
	return {
		nome: `${product.nome} (${variant.nome})`,
		quantidade: variant.quantidade ?? 0,
		precoCusto: variant.precoCusto ?? null,
		rastreamentoEstoqueAtivo: !!variant.rastreamentoEstoqueAtivo,
	};
}

function entityTransactionsCondition({
	organizationId,
	productId,
	productVariantId,
}: {
	organizationId: string;
	productId: string;
	productVariantId?: string | null;
}) {
	return and(
		eq(productStockTransactions.organizacaoId, organizationId),
		eq(productStockTransactions.produtoId, productId),
		productVariantId ? eq(productStockTransactions.produtoVarianteId, productVariantId) : isNull(productStockTransactions.produtoVarianteId),
	);
}

/** Último AJUSTE do item: o lançamento retroativo não pode ser anterior a ele. */
async function getLastAdjustmentDate(tx: DBTransaction, entity: { organizationId: string; productId: string; productVariantId?: string | null }) {
	const [row] = await tx
		.select({ data: sql<number | null>`(extract(epoch from max(${productStockTransactions.dataMovimentacao})) * 1000)::float8` })
		.from(productStockTransactions)
		.where(and(entityTransactionsCondition(entity), eq(productStockTransactions.tipo, "AJUSTE")));
	return row?.data != null ? new Date(Number(row.data)) : null;
}

/** Soma do efeito das movimentações do item posteriores à data (para o saldo na data). */
async function getLaterDelta(tx: DBTransaction, entity: { organizationId: string; productId: string; productVariantId?: string | null }, date: Date) {
	const [row] = await tx
		.select({
			delta: sql<number>`coalesce(sum(coalesce(${productStockTransactions.saldoPosterior}, 0) - coalesce(${productStockTransactions.saldoAnterior}, 0)), 0)::float8`,
		})
		.from(productStockTransactions)
		.where(and(entityTransactionsCondition(entity), gt(productStockTransactions.dataMovimentacao, date)));
	return Number(row?.delta ?? 0);
}

function formatQuantity(value: number) {
	return value.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

async function createStockMovement({ input, session }: { input: TCreateStockMovementParsedInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	const userId = session.user.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");

	const inflow = input.direction === "ENTRADA";
	const canViewMovementCosts = canViewCosts(session.membership?.permissoes);
	const now = new Date();
	const grupoId = crypto.randomUUID();

	return await db.transaction(async (tx) => {
		const items = [];
		const skipped: string[] = [];

		// Trava todos os itens antes de processar, sempre na mesma ordem (a da recontagem): dois
		// lançamentos com os mesmos itens em ordens diferentes não ficam esperando um pelo outro.
		const itemKey = (item: (typeof input.items)[number]) =>
			stockEntityKey({ productId: item.productId, productVariantId: item.productVariantId ?? null });
		const lockedEntities = new Map<string, Awaited<ReturnType<typeof lockStockEntity>>>();
		for (const item of [...input.items].sort((a, b) => itemKey(a).localeCompare(itemKey(b)))) {
			lockedEntities.set(
				itemKey(item),
				await lockStockEntity({ tx, organizationId, productId: item.productId, productVariantId: item.productVariantId }),
			);
		}

		for (const item of input.items) {
			const entity = lockedEntities.get(itemKey(item));
			if (!entity) throw new createHttpError.InternalServerError("Item da movimentação não foi travado.");
			if (!entity.rastreamentoEstoqueAtivo) {
				throw new createHttpError.BadRequest(`"${entity.nome}" não possui rastreamento de estoque ativo.`);
			}
			const entityRef = { organizationId, productId: item.productId, productVariantId: item.productVariantId ?? null };

			if (input.movementDate) {
				const dateIssue = getStockMovementDateIssue({ date: input.movementDate, now, lastAdjustmentAt: await getLastAdjustmentDate(tx, entityRef) });
				if (dateIssue) throw new createHttpError.BadRequest(`"${entity.nome}": ${dateIssue}`);
			}

			// Modo "Sobrou": a saída é o saldo na data menos a sobra, calculado aqui com o saldo travado.
			let quantity = item.quantity ?? 0;
			if (item.remaining != null) {
				const balanceAtDate = input.movementDate
					? resolveBalanceAtDate({ currentBalance: entity.quantidade, laterDeltas: [await getLaterDelta(tx, entityRef, input.movementDate)] })
					: entity.quantidade;
				quantity = resolveOutflowFromRemaining({ balanceAtDate, remaining: item.remaining });
				if (quantity < -QUANTITY_EPSILON) {
					throw new createHttpError.BadRequest(
						`"${entity.nome}": a sobra informada (${formatQuantity(item.remaining)}) é maior que o saldo na data (${formatQuantity(balanceAtDate)}).`,
					);
				}
				// Nada saiu: o item não gera movimentação.
				if (quantity <= QUANTITY_EPSILON) {
					skipped.push(entity.nome);
					continue;
				}
			}

			const natureza = item.nature ?? input.nature;
			const movementType = getStockMovementTypeForNature(natureza);
			const signedQuantity = getStockMovementSignedQuantity({ natureza, quantity });
			const saldoAnterior = entity.quantidade;
			const saldoPosterior = saldoAnterior + signedQuantity;
			// Lançamento manual nunca leva o saldo a negativo: se o saldo do app está abaixo do real,
			// o caminho é a recontagem, não uma saída que esconde a divergência.
			if (saldoPosterior < -QUANTITY_EPSILON) {
				throw new createHttpError.BadRequest(
					`Saldo insuficiente para "${entity.nome}": disponível ${formatQuantity(saldoAnterior)}, informado ${formatQuantity(quantity)}.`,
				);
			}

			const reason = input.notes ?? "";
			const details: TStockMovementDetails = {
				natureza,
				perdaMotivo: natureza === "PERDA" ? (item.lossReason ?? null) : null,
				grupoId,
				dataMovimentacao: input.movementDate,
			};
			const base = {
				produtoId: item.productId,
				produtoVarianteId: item.productVariantId ?? null,
				natureza,
				quantidade: quantity,
				saldoAnterior,
				saldoPosterior,
			};

			if (inflow) {
				let loteId: string | null = null;
				if (item.newLot && (item.newLot.code?.trim() || item.newLot.expirationDate)) {
					const [lot] = await tx
						.insert(productStockLots)
						.values({
							organizacaoId: organizationId,
							produtoId: item.productId,
							produtoVarianteId: item.productVariantId ?? null,
							codigoLote: item.newLot.code?.trim() || null,
							dataValidade: item.newLot.expirationDate ?? null,
							quantidadeInicial: quantity,
							quantidadeAtual: quantity,
							status: "ATIVO",
						})
						.returning({ id: productStockLots.id });
					loteId = lot?.id ?? null;
					if (!loteId) throw new createHttpError.InternalServerError("Erro ao criar lote da movimentação.");
				}

				// Bonificação entra a custo zero (não revela custo a ninguém). Nas demais, quem não vê custos
				// não informa custo: a entrada segue sem custo e mantém o custo médio atual.
				const unitCost = natureza === "BONIFICACAO" ? 0 : (acceptIncomingCost(item.unitCost ?? null, canViewMovementCosts) ?? null);
				await applyStockMovement({
					trx: tx,
					organizationId,
					userId,
					produtoId: item.productId,
					produtoVarianteId: item.productVariantId ?? null,
					signedQuantity,
					movementType,
					reason,
					unitCost,
					links: { loteId },
					origin: "MANUAL",
					details,
				});

				items.push({ ...base, lotesAfetados: loteId ? 1 : 0, perda: null });
				continue;
			}

			const lot = item.lotId
				? await tx.query.productStockLots.findFirst({
						where: (fields, { and, eq }) => and(eq(fields.id, item.lotId ?? ""), eq(fields.organizacaoId, organizationId)),
					})
				: null;
			if (item.lotId) {
				if (!lot) throw new createHttpError.NotFound("Lote não encontrado.");
				if (lot.produtoId !== item.productId || (lot.produtoVarianteId ?? null) !== (item.productVariantId ?? null)) {
					throw new createHttpError.BadRequest("Lote informado não pertence ao produto da movimentação.");
				}
				if (lot.status === "DESCARTADO" || lot.status === "ESGOTADO" || lot.quantidadeAtual <= 0) {
					throw new createHttpError.BadRequest("Lote informado não possui saldo disponível.");
				}
				if (quantity > lot.quantidadeAtual + QUANTITY_EPSILON) {
					throw new createHttpError.BadRequest(`"${entity.nome}": quantidade maior que o saldo do lote (${formatQuantity(lot.quantidadeAtual)}).`);
				}
			}

			// Saídas registram o custo médio atual como custo movimentado (valoram a saída sem alterar
			// a média). A perda segue a mesma valoração do descarte de lote, que também cai no custo
			// de origem do lote quando o produto nunca teve custo.
			const unitCost =
				natureza === "PERDA"
					? await resolveStockLossUnitCost({
							trx: tx,
							organizationId,
							produtoId: item.productId,
							produtoVarianteId: item.productVariantId ?? null,
							compraItemId: lot?.compraItemId ?? null,
						})
					: entity.precoCusto;

			// Quantidade com custo conhecido e o valor dela, para o lançamento contábil da perda (cada lote
			// baixado por FEFO pode ter um custo de origem diferente).
			const valuation = { quantity: 0, value: 0 };
			const addValuation = (valuedQuantity: number, valuedUnitCost: number | null) => {
				if (valuedUnitCost == null) return;
				valuation.quantity += valuedQuantity;
				valuation.value += valuedQuantity * valuedUnitCost;
			};

			let lotesAfetados = 0;
			if (lot) {
				await applyStockMovement({
					trx: tx,
					organizationId,
					userId,
					produtoId: item.productId,
					produtoVarianteId: item.productVariantId ?? null,
					signedQuantity,
					movementType,
					reason,
					unitCost,
					links: { loteId: lot.id, producaoId: lot.producaoId },
					validateSufficientStock: true,
					origin: "MANUAL",
					details,
				});
				const nextLotQuantity = Math.max(0, lot.quantidadeAtual - quantity);
				await tx
					.update(productStockLots)
					.set({
						quantidadeAtual: nextLotQuantity,
						status: nextLotQuantity <= QUANTITY_EPSILON ? (natureza === "PERDA" ? "DESCARTADO" : "ESGOTADO") : lot.status,
					})
					.where(and(eq(productStockLots.id, lot.id), eq(productStockLots.organizacaoId, organizationId)));
				lotesAfetados = 1;
				addValuation(quantity, unitCost);
			} else {
				// Sem lote escolhido: a baixa percorre os lotes ativos por FEFO, para o sub-razão de lotes
				// continuar somando o saldo. O que os lotes não cobrirem sai do saldo sem vínculo de lote.
				const consumedLots = await consumeStockLotsByFefo({
					trx: tx,
					organizationId,
					userId,
					produtoId: item.productId,
					produtoVarianteId: item.productVariantId ?? null,
					quantidade: quantity,
					reason,
					movementType,
					unitCost,
					allowPartial: true,
					origin: "MANUAL",
					details,
					// A perda alcança lotes vencidos (é o que se perde); as demais saídas, os lotes válidos na
					// data da movimentação, mesmo que tenham vencido depois.
					includeExpired: natureza === "PERDA",
					validAt: input.movementDate ?? now,
					// Sem custo médio, cada lote da perda vale o custo da compra que o criou.
					resolveLotUnitCost:
						natureza === "PERDA" && unitCost == null
							? (consumedLot) =>
									resolveStockLossUnitCost({
										trx: tx,
										organizationId,
										produtoId: item.productId,
										produtoVarianteId: item.productVariantId ?? null,
										compraItemId: consumedLot.compraItemId,
									})
							: undefined,
				});
				lotesAfetados = consumedLots.length;
				for (const consumed of consumedLots) addValuation(consumed.quantidadeConsumida, consumed.movedUnitCost);
				const consumedTotal = consumedLots.reduce((total, consumed) => total + consumed.quantidadeConsumida, 0);
				const remainder = quantity - consumedTotal;
				if (remainder > QUANTITY_EPSILON) {
					await applyStockMovement({
						trx: tx,
						organizationId,
						userId,
						produtoId: item.productId,
						produtoVarianteId: item.productVariantId ?? null,
						signedQuantity: -remainder,
						movementType,
						reason,
						unitCost,
						validateSufficientStock: true,
						origin: "MANUAL",
						details,
					});
					addValuation(remainder, unitCost);
				}
			}

			const perda =
				natureza === "PERDA"
					? await registerStockLossAccountingEntry({
							trx: tx,
							organizationId,
							userId,
							unitCost: valuation.quantity > QUANTITY_EPSILON ? valuation.value / valuation.quantity : null,
							quantity: valuation.quantity,
							title: `PERDA ${entity.nome}`.toUpperCase(),
							notes: input.notes ?? STOCK_MOVEMENT_NATURES.PERDA.label,
							loteId: lot?.id ?? null,
							competenceDate: input.movementDate,
						})
					: null;

			items.push({
				...base,
				lotesAfetados,
				perda: perda
					? { ...perda, valor: maskCost(perda.valor, canViewMovementCosts), custoUnitario: maskCost(perda.custoUnitario, canViewMovementCosts) }
					: null,
			});
		}

		if (items.length === 0) throw new createHttpError.BadRequest("Nenhum item saiu: as sobras informadas são iguais aos saldos.");

		const lossEntries = items.filter((item) => item.perda?.lancamentoContabilId).length;
		const baseMessage = items.length === 1 ? "Movimentação registrada com sucesso." : `${items.length} itens movimentados com sucesso.`;
		const messageParts = [baseMessage];
		if (skipped.length > 0)
			messageParts.push(skipped.length === 1 ? "1 item sem saída foi ignorado." : `${skipped.length} itens sem saída foram ignorados.`);
		if (lossEntries > 0) messageParts.push("Lançamento contábil de perda gerado.");

		return {
			data: { grupoId, items, ignorados: skipped },
			message: messageParts.join(" "),
		};
	});
}
export type TCreateStockMovementOutput = Awaited<ReturnType<typeof createStockMovement>>;

// 3. Route handler --------------------------------------------------------------------------------

async function createStockMovementRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!canMoveInventory(session.membership.permissoes))
		throw new createHttpError.Forbidden("Você não possui permissão para lançar movimentações de estoque.");
	const input = CreateStockMovementInputSchema.parse(await request.json());
	const result = await createStockMovement({ input, session });
	return NextResponse.json(result);
}

// 4. Method export --------------------------------------------------------------------------------

export const POST = appApiHandler({ POST: createStockMovementRoute });
