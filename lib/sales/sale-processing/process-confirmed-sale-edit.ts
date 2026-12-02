import { OPEN_PAYMENT_CHARGE_STATUSES } from "@/lib/payment-charges/state-machine";
import { resolveSaleFiscalChoices } from "@/lib/fiscal/sale-credit-choices";
import type { TFiscalSaleChoices } from "@/schemas/fiscal";
import { normalizeCouponGiftItem, roundCouponGiftCurrency } from "@/lib/coupons/gift-pricing";
import { enforceStoreCreditRelease } from "@/lib/finances/store-credit/authorization";
import { resolveSaleFiscalDocumentPreference, type TSaleFiscalDocument } from "@/lib/fiscal/emission-document-policy";
import { assertPOSFiscalEmissionReady, getFiscalDocumentPreview, resolvePOSSaleAddedTaxes } from "@/lib/fiscal/document-preview";
import { NO_SALE_ADDED_TAXES } from "@/lib/fiscal/sale-added-taxes";
import { buildSaleAccountingEntryLines, syncAccountingEntryLines } from "@/lib/finances/accounting-entry-lines";
import { resolveSaleAddedTaxesAccountId } from "@/lib/finances/resolve-accounting-default-accounts";
import { resolveSaleAmountDue } from "@/lib/sales/amount-due";
import { resyncSaleCashbackAccumulation } from "@/lib/cashback/resync-sale-accumulation";
import { type TCouponCartItem, evaluateCouponAgainstCart } from "@/lib/coupons/engine";
import { isFreeShippingRedemption, readCouponRedemptionItemDiscount, readCouponRedemptionWaivedDeliveryFee } from "@/lib/coupons/free-shipping";
import { readCouponItemIdentity } from "@/lib/coupons/gifts";
import type { TCouponBenefitSnapshot } from "@/schemas/coupons";
import { cancelCouponRedemption } from "@/lib/coupons/redemption";
import { getCouponCheckoutConditionIssue, readCouponCheckoutConditions } from "@/lib/coupons/conditions";
import { ACCOUNTING_ENTRY_BALANCE_TOLERANCE, getAccountingEntryBalanceError } from "@/lib/finances/accounting-entry-balance";
import { findActivePaymentAttemptForSale } from "@/lib/payment-attempts";
import { type TCheckoutPaymentSplit, LocalPaymentProvider, resolvePaymentFinancialAccounts } from "@/lib/payments";
import { validateSalesSessionSeller } from "@/lib/sales-sessions";
import { getSaleChangeTotal } from "@/lib/sales/sale-change";
import { resolveSaleEditability } from "@/lib/sales/sale-editability";
import { consumeSaleDiscountApproval } from "@/lib/sales/sale-discount-authorization";
import { toSalesChannelType } from "@/lib/products/sales-channels";
import { SALE_PRICING_CENT_TOLERANCE, saleValuesDiverge, validateSaleItemsPricing } from "@/lib/sales/sale-pricing-validation";
import { POS_REWARD_SALE_ITEM_ORIGIN } from "@/lib/sales/sale-reward-redemption";
import { readShopDeliveryFee } from "@/lib/shop/config";
import type { TDeliveryModeEnum } from "@/schemas/enums";
import type { DBTransaction } from "@/services/drizzle";
import {
	accountingEntries,
	couponRedemptions,
	financialTransactions,
	saleItemModifiers,
	saleItems,
	sales,
	salesSessions,
} from "@/services/drizzle/schema";
import type { TOrganizationEntity } from "@/services/drizzle/schema";
import { and, eq, isNull, ne, notInArray, or } from "drizzle-orm";
import createHttpError from "http-errors";
import { processSaleAutomaticFiscalEmissionIfEligible } from "./process-sale-automatic-fiscal-emission";
import { processStockDeduction } from "./process-stock-deduction";
import { registerSaleChangeTransaction } from "./register-sale-change";
import { reverseSaleItemStock } from "./reverse-sale-item-stock";

/**
 * Edição de venda CONFIRMADA com side-effects sincronizados na mesma transação.
 *
 * O contrato de consistência: a cada edição, o lançamento contábil VENDA é atualizado EM PLACE
 * (`valor` = novo total), as transações financeiras pendentes são regeneradas a partir dos novos
 * splits (as efetivadas nunca são tocadas) e o balanço lançamento↔transações é validado antes do
 * commit — qualquer divergência aborta tudo. Estoque já baixado é ressincronizado por movimentos
 * compensatórios no grão do item. Documento fiscal vivo bloqueia a edição na política
 * (`resolveSaleEditability`), re-checada aqui dentro da transação sob lock.
 */

const DELIVERED_ATTENDANCE_STATUSES = new Set(["ENTREGUE", "PARCIALMENTE_ENTREGUE"]);
const REVERSED_TRANSACTION_STATUSES = ["CANCELADO", "ESTORNADO"];

export type TEditSaleItemModifierInput = {
	opcaoId: string;
	nome: string;
	quantidade: number;
	valorUnitario: number;
	valorTotal: number;
};

export type TEditSaleItemInput = {
	id?: string | null;
	deletar?: boolean;
	produtoId: string;
	produtoVarianteId?: string | null;
	nome: string;
	codigo: string;
	imagemUrl?: string | null;
	quantidade: number;
	valorUnitarioBase: number;
	valorModificadores: number;
	valorUnitarioFinal: number;
	valorTotalBruto: number;
	valorDesconto: number;
	valorTotalLiquido: number;
	modificadores: TEditSaleItemModifierInput[];
	observacoes?: string | null;
};

export type TProcessConfirmedSaleEditInput = {
	organization: TOrganizationEntity;
	saleId: string;
	saleAuthorId: string;
	itens: TEditSaleItemInput[];
	descontosTotal?: number | null;
	acrescimosTotal?: number | null;
	taxaEntrega?: number;
	observacoes?: string | null;
	vendedorId?: string | null;
	vendedorNome?: string | null;
	entregaModalidade?: TDeliveryModeEnum | null;
	entregaLocalizacaoId?: string | null;
	comandaNumero?: string | null;
	// Splits novos APENAS para o restante não efetivado — o já recebido permanece intacto.
	pagamentos: Omit<TCheckoutPaymentSplit, "id">[];
	// Já resolvido pela rota via resolveSaleFiscalEmissionOverride (null = herda a organização).
	emissaoFiscalAutomatica: boolean | null;
	fiscalDestinacao?: TFiscalSaleChoices["fiscalDestinacao"];
	fiscalCreditoIcms?: TFiscalSaleChoices["fiscalCreditoIcms"];
	emissaoFiscalDocumento?: TSaleFiscalDocument | null;
	canChooseFiscalDocument?: boolean;
	// Consentimento explícito para derrubar um cupom invalidado pelo carrinho editado.
	removerCupom?: boolean;
	// Aprovação de desconto já autorizada pela rota; consumida one-shot nesta transação.
	descontoAprovacaoId?: string | null;
	// Aprovação VENDA_FIADO para um fiado fora da regra; validada e consumida nesta transação.
	storeCreditApprovalId?: string | null;
	// Token de concorrência otimista: o total que o cliente viu ao carregar a edição.
	valorTotalEsperado: number;
	sessaoVendaId?: string | null;
};

function isRewardSaleItem(metadados: unknown): boolean {
	if (!metadados || typeof metadados !== "object" || Array.isArray(metadados)) return false;
	return (metadados as { origem?: unknown }).origem === POS_REWARD_SALE_ITEM_ORIGIN;
}

function modifierIdentityKey(modifiers: { opcaoId: string | null; quantidade: number }[]) {
	return modifiers
		.map((modifier) => `${modifier.opcaoId ?? ""}:${modifier.quantidade}`)
		.sort()
		.join("|");
}

function assertItemInternalConsistency(item: TEditSaleItemInput) {
	for (const modifier of item.modificadores) {
		if (saleValuesDiverge(modifier.valorTotal, modifier.valorUnitario * modifier.quantidade)) {
			throw new createHttpError.BadRequest(`Os valores dos modificadores do item "${item.nome}" não conferem. Atualize o carrinho.`);
		}
	}
	const valorModificadores = item.modificadores.reduce((sum, modifier) => sum + modifier.valorTotal, 0);
	if (
		saleValuesDiverge(item.valorModificadores, valorModificadores) ||
		saleValuesDiverge(item.valorUnitarioFinal, item.valorUnitarioBase + valorModificadores) ||
		saleValuesDiverge(item.valorTotalBruto, item.valorUnitarioFinal * item.quantidade)
	) {
		throw new createHttpError.BadRequest(`Os valores do item "${item.nome}" não conferem. Atualize o carrinho.`);
	}
	if (item.valorDesconto < -SALE_PRICING_CENT_TOLERANCE) {
		throw new createHttpError.BadRequest(`O desconto do item "${item.nome}" não pode ser negativo.`);
	}
	if (item.valorDesconto > item.valorTotalBruto + SALE_PRICING_CENT_TOLERANCE) {
		throw new createHttpError.BadRequest(`O desconto do item "${item.nome}" não pode superar o valor bruto do item.`);
	}
	if (saleValuesDiverge(item.valorTotalLiquido, item.valorTotalBruto - item.valorDesconto)) {
		throw new createHttpError.BadRequest(`O valor líquido do item "${item.nome}" não confere com o bruto menos o desconto. Atualize o carrinho.`);
	}
}

function buildItemMetadataSnapshot(item: TEditSaleItemInput) {
	return {
		nome: item.nome,
		codigo: item.codigo,
		imagemUrl: item.imagemUrl ?? null,
		produtoId: item.produtoId,
		produtoVarianteId: item.produtoVarianteId ?? null,
		valorUnitarioBase: item.valorUnitarioBase,
		valorModificadores: item.valorModificadores,
		modificadores: item.modificadores.map((modifier) => ({
			opcaoId: modifier.opcaoId,
			nome: modifier.nome,
			quantidade: modifier.quantidade,
			valorUnitario: modifier.valorUnitario,
			valorTotal: modifier.valorTotal,
		})),
	};
}

export async function processConfirmedSaleEditInTransaction({ tx, input }: { tx: DBTransaction; input: TProcessConfirmedSaleEditInput }) {
	if (input.pagamentos.some((payment) => payment.cobrancaRemota))
		throw new createHttpError.BadRequest("Confirme a edição e gere o link de cobrança na transação pendente da venda.");
	const organizationId = input.organization.id;

	// Lock da linha da venda: serializa contra transições de atendimento e edições concorrentes —
	// ambas escrevem em `sales` e enfileiram atrás deste lock até o commit.
	await tx
		.select({ id: sales.id })
		.from(sales)
		.where(and(eq(sales.id, input.saleId), eq(sales.organizacaoId, organizationId)))
		.for("update");

	const sale = await tx.query.sales.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.id, input.saleId), eq(fields.organizacaoId, organizationId)),
		with: {
			itens: { with: { adicionais: true } },
			documentosFiscais: { columns: { id: true, statusInterno: true } },
			lancamentosContabeis: {
				columns: { id: true, origemTipo: true, valor: true, titulo: true, idContaDebito: true, idContaCredito: true },
				with: { transacoesFinanceiras: true },
			},
		},
	});
	if (!sale) throw new createHttpError.NotFound("Venda não encontrada.");

	input = {
		...input,
		...resolveSaleFiscalChoices({
			requested: input,
			current: sale,
			canEmit: input.canChooseFiscalDocument ?? false,
			documents: sale.documentosFiscais,
		}),
	};
	const emissaoFiscalDocumento = resolveSaleFiscalDocumentPreference({
		requested: input.emissaoFiscalDocumento,
		current: sale.emissaoFiscalDocumento,
		canEmit: input.canChooseFiscalDocument ?? false,
		documents: sale.documentosFiscais,
	});
	const fiscalPreviewInput = {
		organization: input.organization,
		organizationId,
		clienteId: sale.clienteId,
		entregaModalidade: input.entregaModalidade ?? sale.entregaModalidade ?? "PRESENCIAL",
		entregaLocalizacaoId:
			(input.entregaModalidade ?? sale.entregaModalidade) === "ENTREGA" ? (input.entregaLocalizacaoId ?? sale.entregaLocalizacaoId) : null,
		canal: sale.canal,
		fiscalDestinacao: input.fiscalDestinacao,
		fiscalCreditoIcms: input.fiscalCreditoIcms,
		emissaoFiscalDocumento,
		emissaoFiscalAutomatica: input.emissaoFiscalAutomatica,
		metodos: input.pagamentos.filter((payment) => payment.valor > 0).map((payment) => payment.metodo),
	};
	const fiscalPreview = await assertPOSFiscalEmissionReady(fiscalPreviewInput, tx);

	// Re-checagem autoritativa da política DENTRO da transação: a editabilidade vista pelo cliente
	// pode ter mudado (nota emitida, entrega concluída, cancelamento) entre o GET e o PUT.
	if (input.sessaoVendaId) {
		const [lockedSession] = await tx
			.select({ status: salesSessions.status, politica: salesSessions.politica, vendedorPadraoId: salesSessions.vendedorPadraoId })
			.from(salesSessions)
			.where(and(eq(salesSessions.id, input.sessaoVendaId), eq(salesSessions.organizacaoId, organizationId)))
			.for("update");
		if (!lockedSession || lockedSession.status !== "ABERTA")
			throw new createHttpError.Conflict("A sessao de venda foi fechada. Selecione outro caixa e tente novamente.");
		validateSalesSessionSeller({ session: lockedSession, vendedorId: input.vendedorId });
	}

	const saleTransactions = sale.lancamentosContabeis.flatMap((entry) => entry.transacoesFinanceiras);
	const editability = resolveSaleEditability({
		statusVenda: sale.statusVenda,
		statusAtendimento: sale.statusAtendimento,
		processamentoOrigem: sale.processamentoOrigem,
		tabId: sale.tabId,
		valorTotal: sale.valorTotal,
		impostosAcrescidosTotal: sale.impostosAcrescidosTotal,
		documentosFiscais: sale.documentosFiscais,
		transacoes: saleTransactions,
	});
	if (editability.nivel !== "TOTAL") {
		throw new createHttpError.BadRequest(editability.motivos[0] ?? "Esta venda não pode mais ser editada.");
	}
	if (Math.abs(sale.valorTotal - input.valorTotalEsperado) > 0.001) {
		throw new createHttpError.Conflict("A venda foi alterada por outra operação. Recarregue os dados e tente novamente.");
	}
	// Cobrança em andamento na maquininha congela a venda: valor, método e parcelas da tentativa
	// são imutáveis e a transação pendente é a que ela vai efetivar. Cancele a cobrança primeiro
	// (ação de saída do PDV) para trocar o método ou editar o pedido.
	const activeCharge = await tx.query.paymentCharges.findFirst({
		where: (fields, { and, eq, inArray }) =>
			and(eq(fields.organizacaoId, organizationId), eq(fields.vendaId, input.saleId), inArray(fields.status, [...OPEN_PAYMENT_CHARGE_STATUSES])),
		columns: { id: true },
	});
	if (activeCharge)
		throw new createHttpError.Conflict("Esta venda possui uma cobrança remota em aberto. Cancele ou concilie a cobrança antes de editar a venda.");

	const activeAttempt = await findActivePaymentAttemptForSale({ organizationId, saleId: input.saleId, database: tx });
	if (activeAttempt) {
		throw new createHttpError.Conflict("Esta venda tem uma cobrança em andamento na maquininha. Cancele a cobrança antes de editar a venda.");
	}
	if (input.pagamentos.some((payment) => payment.dispositivoId)) {
		throw new createHttpError.BadRequest("A cobrança na maquininha só pode ser atribuída na confirmação da venda.");
	}

	const resolvedPayments = await resolvePaymentFinancialAccounts({
		organization: input.organization,
		payments: input.pagamentos,
		tx,
		previousTransactions: sale.lancamentosContabeis.flatMap((entry) => entry.transacoesFinanceiras),
	});

	const existingItemsById = new Map(sale.itens.map((item) => [item.id, item]));

	// Itens de recompensa resgatada são imutáveis e ficam FORA do recompute pelo payload: todos os
	// seus valores vêm das linhas persistidas. Assim o cliente não altera os totais nem omitindo a
	// linha (custo/desconto sumiriam) nem adulterando-a (o líquido enviado seria somado na base).
	const rewardItems = sale.itens.filter((item) => isRewardSaleItem(item.metadados));
	const rewardItemIds = new Set(rewardItems.map((item) => item.id));
	const rewardValorBase = rewardItems.reduce((sum, item) => sum + item.valorVendaTotalLiquido, 0);
	const rewardDescontoTotal = rewardItems.reduce((sum, item) => sum + item.valorTotalDesconto, 0);
	const rewardCustoTotal = rewardItems.reduce((sum, item) => sum + item.valorCustoTotal, 0);

	const activeItems = input.itens.filter((item) => !item.deletar && !(item.id && rewardItemIds.has(item.id)));
	if (activeItems.length === 0 && rewardItems.length === 0) {
		throw new createHttpError.BadRequest("A venda precisa de pelo menos um item. Para remover tudo, cancele a venda.");
	}

	const itemsForCatalogValidation: TEditSaleItemInput[] = [];
	for (const item of input.itens) {
		if (item.id && !existingItemsById.has(item.id)) {
			throw new createHttpError.BadRequest("Um dos itens enviados não pertence a esta venda. Recarregue os dados e tente novamente.");
		}
		// Item de recompensa é imutável na edição, como cupom e resgate de cashback: alterar
		// quantidade/valores ou removê-lo desfaria um débito de saldo já registrado no ledger.
		const existingReward = item.id ? existingItemsById.get(item.id) : null;
		if (existingReward && isRewardSaleItem(existingReward.metadados)) {
			if (item.deletar) {
				throw new createHttpError.BadRequest("A recompensa resgatada não pode ser removida pela edição. Para desfazer o resgate, cancele a venda.");
			}
			if (
				item.quantidade !== existingReward.quantidade ||
				saleValuesDiverge(item.valorTotalBruto, existingReward.valorVendaTotalBruto) ||
				saleValuesDiverge(item.valorDesconto, existingReward.valorTotalDesconto) ||
				saleValuesDiverge(item.valorTotalLiquido, existingReward.valorVendaTotalLiquido)
			) {
				throw new createHttpError.BadRequest("A recompensa resgatada não pode ser alterada pela edição.");
			}
			continue;
		}
		if (item.deletar) {
			if (!item.id) throw new createHttpError.BadRequest("Item novo não pode ser marcado para remoção.");
			continue;
		}

		assertItemInternalConsistency(item);

		const existing = item.id ? existingItemsById.get(item.id) : null;
		if (!existing) {
			// Item novo: valores validados contra o catálogo atual.
			itemsForCatalogValidation.push(item);
			continue;
		}

		if ((existing.quantidadeEntregue ?? 0) > 0) {
			const identityChanged =
				existing.produtoId !== item.produtoId ||
				(existing.produtoVarianteId ?? null) !== (item.produtoVarianteId ?? null) ||
				modifierIdentityKey(existing.adicionais) !== modifierIdentityKey(item.modificadores);
			if (identityChanged) {
				throw new createHttpError.BadRequest(
					`O item "${item.nome}" já foi entregue: ajuste apenas a quantidade e o desconto, ou remova-o e adicione o item correto.`,
				);
			}
		}

		// Item existente mantém o preço pelo qual foi vendido; se o operador reprecificou, o novo
		// preço precisa bater com o catálogo atual (mesma régua da criação).
		const snapshot =
			existing.metadados && typeof existing.metadados === "object" && !Array.isArray(existing.metadados)
				? (existing.metadados as { valorUnitarioBase?: number; valorModificadores?: number })
				: null;
		const previousUnitBase = snapshot?.valorUnitarioBase ?? existing.valorVendaUnitario;
		const previousModifiersValue = snapshot?.valorModificadores ?? 0;
		if (saleValuesDiverge(item.valorUnitarioBase, previousUnitBase) || saleValuesDiverge(item.valorModificadores, previousModifiersValue)) {
			itemsForCatalogValidation.push(item);
		}
	}
	if (itemsForCatalogValidation.length > 0) {
		// Só itens novos/reprecificados chegam aqui — itens intactos mantêm o preço pelo qual foram
		// vendidos, então o gate do canal não rejeita vendas antigas de produto que saiu do canal.
		await validateSaleItemsPricing({ tx, orgId: organizationId, itens: itemsForCatalogValidation, canal: toSalesChannelType(sale.canal) });
	}

	// ------------------------------------------------------------------
	// Cupom: reavaliação contra o carrinho editado (AUTOMATICA) ou teto pelo bruto novo (MANUAL).
	// ------------------------------------------------------------------
	const couponRedemption = await tx.query.couponRedemptions.findFirst({
		where: and(
			eq(couponRedemptions.organizacaoId, organizationId),
			eq(couponRedemptions.vendaId, input.saleId),
			eq(couponRedemptions.status, "UTILIZADO"),
		),
	});
	let cupomDesconto = 0;
	let cupomRemovido = false;
	// Frete grátis mantido: a venda segue sem taxa de entrega e não pode sair da modalidade ENTREGA
	// (a condição do cupom barra a troca logo abaixo). Só remover o cupom libera a cobrança.
	let freeShippingKept = false;
	let giftAllocation: { itemId: string; valorDesconto: number } | null = null;
	if (couponRedemption) {
		if (input.removerCupom) {
			await cancelCouponRedemption({ trx: tx, organizacaoId: organizationId, redemptionId: couponRedemption.id });
			cupomRemovido = true;
		} else {
			const coupon = await tx.query.coupons.findFirst({
				where: (fields, { and, eq }) => and(eq(fields.id, couponRedemption.cupomId), eq(fields.organizacaoId, organizationId)),
				with: { alvos: true },
			});
			const redeemedGift = (couponRedemption.beneficioSnapshot as TCouponBenefitSnapshot | null)?.brinde;
			if (redeemedGift && coupon?.beneficioTipo !== "BRINDE")
				throw new createHttpError.BadRequest("O benefício do cupom foi alterado. Remova o cupom para salvar.");
			// O resgate guarda o que o cupom ERA: uma taxa isenta não pode virar desconto de itens (nem
			// o contrário) porque o cadastro do cupom mudou de tipo depois da venda.
			if (coupon && isFreeShippingRedemption(couponRedemption) !== (coupon.beneficioTipo === "FRETE_GRATIS"))
				throw new createHttpError.BadRequest("O benefício do cupom foi alterado. Remova o cupom para salvar.");
			const checkoutConditions = readCouponCheckoutConditions(couponRedemption.beneficioSnapshot);
			const conditionIssue = getCouponCheckoutConditionIssue(checkoutConditions, {
				entregaModalidade: input.entregaModalidade ?? sale.entregaModalidade,
				// Eligibility was established at redemption, before any later purchases.
				comprasAnterioresConfirmadas: 0,
			});
			if (conditionIssue) throw new createHttpError.BadRequest(`${conditionIssue} Remova o cupom para salvar.`);

			if (coupon?.validacaoModo === "AUTOMATICA") {
				const productIds = [...new Set(activeItems.map((item) => item.produtoId))];
				const productsResult =
					productIds.length > 0
						? await tx.query.products.findMany({
								where: (fields, { inArray }) => inArray(fields.id, productIds),
								columns: { id: true, grupo: true },
							})
						: [];
				const productGroupById = new Map(productsResult.map((product) => [product.id, product.grupo]));
				const cartItems: TCouponCartItem[] = activeItems.map((item, index) => ({
					chave: item.id ? readCouponItemIdentity(sale.itens.find((existing) => existing.id === item.id) ?? { id: item.id }) : `novo-${index}`,
					valorUnitarioBase: item.valorUnitarioBase,
					valorDesconto: item.valorDesconto,
					produtoId: item.produtoId,
					produtoVarianteId: item.produtoVarianteId ?? null,
					grupo: productGroupById.get(item.produtoId) ?? null,
					quantidade: item.quantidade,
					valorVendaUnitario: item.valorUnitarioFinal,
				}));
				const giftSnapshot = (couponRedemption.beneficioSnapshot as TCouponBenefitSnapshot | null)?.brinde;
				const evaluation = evaluateCouponAgainstCart({
					brinde: giftSnapshot,
					coupon: { ...coupon, condicaoModalidadesEntrega: checkoutConditions.condicaoModalidadesEntrega ?? null, condicaoPrimeiraCompra: false },
					targets: coupon.alvos,
					cartItems,
					context: {
						entregaModalidade: input.entregaModalidade ?? sale.entregaModalidade,
						// O resgate desta própria venda já provou a condição; uma edição não deve
						// transformar a primeira compra em uma compra anterior a si mesma.
						comprasAnterioresConfirmadas: 0,
						// A taxa isenta no resgate é a referência: a venda editada já não a carrega.
						taxaEntrega: readCouponRedemptionWaivedDeliveryFee(couponRedemption) || null,
					},
				});
				if (!evaluation.elegivel) {
					throw new createHttpError.BadRequest(
						`O cupom aplicado não é mais elegível para o carrinho editado (${evaluation.motivo}). Remova o cupom para salvar.`,
					);
				}
				if (Math.abs(evaluation.valorDesconto - couponRedemption.valorDesconto) > (evaluation.brinde ? 0.000001 : SALE_PRICING_CENT_TOLERANCE)) {
					throw new createHttpError.BadRequest(
						"O desconto do cupom muda com o carrinho editado e não pode ser recalculado na edição. Remova o cupom para salvar.",
					);
				}
				if (evaluation.brinde) {
					if (
						giftSnapshot &&
						(evaluation.brinde.produtoId !== giftSnapshot.produtoId || evaluation.brinde.produtoVarianteId !== giftSnapshot.produtoVarianteId)
					)
						throw new createHttpError.BadRequest("O produto do brinde não pode ser trocado na edição. Remova o cupom para salvar.");
					const giftedItem = sale.itens.find((item) => readCouponItemIdentity(item) === evaluation.brinde?.itemChave);
					if (!giftedItem) throw new createHttpError.BadRequest("O item do brinde foi removido. Remova o cupom para salvar.");
					giftAllocation = { itemId: giftedItem.id, valorDesconto: evaluation.valorDesconto };
				}
				freeShippingKept = evaluation.aplicacao === "ENTREGA";
				cupomDesconto = freeShippingKept ? 0 : couponRedemption.valorDesconto;
			} else {
				// MANUAL (ou cupom removido do catálogo): mantém o valor resgatado, limitado ao bruto novo.
				const grossItemsTotal = activeItems.reduce((sum, item) => sum + item.valorTotalBruto, 0);
				if (couponRedemption.valorDesconto > grossItemsTotal + SALE_PRICING_CENT_TOLERANCE) {
					throw new createHttpError.BadRequest("O desconto do cupom aplicado supera o valor bruto do carrinho editado. Remova o cupom para salvar.");
				}
				freeShippingKept = isFreeShippingRedemption(couponRedemption);
				cupomDesconto = readCouponRedemptionItemDiscount(couponRedemption);
			}
		}
	}

	// Resgate de cashback é imutável na edição (v1): entra como componente fixo do desconto e o
	// novo total precisa continuar comportando-o. A válvula para desfazê-lo é o cancelamento.
	// SOMENTE resgates-desconto: o RESGATE de recompensa está em moeda cashback (pontos ou R$) e
	// não é um desconto em dinheiro — o desconto comercial do prêmio já vive no item (líquido 0).
	const activeRedemptions = await tx.query.cashbackProgramTransactions.findMany({
		where: (fields, { and, eq, isNull }) =>
			and(
				eq(fields.organizacaoId, organizationId),
				eq(fields.vendaId, input.saleId),
				eq(fields.tipo, "RESGATE"),
				eq(fields.status, "ATIVO"),
				isNull(fields.resgateRecompensaId),
			),
		columns: { valor: true },
	});
	const cashbackResgate = activeRedemptions.reduce((sum, transaction) => sum + Math.abs(transaction.valor), 0);

	// ------------------------------------------------------------------
	// Recompute do dinheiro da venda (mesmas fórmulas da criação).
	// ------------------------------------------------------------------
	const valorBaseItens =
		activeItems.reduce(
			(sum, item) =>
				sum +
				(giftAllocation && giftAllocation.itemId === item.id
					? normalizeCouponGiftItem(item, { itemChave: giftAllocation.itemId, quantidade: 1 }, item.id).valorTotalLiquido
					: item.valorTotalLiquido),
			0,
		) + rewardValorBase;
	const descontosGerais = input.descontosTotal ?? 0;
	const acrescimosGerais = input.acrescimosTotal ?? 0;
	const descontosVenda = descontosGerais + cupomDesconto + cashbackResgate;
	const valorAntesCupom = Math.max(0, valorBaseItens - descontosGerais);
	if (cupomDesconto > valorAntesCupom) {
		throw new createHttpError.BadRequest("O desconto do cupom não pode superar o valor da venda.");
	}
	const valorAntesCashback = Math.max(0, valorAntesCupom - cupomDesconto);
	if (cashbackResgate > valorAntesCashback + SALE_PRICING_CENT_TOLERANCE) {
		throw new createHttpError.BadRequest(
			"O novo total não comporta o resgate de cashback aplicado na venda. Para desfazer o resgate, cancele a venda.",
		);
	}
	const computedTotal = Math.max(0, valorBaseItens - descontosVenda) + acrescimosGerais;
	const valorTotal = giftAllocation ? roundCouponGiftCurrency(computedTotal) : computedTotal;
	const descontosTotalItens = activeItems.reduce((sum, item) => sum + item.valorDesconto, 0);
	const descontosTotalPersistido = (descontosVenda > 0 ? descontosVenda : descontosTotalItens) + rewardDescontoTotal;

	// Custos atuais do catálogo, como na criação.
	const activeProductIds = [...new Set(activeItems.map((item) => item.produtoId))];
	const activeVariantIds = activeItems.map((item) => item.produtoVarianteId).filter((id): id is string => !!id);
	const [produtosResult, variantesResult] = await Promise.all([
		activeProductIds.length > 0
			? tx.query.products.findMany({
					where: (fields, { inArray }) => inArray(fields.id, activeProductIds),
					columns: { id: true, precoCusto: true },
				})
			: [],
		activeVariantIds.length > 0
			? tx.query.productVariants.findMany({
					where: (fields, { inArray }) => inArray(fields.id, activeVariantIds),
					columns: { id: true, precoCusto: true },
				})
			: [],
	]);
	const productCostMap = new Map(produtosResult.map((product) => [product.id, product.precoCusto ?? 0]));
	const variantCostMap = new Map(variantesResult.map((variant) => [variant.id, variant.precoCusto ?? 0]));
	const resolveUnitCost = (item: TEditSaleItemInput) =>
		item.produtoVarianteId ? (variantCostMap.get(item.produtoVarianteId) ?? 0) : (productCostMap.get(item.produtoId) ?? 0);
	const custoTotal = activeItems.reduce((sum, item) => sum + resolveUnitCost(item) * item.quantidade, 0) + rewardCustoTotal;

	// One-shot: a aprovação de desconto (autorizada na rota) é consumida nesta transação.
	if (input.descontoAprovacaoId) {
		await consumeSaleDiscountApproval({ tx, aprovacaoId: input.descontoAprovacaoId, vendaId: input.saleId });
	}

	// ------------------------------------------------------------------
	// Diff de itens: remoções (com estorno de estoque), atualizações e inserções.
	// ------------------------------------------------------------------
	let itensRemovidos = 0;
	let itensAtualizados = 0;
	let itensInseridos = 0;

	for (const item of input.itens.filter((entry) => entry.deletar && entry.id)) {
		const existing = existingItemsById.get(item.id as string);
		if (!existing) continue;
		if ((existing.quantidadeEntregue ?? 0) > 0) {
			await reverseSaleItemStock({
				tx,
				organizationId,
				saleId: input.saleId,
				saleItemId: existing.id,
				authorId: input.saleAuthorId,
				reason: "Edição de venda: item removido",
			});
		}
		await tx.delete(saleItems).where(and(eq(saleItems.id, existing.id), eq(saleItems.organizacaoId, organizationId)));
		itensRemovidos += 1;
	}

	for (const item of activeItems) {
		const valorCustoUnitario = resolveUnitCost(item);

		if (item.id) {
			const existing = existingItemsById.get(item.id);
			if (!existing) continue;

			await tx
				.update(saleItems)
				.set({
					produtoId: item.produtoId,
					produtoVarianteId: item.produtoVarianteId ?? null,
					quantidade: item.quantidade,
					valorVendaUnitario: item.valorUnitarioFinal,
					valorCustoUnitario,
					valorVendaTotalBruto: item.valorTotalBruto,
					valorTotalDesconto: item.valorDesconto,
					valorVendaTotalLiquido: item.valorTotalLiquido,
					valorCustoTotal: valorCustoUnitario * item.quantidade,
					observacoes: item.observacoes ?? null,
					metadados: { ...buildItemMetadataSnapshot(item), itemChave: readCouponItemIdentity(existing) },
				})
				.where(and(eq(saleItems.id, existing.id), eq(saleItems.organizacaoId, organizationId)));

			await tx.delete(saleItemModifiers).where(eq(saleItemModifiers.itemVendaId, existing.id));
			if (item.modificadores.length > 0) {
				await tx.insert(saleItemModifiers).values(
					item.modificadores.map((modifier) => ({
						itemVendaId: existing.id,
						opcaoId: modifier.opcaoId,
						nome: modifier.nome,
						quantidade: modifier.quantidade,
						valorUnitario: modifier.valorUnitario,
						valorTotal: modifier.valorTotal,
					})),
				);
			}

			// Redução abaixo do já entregue: devolve a diferença ao estoque (e ajusta o dedup).
			const deliveredQuantity = existing.quantidadeEntregue ?? 0;
			if (deliveredQuantity > item.quantidade) {
				await reverseSaleItemStock({
					tx,
					organizationId,
					saleId: input.saleId,
					saleItemId: existing.id,
					authorId: input.saleAuthorId,
					reason: "Edição de venda: quantidade reduzida",
					quantity: deliveredQuantity - item.quantidade,
				});
			}

			itensAtualizados += 1;
			continue;
		}

		const insertedItem = await tx
			.insert(saleItems)
			.values({
				organizacaoId: organizationId,
				vendaId: input.saleId,
				clienteId: sale.clienteId ?? null,
				produtoId: item.produtoId,
				produtoVarianteId: item.produtoVarianteId ?? null,
				quantidade: item.quantidade,
				valorVendaUnitario: item.valorUnitarioFinal,
				valorCustoUnitario,
				valorVendaTotalBruto: item.valorTotalBruto,
				valorTotalDesconto: item.valorDesconto,
				valorVendaTotalLiquido: item.valorTotalLiquido,
				valorCustoTotal: valorCustoUnitario * item.quantidade,
				observacoes: item.observacoes ?? null,
				metadados: buildItemMetadataSnapshot(item),
			})
			.returning({ id: saleItems.id });

		const newItemId = insertedItem[0]?.id;
		if (!newItemId) throw new createHttpError.InternalServerError("Erro ao inserir item na venda.");

		if (item.modificadores.length > 0) {
			await tx.insert(saleItemModifiers).values(
				item.modificadores.map((modifier) => ({
					itemVendaId: newItemId,
					opcaoId: modifier.opcaoId,
					nome: modifier.nome,
					quantidade: modifier.quantidade,
					valorUnitario: modifier.valorUnitario,
					valorTotal: modifier.valorTotal,
				})),
			);
		}
		itensInseridos += 1;
	}

	if (giftAllocation) {
		const giftedItem = activeItems.find((item) => item.id === giftAllocation.itemId);
		const original = sale.itens.find((item) => item.id === giftAllocation.itemId);
		if (!giftedItem || !original) throw new createHttpError.BadRequest("Item do brinde não encontrado.");
		await tx
			.update(saleItems)
			.set({
				valorTotalDesconto: giftedItem.valorDesconto + giftAllocation.valorDesconto,
				valorVendaTotalBruto: roundCouponGiftCurrency(giftedItem.quantidade * giftedItem.valorUnitarioFinal),
				valorVendaTotalLiquido: roundCouponGiftCurrency(
					roundCouponGiftCurrency(giftedItem.quantidade * giftedItem.valorUnitarioFinal) - giftedItem.valorDesconto - giftAllocation.valorDesconto,
				),
				metadados: {
					...buildItemMetadataSnapshot(giftedItem),
					itemChave: readCouponItemIdentity(original),
					cupomBrindeDesconto: giftAllocation.valorDesconto,
				},
			})
			.where(and(eq(saleItems.id, giftAllocation.itemId), eq(saleItems.organizacaoId, organizationId)));
	}

	// Venda já entregue: aumentos e itens novos baixam AGORA, pelo mesmo ponto único de baixa
	// (o delta por item deduz exatamente o crescimento; estoque insuficiente aborta a transação).
	if (DELIVERED_ATTENDANCE_STATUSES.has(sale.statusAtendimento) && input.organization.configuracao.preferencias.rastreamentoEstoque) {
		const freshItems = await tx.query.saleItems.findMany({
			where: (fields, { and, eq }) => and(eq(fields.vendaId, input.saleId), eq(fields.organizacaoId, organizationId)),
			with: { adicionais: { columns: { id: true, opcaoId: true, quantidade: true } } },
		});
		await processStockDeduction(tx, {
			organizationId,
			saleId: input.saleId,
			saleItems: freshItems,
			saleAuthorId: input.saleAuthorId,
			reason: "Edição de venda",
		});
	}

	// ------------------------------------------------------------------
	// Venda: dinheiro + cabeçalho + log de edição em rascunhoMetadados.edicoes[].
	// ------------------------------------------------------------------
	const previousDraftMetadata =
		sale.rascunhoMetadados && typeof sale.rascunhoMetadados === "object" && !Array.isArray(sale.rascunhoMetadados)
			? (sale.rascunhoMetadados as Record<string, unknown>)
			: {};
	const previousEditions = Array.isArray(previousDraftMetadata.edicoes) ? previousDraftMetadata.edicoes : [];
	const previousShopMetadata =
		previousDraftMetadata.shop && typeof previousDraftMetadata.shop === "object" && !Array.isArray(previousDraftMetadata.shop)
			? (previousDraftMetadata.shop as Record<string, unknown>)
			: null;
	const previousShopDelivery =
		previousShopMetadata?.entrega && typeof previousShopMetadata.entrega === "object" && !Array.isArray(previousShopMetadata.entrega)
			? (previousShopMetadata.entrega as Record<string, unknown>)
			: null;
	const resolvedDeliveryMode = input.entregaModalidade ?? sale.entregaModalidade;
	const previousDeliveryFee =
		typeof previousDraftMetadata.taxaEntrega === "number" ? previousDraftMetadata.taxaEntrega : readShopDeliveryFee(sale.rascunhoMetadados);
	if (freeShippingKept && (input.taxaEntrega ?? 0) > 0) {
		throw new createHttpError.BadRequest(
			"Esta venda usou um cupom de frete grátis: a taxa de entrega não pode ser cobrada. Remova o cupom para salvar.",
		);
	}
	const deliveryFee =
		resolvedDeliveryMode === "ENTREGA" && !freeShippingKept ? Math.min(input.taxaEntrega ?? previousDeliveryFee, input.acrescimosTotal ?? 0) : 0;
	const editionLogEntry = {
		data: new Date().toISOString(),
		autorId: input.saleAuthorId,
		valorAnterior: sale.valorTotal,
		valorNovo: valorTotal,
		itensInseridos,
		itensAtualizados,
		itensRemovidos,
		cupomRemovido,
		// Preenchido depois do resync do cashback, que roda com os pagamentos já regravados.
		cashbackAcumuloDesatualizado: false,
	};
	const nextDraftMetadata = {
		...previousDraftMetadata,
		descontoGeral: descontosGerais,
		taxaEntrega: deliveryFee,
		...(previousShopMetadata
			? {
					shop: {
						...previousShopMetadata,
						entrega: {
							...previousShopDelivery,
							modalidade: resolvedDeliveryMode,
							taxa: deliveryFee,
						},
					},
				}
			: {}),
		cupom: cupomRemovido ? null : (previousDraftMetadata.cupom ?? null),
		edicoes: [...previousEditions, editionLogEntry],
	};

	await tx
		.update(sales)
		.set({
			valorTotal,
			// Mesma fórmula da criação: descontos da venda (ou dos itens) + desconto comercial das
			// recompensas resgatadas, que a confirmação já havia somado.
			descontosTotal: descontosTotalPersistido > 0 ? descontosTotalPersistido : null,
			acrescimosTotal: input.acrescimosTotal ?? null,
			custoTotal,
			vendedorId: input.vendedorId ?? sale.vendedorId,
			vendedorNome: input.vendedorNome ?? sale.vendedorNome,
			entregaModalidade: input.entregaModalidade ?? sale.entregaModalidade,
			entregaLocalizacaoId: input.entregaModalidade === "ENTREGA" ? (input.entregaLocalizacaoId ?? sale.entregaLocalizacaoId) : null,
			comandaNumero: input.entregaModalidade === "COMANDA" ? (input.comandaNumero ?? sale.comandaNumero) : null,
			observacoes: input.observacoes ?? sale.observacoes,
			emissaoFiscalAutomatica: input.emissaoFiscalAutomatica,
			fiscalDestinacao: input.fiscalDestinacao,
			fiscalCreditoIcms: input.fiscalCreditoIcms,
			emissaoFiscalDocumento,
			rascunhoMetadados: nextDraftMetadata,
		})
		.where(and(eq(sales.id, input.saleId), eq(sales.organizacaoId, organizationId)));

	// ICMS-ST cobrado junto: recalculado sobre os itens e totais já regravados (o motor deriva
	// desconto e outras despesas da nota a partir do cabeçalho). Só para quem vai emitir NF-e com ST;
	// os demais seguem sem nenhuma consulta extra e com zero.
	const addedTaxes =
		fiscalPreview?.tipo === "NFE" && fiscalPreview.impostosAcrescidos.aplicavel
			? resolvePOSSaleAddedTaxes(await getFiscalDocumentPreview({ ...fiscalPreviewInput, saleId: input.saleId }, tx))
			: NO_SALE_ADDED_TAXES;
	if (addedTaxes.total > 0 || (sale.impostosAcrescidosTotal ?? 0) > 0)
		await tx
			.update(sales)
			.set({ impostosAcrescidos: addedTaxes.total > 0 ? addedTaxes.valores : null, impostosAcrescidosTotal: addedTaxes.total })
			.where(and(eq(sales.id, input.saleId), eq(sales.organizacaoId, organizationId)));
	const amountDue = resolveSaleAmountDue({ valorTotal, impostosAcrescidosTotal: addedTaxes.total });
	// Piso da edição: o já recebido inclui o ICMS-ST pago, então compara com o novo valor a receber
	// (recalculado acima), nunca com o total comercial. Depois das escritas, mas na mesma transação.
	if (amountDue < editability.valorMinimoEdicao - ACCOUNTING_ENTRY_BALANCE_TOLERANCE) {
		throw new createHttpError.BadRequest(
			`O novo total (R$ ${amountDue.toFixed(2)}) é menor que o valor já recebido (R$ ${editability.valorMinimoEdicao.toFixed(2)}). Para estornar recebimentos, cancele a venda.`,
		);
	}

	// ------------------------------------------------------------------
	// Contábil em place + regeneração das transações pendentes + validação de balanço.
	// ------------------------------------------------------------------
	const vendaEntry = sale.lancamentosContabeis.find((entry) => entry.origemTipo === "VENDA");
	if (!vendaEntry) {
		throw new createHttpError.BadRequest("A venda não possui lançamento contábil de origem para sincronizar. Edição não suportada.");
	}

	await tx
		.update(accountingEntries)
		.set({ valor: amountDue })
		.where(and(eq(accountingEntries.id, vendaEntry.id), eq(accountingEntries.organizacaoId, organizationId)));
	// As linhas acompanham o novo valor (e o crédito do ICMS-ST, quando houver).
	const entryLines = buildSaleAccountingEntryLines({
		debitAccountId: vendaEntry.idContaDebito,
		creditAccountId: vendaEntry.idContaCredito,
		saleValue: valorTotal,
		addedTaxes: addedTaxes.total > 0 ? { value: addedTaxes.total, accountId: await resolveSaleAddedTaxesAccountId({ trx: tx, orgId: organizationId }) } : null,
	});
	await syncAccountingEntryLines({ trx: tx, organizationId, accountingEntryId: vendaEntry.id, entryValue: entryLines.entryValue, lines: entryLines.lines });

	// Apaga só a agenda PENDENTE (não efetivada, não cancelada/estornada, não-CASHBACK) e regenera
	// a partir dos novos splits. Efetivadas nunca são tocadas; a trilha da edição vive no log acima.
	await tx
		.delete(financialTransactions)
		.where(
			and(
				eq(financialTransactions.organizacaoId, organizationId),
				eq(financialTransactions.lancamentoContabilId, vendaEntry.id),
				isNull(financialTransactions.dataEfetivacao),
				ne(financialTransactions.metodo, "CASHBACK"),
				or(isNull(financialTransactions.provedorStatus), notInArray(financialTransactions.provedorStatus, REVERSED_TRANSACTION_STATUSES)),
			),
		);

	// Liberação de fiado: depois de apagar a agenda pendente, o saldo em aberto já não conta o
	// fiado antigo desta venda — o limite avalia só o fiado novo contra o resto do cliente.
	await enforceStoreCreditRelease({
		tx,
		organization: input.organization,
		clienteId: sale.clienteId,
		payments: input.pagamentos,
		approvalId: input.storeCreditApprovalId,
		vendaId: input.saleId,
	});

	const paymentProvider = new LocalPaymentProvider();
	const paymentResults =
		input.pagamentos.length > 0
			? await paymentProvider.processPayments(
					{
						vendaId: input.saleId,
						lancamentoContabilId: vendaEntry.id,
						organizacaoId: organizationId,
						pagamentos: resolvedPayments,
						autorId: input.saleAuthorId,
						sessaoVendaId: input.sessaoVendaId ?? null,
						saleLabel: vendaEntry.titulo,
					},
					tx,
				)
			: [];

	// Efetivadas mantidas entram pelo valor bruto recebido; o troco já entregue (SAÍDA de troco do
	// lançamento) abate esse bruto. Os splits novos só precisam cobrir o que falta desse líquido, e
	// o excesso sobre isso vira um novo troco — mesma regra da confirmação.
	const keptTransactions = vendaEntry.transacoesFinanceiras.filter(
		(transaction) =>
			transaction.tipo === "ENTRADA" &&
			!REVERSED_TRANSACTION_STATUSES.includes(transaction.provedorStatus ?? "") &&
			(transaction.dataEfetivacao != null || transaction.metodo === "CASHBACK"),
	);
	const existingChangeTotal = getSaleChangeTotal(vendaEntry.transacoesFinanceiras);
	const keptNetTotal = keptTransactions.reduce((sum, transaction) => sum + transaction.valor, 0) - existingChangeTotal;
	const change =
		input.pagamentos.length > 0
			? await registerSaleChangeTransaction({
					tx,
					organization: input.organization,
					lancamentoContabilId: vendaEntry.id,
					salePayments: resolvedPayments,
					saleTotal: Math.max(0, amountDue - keptNetTotal),
					sessaoVendaId: input.sessaoVendaId ?? null,
					autorId: input.saleAuthorId,
				})
			: null;

	// Pedra angular da atomicidade: efetivadas mantidas − troco + splits novos − troco novo precisam
	// fechar com o novo valor do lançamento. Divergência = rollback de tudo (itens, estoque, contábil, pagamentos).
	const balanceError = getAccountingEntryBalanceError({
		entryValue: amountDue,
		transactions: [
			...keptTransactions.map((transaction) => ({ valor: transaction.valor })),
			...(existingChangeTotal > 0 ? [{ valor: -existingChangeTotal }] : []),
			...input.pagamentos.map((payment) => ({ valor: payment.valor })),
			...(change ? [{ valor: -change.valor }] : []),
		],
	});
	if (balanceError) {
		throw new createHttpError.BadRequest(`${balanceError} Ajuste os pagamentos para cobrir o novo total da venda.`);
	}

	// Acúmulo de cashback: ajusta em place quando intocado; caso contrário registra desatualização.
	// Depois dos pagamentos: com regras por forma de pagamento, a base sai dos pagamentos novos.
	const cashbackAccumulationResync =
		sale.clienteId != null
			? await resyncSaleCashbackAccumulation({
					tx,
					organizationId,
					saleId: input.saleId,
					newSaleValue: valorTotal,
					reason: "Edição de venda",
				})
			: { ajustados: 0, desatualizados: 0 };
	if (cashbackAccumulationResync.desatualizados > 0) {
		await tx
			.update(sales)
			.set({
				rascunhoMetadados: {
					...nextDraftMetadata,
					edicoes: [...previousEditions, { ...editionLogEntry, cashbackAcumuloDesatualizado: true }],
				},
			})
			.where(and(eq(sales.id, input.saleId), eq(sales.organizacaoId, organizationId)));
	}

	return {
		saleId: input.saleId,
		valorTotal,
		lancamentoContabilId: vendaEntry.id,
		pagamentos: paymentResults,
		resumo: { itensInseridos, itensAtualizados, itensRemovidos, cupomRemovido },
		cashbackAcumulo: cashbackAccumulationResync,
	};
}

type TProcessConfirmedSaleEditPostCommitInput = Pick<TProcessConfirmedSaleEditInput, "organization" | "saleId" | "saleAuthorId">;

/**
 * Pós-commit: mesma fonte única de emissão automática usada por confirmação e entrega. Uma edição
 * que completa o pagamento de uma venda entregue emite; a existência de documento vivo é
 * auto-guardada lá dentro (idempotente por referência fiscal).
 */
export async function processConfirmedSaleEditPostCommit(input: TProcessConfirmedSaleEditPostCommitInput) {
	return processSaleAutomaticFiscalEmissionIfEligible({
		organization: input.organization,
		saleId: input.saleId,
		authorId: input.saleAuthorId,
	});
}
