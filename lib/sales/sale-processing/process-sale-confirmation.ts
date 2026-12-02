import { normalizeCouponGiftItem, roundCouponGiftCurrency } from "@/lib/coupons/gift-pricing";
import { enforceStoreCreditRelease } from "@/lib/finances/store-credit/authorization";
import { accumulateCashbackForClient } from "@/lib/cashback/accumulation";
import { hasCashbackPaymentAccrualRules, resolveSaleAccrual } from "@/lib/cashback/payment-accrual";
import { loadSaleAccrualPayments } from "@/lib/cashback/sale-accrual-payments";
import { assertPOSFiscalEmissionReady, resolvePOSSaleAddedTaxes } from "@/lib/fiscal/document-preview";
import { resolveSaleAddedTaxesAccountId } from "@/lib/finances/resolve-accounting-default-accounts";
import { buildSaleAccountingEntryLines, syncAccountingEntryLines } from "@/lib/finances/accounting-entry-lines";
import { resolveSaleAmountDue } from "@/lib/sales/amount-due";
import { captureSaleCampaignEvent } from "@/lib/campaigns/events/handlers/sale-capture";
import { processConversionAttribution } from "@/lib/conversions/attribution";
import { publishPendingCampaignEventsSafely } from "@/lib/campaigns/events/queue";
import { waitUntil } from "@vercel/functions";
import { applyCashbackRedemptionFIFO } from "@/lib/cashback/redemption";
import { getCashbackRedemptionBlockReason } from "@/lib/cashback/redemption-policy";
import { getCashbackRedemptionRuleViolation } from "@/lib/cashback/client-position";
import { type TCouponCartItem, type TCouponRedemptionSurface, evaluateCouponAgainstCart } from "@/lib/coupons/engine";
import type { TCouponGiftSelection, TCouponBenefitSnapshot } from "@/schemas/coupons";
import { readCouponItemIdentity, readCouponItemBasePrice } from "@/lib/coupons/gifts";
import type { TBenefitRedemptionSurface } from "@/schemas/enums";
import { processCouponRedemption } from "@/lib/coupons/redemption";
import { readShopDeliveryFee } from "@/lib/shop/config";
import { processSaleCupomAutoPrintIfEligible, processSalePreparationTicketAutoPrintIfEligible } from "@/lib/desktop-agent/auto-print";
import { createAssignedPaymentAttempt, normalizePaymentsForTerminal, resolvePaymentTerminalAssignments } from "@/lib/payment-attempts";
import { createPaymentCharge } from "@/lib/payment-charges/create";
import { synchronizeSaleBoletoOutbox } from "@/lib/payment-charges/bradesco-outbox";
import { type TResolvedPaymentSplit, LocalPaymentProvider } from "@/lib/payments";
import { buildSaleEntryTitle } from "@/lib/sales/entry-titles";
import { SALE_CHANGE_TOLERANCE } from "@/lib/sales/sale-change";
import { validateSalesSessionSeller } from "@/lib/sales-sessions";
import { db, type DBTransaction } from "@/services/drizzle";
import {
	accountingEntries,
	cashbackProgramBalances,
	cashbackProgramTransactions,
	cashbackPrograms,
	couponRedemptions,
	coupons,
	saleItems,
	sales,
	salesSessions,
} from "@/services/drizzle/schema";
import type { TOrganizationEntity } from "@/services/drizzle/schema";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { countPreviousConfirmedPurchases, lockClientPurchaseHistory } from "@/lib/coupons/purchase-history";
import createHttpError from "http-errors";
import { resolveInitialAttendanceStatus } from "./attendance";
import { createAccountingEntry } from "./create-accounting-entry";
import { processSaleAutomaticFiscalEmissionIfEligible } from "./process-sale-automatic-fiscal-emission";
import { processStockDeduction } from "./process-stock-deduction";
import { registerSaleChangeTransaction } from "./register-sale-change";
import { attendanceStatusValues } from "@/lib/sales/sale-processing/attendance";

export type TProcessSaleConfirmationInput = {
	validatePOSFiscalEmission?: boolean;
	shopPaymentCharge?: {
		pagador: import("@/schemas/payment-charges").TPaymentChargePayer;
		dataExpiracao: Date;
	};
	organization: TOrganizationEntity;

	saleId: string;
	salePayments: TResolvedPaymentSplit[];
	saleAuthorId: string | null;
	saleClientId?: string | null;

	saleCashbackProgramId?: string | null;
	saleCashbackRedemptionValue?: number;
	// Superfície onde o cliente PEDIU o desconto em cashback ou a recompensa (não o canal da
	// venda): um orçamento da loja confirmado no PDV continua LOJA_DIGITAL. Gate do programa
	// (`resgatePermitirVia*`) via lib/cashback/redemption-policy. Default POS = operador no balcão.
	saleCashbackRedemptionSurface?: TBenefitRedemptionSurface;

	// Resgate de recompensas (prêmios) do programa de cashback: uma linha por recompensa
	// distinta, com quantidade; cada linha vira um RESGATE próprio no ledger (o FK
	// resgateRecompensaId é escalar). Mutuamente exclusivo com saleCashbackRedemptionValue e com
	// cupom. valorResgate é POR UNIDADE, em moeda cashback (R$ ou pontos); o desconto comercial
	// dos prêmios já deve estar refletido nos itens da venda (itens com 100% de desconto).
	saleRewardRedemptions?: Array<{
		recompensaId: string;
		programaId: string;
		valorResgate: number;
		quantidade: number;
	}> | null;

	// Cupom aplicado à venda (fase 1: no máximo 1 cupom por venda).
	// O desconto já deve estar refletido nos totais da venda (como o cashbackResgate);
	// aqui acontece o registro no ledger, com revalidação de disponibilidade e, para
	// cupons AUTOMATICA, reavaliação do carrinho pelo motor.
	saleCouponId?: string | null;
	saleCouponGift?: TCouponGiftSelection | null;
	saleCouponDeclaredDiscountValue?: number | null;
	// Cupom de frete grátis: taxa de entrega que a venda deixou de cobrar. A venda já chega aqui SEM
	// a taxa nos totais; este valor é o custo do cupom, gravado no resgate. Ignorado nos demais tipos.
	saleCouponWaivedDeliveryFee?: number | null;
	saleCouponRedemptionSurface?: TCouponRedemptionSurface;

	accountingEntryDebitAccountId: string;
	accountingEntryCreditAccountId: string;
	initialAttendanceStatus?: ReturnType<typeof resolveInitialAttendanceStatus>;
	accumulateCashback?: boolean;
	// Sessão de venda que recortou esta venda (nullable). Carimba a venda e seus movimentos financeiros.
	sessaoVendaId?: string | null;
	// Fluxo A (venda nascida no terminal): a tentativa registra a chave/fingerprint do comando e
	// nasce com origem DISPOSITIVO. Ausente no PDV web (Fluxo B).
	terminalAttempt?: { chaveIdempotencia: string; fingerprintEntrada: string; origem: "DISPOSITIVO" } | null;
	// Conta de atendimento com recebimentos parciais: o lançamento VENDA já nasceu no primeiro
	// parcial (lib/tabs/receive-tab-payment.ts). A confirmação o reaproveita — valor passa ao total
	// da venda, competência à confirmação — em vez de criar um segundo lançamento, preservando o
	// invariante "um lançamento VENDA por venda" que cancelamento, fiscal e reatribuição assumem.
	existingAccountingEntryId?: string | null;
	// Soma dos parciais já recebidos: os pagamentos do fechamento cobrem só o restante, e o troco
	// precisa ser calculado contra `valorTotal − prepaidAmount`, não contra o total.
	prepaidAmount?: number | null;
	// Aprovação VENDA_FIADO para um fiado fora da regra de liberação do cliente; validada e consumida
	// (one-shot) dentro da transação por `enforceStoreCreditRelease`.
	storeCreditApprovalId?: string | null;
	// Pós-commit: decisão do operador sobre o cupom desta venda (switch do fechamento de conta).
	// null/ausente = segue a regra de impressão automática da organização.
	receiptPrintOverride?: boolean | null;
};

type TProcessSaleConfirmationPostCommitInput = Pick<
	TProcessSaleConfirmationInput,
	"organization" | "saleId" | "saleAuthorId" | "receiptPrintOverride"
>;

/**
 * Atualiza em place o lançamento VENDA que já existe (nascido num recebimento parcial de conta):
 * valor = total da venda, título e competência da confirmação, contas do fechamento. As linhas são
 * ressincronizadas pelo mesmo helper da criação — mesmo padrão da edição de venda confirmada.
 */
async function reuseAccountingEntry(
	tx: DBTransaction,
	params: {
		organizacaoId: string;
		entryId: string;
		vendaId: string;
		valor: number;
		titulo: string;
		idContaDebito: string;
		idContaCredito: string;
		dataCompetencia: Date;
		impostosAcrescidos?: { value: number; accountId: string } | null;
	},
) {
	const { entryValue, lines } = buildSaleAccountingEntryLines({
		debitAccountId: params.idContaDebito,
		creditAccountId: params.idContaCredito,
		saleValue: params.valor,
		addedTaxes: params.impostosAcrescidos,
	});
	const [entry] = await tx
		.update(accountingEntries)
		.set({
			valor: entryValue,
			titulo: params.titulo,
			dataCompetencia: params.dataCompetencia,
			idContaDebito: params.idContaDebito,
			idContaCredito: params.idContaCredito,
		})
		.where(
			and(
				eq(accountingEntries.id, params.entryId),
				eq(accountingEntries.organizacaoId, params.organizacaoId),
				eq(accountingEntries.vendaId, params.vendaId),
				eq(accountingEntries.origemTipo, "VENDA"),
			),
		)
		.returning({ id: accountingEntries.id });
	if (!entry) throw new createHttpError.Conflict("O lançamento contábil da conta não foi encontrado. Atualize e tente novamente.");

	await syncAccountingEntryLines({ trx: tx, organizationId: params.organizacaoId, accountingEntryId: entry.id, entryValue, lines });

	return entry;
}

/**
 * Confirms a sale using the caller-owned transaction.
 * All database effects must use `tx`; external effects run after commit.
 */
export async function processSaleConfirmationInTransaction({ tx, input }: { tx: DBTransaction; input: TProcessSaleConfirmationInput }) {
	// Serializa confirmação contra alterações da preferência no rascunho.
	await tx
		.select({ id: sales.id })
		.from(sales)
		.where(and(eq(sales.id, input.saleId), eq(sales.organizacaoId, input.organization.id)))
		.for("update");
	const sale = await tx.query.sales.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.id, input.saleId), eq(fields.organizacaoId, input.organization.id)),
		with: {
			itens: {
				with: {
					adicionais: true,
				},
			},
			cliente: { columns: { nome: true } },
		},
	});

	if (!sale) {
		throw new createHttpError.NotFound("Venda nao encontrada.");
	}
	// PDV: a venda que vai emitir NF-e com ST cobra o ICMS-ST junto, por fora de `valorTotal`. O valor
	// sai do motor fiscal sobre os itens já gravados — nunca do cliente. Fora do PDV (conta, loja) a
	// venda não acrescenta imposto; uma NF-e com ST emitida depois é barrada pela divergência.
	let addedTaxes: ReturnType<typeof resolvePOSSaleAddedTaxes> | null = null;
	if (input.validatePOSFiscalEmission) {
		const fiscalPreview = await assertPOSFiscalEmissionReady(
			{
				saleId: input.saleId,
				organization: input.organization,
				organizationId: input.organization.id,
				clienteId: input.saleClientId ?? sale.clienteId,
				entregaLocalizacaoId: sale.entregaLocalizacaoId,
				entregaModalidade: sale.entregaModalidade ?? "PRESENCIAL",
				canal: sale.canal,
				emissaoFiscalDocumento: sale.emissaoFiscalDocumento,
				emissaoFiscalAutomatica: sale.emissaoFiscalAutomatica,
				metodos: input.salePayments.filter((payment) => payment.valor > 0).map((payment) => payment.metodo),
			},
			tx,
		);
		addedTaxes = resolvePOSSaleAddedTaxes(fiscalPreview);
		// O ST é calculado sobre os itens gravados, e o brinde do cupom só é alocado no item lá embaixo
		// (antes disso o desconto está no cabeçalho, rateado por todos os itens). Com produtos de
		// tratamentos diferentes o ST mudaria depois da alocação; a combinação é recusada em vez de
		// cobrar um valor que a nota não vai fechar.
		if (addedTaxes.total > 0 && input.saleCouponGift)
			throw new createHttpError.BadRequest("Cupom de brinde não pode ser usado em venda com ICMS-ST. Remova o cupom para finalizar.");
	}
	const impostosAcrescidosTotal = addedTaxes ? addedTaxes.total : (sale.impostosAcrescidosTotal ?? 0);
	const amountDue = resolveSaleAmountDue({ valorTotal: sale.valorTotal, impostosAcrescidosTotal });
	const addedTaxesAccountId =
		impostosAcrescidosTotal > 0 ? await resolveSaleAddedTaxesAccountId({ trx: tx, orgId: input.organization.id }) : null;
	const accountingAddedTaxes = addedTaxesAccountId ? { value: impostosAcrescidosTotal, accountId: addedTaxesAccountId } : null;

	if (sale.statusVenda !== "ORCAMENTO") {
		throw new createHttpError.BadRequest(`Venda nao pode ser confirmada no status atual: ${sale.statusVenda}`);
	}

	if (sale.clienteId) await lockClientPurchaseHistory(tx, input.organization.id, sale.clienteId);

	if (input.sessaoVendaId) {
		const [lockedSession] = await tx
			.select({ id: salesSessions.id, status: salesSessions.status, politica: salesSessions.politica, vendedorPadraoId: salesSessions.vendedorPadraoId })
			.from(salesSessions)
			.where(and(eq(salesSessions.id, input.sessaoVendaId), eq(salesSessions.organizacaoId, input.organization.id)))
			.for("update");
		if (!lockedSession || lockedSession.status !== "ABERTA")
			throw new createHttpError.Conflict("A sessao de venda foi fechada. Selecione outro caixa e tente novamente.");
		validateSalesSessionSeller({ session: lockedSession, vendedorId: sale.vendedorId });
	}

	// Status operacional inicial conforme a modalidade de entrega.
	const initialAttendanceStatus = input.initialAttendanceStatus ?? resolveInitialAttendanceStatus(sale.entregaModalidade);

	// Compare-and-set: o update condicionado ao status e a guarda autoritativa contra confirmacao
	// concorrente (a checagem acima e apenas mensagem amigavel). Zero linhas = outra transacao
	// confirmou/cancelou primeiro; abortar antes de criar contabilidade e pagamentos.
	const confirmedAt = new Date();
	const confirmedRows = await tx
		.update(sales)
		.set({
			statusVenda: "CONFIRMADA",
			...attendanceStatusValues(initialAttendanceStatus, { at: confirmedAt }),
			natureza: "SN01",
			dataVenda: confirmedAt,
			sessaoVendaId: input.sessaoVendaId ?? null,
			...(addedTaxes ? { impostosAcrescidos: addedTaxes.total > 0 ? addedTaxes.valores : null, impostosAcrescidosTotal: addedTaxes.total } : {}),
		})
		.where(and(eq(sales.id, input.saleId), eq(sales.statusVenda, "ORCAMENTO")))
		.returning({ id: sales.id });

	if (confirmedRows.length === 0) {
		throw new createHttpError.Conflict("A venda ja foi confirmada ou alterada por outra operacao. Atualize e tente novamente.");
	}

	const saleLabel = buildSaleEntryTitle({ clientName: sale.cliente?.nome, totalValue: amountDue, occurredAt: confirmedAt });
	const entry = input.existingAccountingEntryId
		? await reuseAccountingEntry(tx, {
				organizacaoId: input.organization.id,
				entryId: input.existingAccountingEntryId,
				vendaId: input.saleId,
				valor: sale.valorTotal,
				titulo: saleLabel,
				idContaDebito: input.accountingEntryDebitAccountId,
				idContaCredito: input.accountingEntryCreditAccountId,
				dataCompetencia: confirmedAt,
				impostosAcrescidos: accountingAddedTaxes,
			})
		: await createAccountingEntry(tx, {
				organizacaoId: input.organization.id,
				vendaId: input.saleId,
				valor: sale.valorTotal,
				titulo: saleLabel,
				idContaDebito: input.accountingEntryDebitAccountId,
				idContaCredito: input.accountingEntryCreditAccountId,
				autorId: input.saleAuthorId,
				impostosAcrescidos: accountingAddedTaxes,
			});

	// A confirmacao NAO baixa estoque obrigatoriamente. A baixa fisica acontece na entrega.
	// Quando a venda ja nasce ENTREGUE (ex.: balcao/PRESENCIAL), a entrega e imediata: baixa aqui.
	if (initialAttendanceStatus === "ENTREGUE" && input.organization.configuracao.preferencias.rastreamentoEstoque) {
		await processStockDeduction(tx, {
			organizationId: input.organization.id,
			saleId: input.saleId,
			saleItems: sale.itens,
			saleAuthorId: input.saleAuthorId,
		});
	}

	// Cobrança na maquininha (Fluxo B do RecompraCRM POS): valida a regra "um único cartão
	// cobrindo o total" antes de qualquer efeito e normaliza o split como pendente.
	// Com recebimentos parciais (conta de atendimento), os pagamentos desta confirmação cobrem só o
	// restante: a perna de cartão na maquininha e o troco são conferidos contra ele.
	// O que o cliente paga é o valor a receber (total + ICMS-ST cobrado junto), não só o total comercial.
	const remainingSaleTotal = Math.max(0, amountDue - (input.prepaidAmount ?? 0));
	// Same one-cent tolerance the tab close accepts (TAB_PAYMENT_TOLERANCE): a split rounded to cents
	// can fall one cent short of the total, and the client already let it through.
	const paymentsTotalCents = input.salePayments.reduce((sum, payment) => sum + Math.round(payment.valor * 100), 0);
	if (paymentsTotalCents + Math.round(SALE_CHANGE_TOLERANCE * 100) < Math.round(remainingSaleTotal * 100)) {
		throw new createHttpError.BadRequest("A soma dos pagamentos não cobre o total devido da venda.");
	}
	if (input.salePayments.some((payment) => payment.metodo === "FIADO_NOTA") && !sale.clienteId) {
		throw new createHttpError.BadRequest("Identifique o cliente para registrar uma venda no fiado.");
	}
	// Liberação de fiado: com a exigência ligada, só cliente liberado e dentro do limite — ou com
	// uma aprovação VENDA_FIADO, consumida aqui. Antes de qualquer pagamento gravado.
	await enforceStoreCreditRelease({
		tx,
		organization: input.organization,
		clienteId: input.saleClientId ?? sale.clienteId,
		payments: input.salePayments,
		approvalId: input.storeCreditApprovalId,
		vendaId: input.saleId,
	});
	const terminalAssignments = resolvePaymentTerminalAssignments({ payments: input.salePayments, saleTotal: remainingSaleTotal });
	const salePayments = terminalAssignments.length > 0 ? normalizePaymentsForTerminal(input.salePayments) : input.salePayments;

	const paymentProvider = new LocalPaymentProvider();
	const paymentResults = await paymentProvider.processPayments(
		{
			vendaId: input.saleId,
			lancamentoContabilId: entry.id,
			organizacaoId: input.organization.id,
			pagamentos: salePayments,
			autorId: input.saleAuthorId,
			sessaoVendaId: input.sessaoVendaId ?? null,
			saleLabel,
		},
		tx,
	);

	// A tentativa nasce aqui, na mesma transação da venda confirmada e da transação pendente, já
	// atribuída ao dispositivo. Nenhuma chamada à adquirente acontece dentro da transação.
	// Uma tentativa por perna em cartão, cada uma na sua transação pendente: dinheiro, Pix e fiado
	// da mesma venda já efetivam aqui; os cartões efetivam um a um, quando a maquininha aprovar.
	const tentativasPagamento: { id: string; status: string; dispositivoId: string; dispositivoNome: string; valor: number; metodo: string }[] = [];
	for (const [position, assignment] of terminalAssignments.entries()) {
		const pendingTransactionId = paymentResults.find((result) => result.indicePagamento === assignment.index)?.transacaoId;
		if (!pendingTransactionId) throw new createHttpError.InternalServerError("Transação pendente da cobrança na maquininha não foi criada.");
		// A chave do comando do dispositivo é única por terminal: a primeira perna leva a chave, as
		// seguintes a mesma chave com a posição — o replay da venda devolve todas.
		const chave = input.terminalAttempt?.chaveIdempotencia ?? null;
		const attempt = await createAssignedPaymentAttempt({
			tx,
			organizationId: input.organization.id,
			saleId: input.saleId,
			deviceId: assignment.dispositivoId,
			financialTransactionId: pendingTransactionId,
			metodo: assignment.payment.metodo,
			valor: assignment.payment.valor,
			totalParcelas: assignment.payment.totalParcelas ?? 1,
			parcelamentoResponsavel: "LOJISTA",
			actorUserId: input.saleAuthorId,
			chaveIdempotencia: chave ? (position === 0 ? chave : `${chave}#${position + 1}`) : null,
			fingerprintEntrada: input.terminalAttempt?.fingerprintEntrada ?? null,
			origem: input.terminalAttempt?.origem ?? "PLATAFORMA",
		});
		tentativasPagamento.push({
			id: attempt.id,
			status: attempt.status,
			dispositivoId: attempt.dispositivoId,
			dispositivoNome: attempt.dispositivoNome,
			valor: attempt.valor,
			metodo: attempt.metodo,
		});
	}
	// Compatibilidade: quem só conhece uma cobrança por venda lê a primeira.
	const tentativaPagamento = tentativasPagamento[0] ?? null;
	const cobrancasRemotas = [];
	for (const [index, payment] of salePayments.entries()) {
		if (!payment.cobrancaRemota) continue;
		const transactionId = paymentResults.find((result) => result.indicePagamento === index)?.transacaoId;
		if (!transactionId) throw new createHttpError.InternalServerError("Transação da cobrança remota não criada.");
		cobrancasRemotas.push(
			await createPaymentCharge({
				tx,
				organizationId: input.organization.id,
				saleId: input.saleId,
				transactionId,
				integrationId: payment.cobrancaRemota.integracaoId,
				methods: payment.cobrancaRemota.metodosAceitos,
				dueDate: payment.cobrancaRemota.dataVencimento ? new Date(payment.cobrancaRemota.dataVencimento) : null,
				authorId: input.saleAuthorId,
				...(input.shopPaymentCharge
					? { origin: "LOJA" as const, payer: input.shopPaymentCharge.pagador, expiresAt: input.shopPaymentCharge.dataExpiracao }
					: {}),
			}),
		);
	}

	// Pagamentos entram pelo valor entregue pelo cliente; o excesso sobre o total vira uma SAÍDA
	// de troco em dinheiro no mesmo lançamento (valida as regras e lança, ou aborta a confirmação).
	// Com parciais já recebidos, o que estes pagamentos cobrem é só o restante.
	const change = await registerSaleChangeTransaction({
		tx,
		organization: input.organization,
		lancamentoContabilId: entry.id,
		salePayments,
		saleTotal: remainingSaleTotal,
		sessaoVendaId: input.sessaoVendaId ?? null,
		autorId: input.saleAuthorId,
	});

	let cashbackRedemptionResult: {
		transactionIds: string[];
		newBalance: number;
	} | null = null;

	const clientId = input.saleClientId ?? sale.clienteId;
	const redemptionValue = input.saleCashbackRedemptionValue ?? 0;
	const rewardRedemptions = input.saleRewardRedemptions ?? [];

	if (rewardRedemptions.length > 0 && redemptionValue > 0) {
		throw new createHttpError.BadRequest("Resgate de recompensa nao pode ser combinado com desconto em cashback.");
	}
	if (rewardRedemptions.length > 0 && input.saleCouponId) {
		throw new createHttpError.BadRequest("Cupons nao podem ser combinados com resgate de recompensa.");
	}

	if (rewardRedemptions.length > 0) {
		if (!clientId) throw new createHttpError.BadRequest("Cliente nao informado para resgate de recompensa.");

		cashbackRedemptionResult = await (async () => {
			// Idempotencia "tudo ou nada": as N linhas RESGATE nascem nesta mesma transacao de
			// banco, entao uma reconfirmacao encontra todas (e as reaproveita) ou nenhuma (e insere
			// todas) — nunca "algumas". Avaliada UMA vez, antes do loop. Se o conjunto gravado nao
			// for o pedido, algo mudou o rascunho depois do debito: falhar alto em vez de reaproveitar.
			const existingRedemptions = await tx.query.cashbackProgramTransactions.findMany({
				where: and(
					eq(cashbackProgramTransactions.organizacaoId, input.organization.id),
					eq(cashbackProgramTransactions.vendaId, input.saleId),
					eq(cashbackProgramTransactions.tipo, "RESGATE"),
					isNotNull(cashbackProgramTransactions.resgateRecompensaId),
				),
				columns: { id: true, saldoValorPosterior: true, resgateRecompensaId: true, dataInsercao: true },
				orderBy: (fields, { asc }) => asc(fields.dataInsercao),
			});
			if (existingRedemptions.length > 0) {
				const existingIds = new Set(existingRedemptions.map((transaction) => transaction.resgateRecompensaId));
				const requestedIds = new Set(rewardRedemptions.map((reward) => reward.recompensaId));
				const sameSet = existingIds.size === requestedIds.size && [...requestedIds].every((id) => existingIds.has(id));
				if (!sameSet) {
					throw new createHttpError.Conflict("As recompensas desta venda ja foram debitadas com outra composicao. Atualize e tente novamente.");
				}
				return {
					transactionIds: existingRedemptions.map((transaction) => transaction.id),
					newBalance: existingRedemptions[existingRedemptions.length - 1]!.saldoValorPosterior,
				};
			}

			const programIds = new Set(rewardRedemptions.map((reward) => reward.programaId));
			if (programIds.size !== 1) {
				throw new createHttpError.BadRequest("Todas as recompensas de uma venda precisam ser do mesmo programa de cashback.");
			}
			const [programId] = [...programIds];
			const program = await tx.query.cashbackPrograms.findFirst({
				where: and(eq(cashbackPrograms.id, programId!), eq(cashbackPrograms.organizacaoId, input.organization.id), eq(cashbackPrograms.ativo, true)),
			});
			if (!program) throw new createHttpError.NotFound("Programa de cashback nao encontrado.");
			if (!program.modalidadeRecompensasPermitida) throw new createHttpError.BadRequest("Resgate de recompensas nao permitido para esta venda.");
			const surfaceBlockReason = getCashbackRedemptionBlockReason({ program, surface: input.saleCashbackRedemptionSurface ?? "POS" });
			if (surfaceBlockReason) throw new createHttpError.Forbidden(surfaceBlockReason);
			// Sem checagem de resgateLimite*: o teto e da modalidade desconto. O "preco" da
			// recompensa e o proprio valor do premio, validado contra o catalogo pelo caller.

			// Um debito FIFO por linha, em sequencia: applyCashbackRedemptionFIFO rele e persiste o
			// saldo a cada chamada, e cada linha guarda o proprio consumoFifo para a reversao.
			const transactionIds: string[] = [];
			let newBalance = 0;
			for (const reward of rewardRedemptions) {
				const lineRedemptionValue = reward.valorResgate * reward.quantidade;
				const redemptionResult = await applyCashbackRedemptionFIFO({
					tx,
					orgId: input.organization.id,
					clientId,
					programId: program.id,
					redemptionValue: lineRedemptionValue,
				});

				const insertedTransaction = await tx
					.insert(cashbackProgramTransactions)
					.values({
						organizacaoId: input.organization.id,
						clienteId: clientId,
						vendaId: input.saleId,
						vendaValor: sale.valorTotal,
						programaId: program.id,
						status: "ATIVO",
						tipo: "RESGATE",
						valor: -lineRedemptionValue,
						valorRestante: 0,
						saldoValorAnterior: redemptionResult.previousBalance,
						saldoValorPosterior: redemptionResult.newBalance,
						expiracaoData: null,
						operadorId: input.saleAuthorId,
						operadorVendedorId: sale.vendedorId,
						resgateRecompensaId: reward.recompensaId,
						// Total da linha (== abs(valor)); o unitario e a quantidade vao em metadados.
						resgateRecompensaValor: lineRedemptionValue,
						metadados: {
							consumoFifo: redemptionResult.consumedFromAccumulations,
							recompensa: { quantidade: reward.quantidade, valorUnitario: reward.valorResgate },
						},
					})
					.returning({ id: cashbackProgramTransactions.id });

				const transactionId = insertedTransaction[0]?.id;
				if (!transactionId) throw new createHttpError.InternalServerError("Erro ao registrar transacao de resgate de recompensa.");
				transactionIds.push(transactionId);
				newBalance = redemptionResult.newBalance;
			}

			return { transactionIds, newBalance };
		})();
	} else if (redemptionValue > 0) {
		if (!clientId) throw new createHttpError.BadRequest("Cliente nao informado para resgate de cashback.");

		cashbackRedemptionResult = await (async () => {
			// So resgates-desconto (sem recompensa): hoje as duas modalidades sao exclusivas, mas
			// sem o filtro uma futura relaxacao faria este ramo reaproveitar um RESGATE de premio.
			const existingRedemption = await tx.query.cashbackProgramTransactions.findFirst({
				where: and(
					eq(cashbackProgramTransactions.organizacaoId, input.organization.id),
					eq(cashbackProgramTransactions.vendaId, input.saleId),
					eq(cashbackProgramTransactions.tipo, "RESGATE"),
					isNull(cashbackProgramTransactions.resgateRecompensaId),
				),
				columns: { id: true, saldoValorPosterior: true },
			});
			if (existingRedemption) {
				return {
					transactionIds: [existingRedemption.id],
					newBalance: existingRedemption.saldoValorPosterior,
				};
			}

			const balance = await tx.query.cashbackProgramBalances.findFirst({
				where: and(eq(cashbackProgramBalances.organizacaoId, input.organization.id), eq(cashbackProgramBalances.clienteId, clientId)),
				columns: {
					programaId: true,
				},
			});
			if (!balance) throw new createHttpError.NotFound("Saldo de cashback nao encontrado para este cliente.");

			const programId = input.saleCashbackProgramId ?? balance.programaId;
			if (!programId) throw new createHttpError.BadRequest("Programa de cashback nao informado.");

			const program = await tx.query.cashbackPrograms.findFirst({
				where: and(eq(cashbackPrograms.id, programId), eq(cashbackPrograms.organizacaoId, input.organization.id), eq(cashbackPrograms.ativo, true)),
			});
			if (!program) throw new createHttpError.NotFound("Programa de cashback nao encontrado.");
			if (!program.modalidadeDescontosPermitida) throw new createHttpError.BadRequest("Resgate de cashback nao permitido para esta venda.");
			const surfaceBlockReason = getCashbackRedemptionBlockReason({ program, surface: input.saleCashbackRedemptionSurface ?? "POS" });
			if (surfaceBlockReason) throw new createHttpError.Forbidden(surfaceBlockReason);
			const ruleViolation = getCashbackRedemptionRuleViolation({
				program,
				redemptionValue,
				valueBeforeCashback: sale.valorTotal + redemptionValue,
				terminology: program.terminologia,
			});
			if (ruleViolation) throw new createHttpError.BadRequest(ruleViolation);

			const redemptionResult = await applyCashbackRedemptionFIFO({
				tx,
				orgId: input.organization.id,
				clientId,
				programId,
				redemptionValue,
			});

			const insertedTransaction = await tx
				.insert(cashbackProgramTransactions)
				.values({
					organizacaoId: input.organization.id,
					clienteId: clientId,
					vendaId: input.saleId,
					vendaValor: sale.valorTotal,
					programaId: programId,
					status: "ATIVO",
					tipo: "RESGATE",
					valor: -redemptionValue,
					valorRestante: 0,
					saldoValorAnterior: redemptionResult.previousBalance,
					saldoValorPosterior: redemptionResult.newBalance,
					expiracaoData: null,
					operadorId: input.saleAuthorId,
					operadorVendedorId: sale.vendedorId,
					metadados: {
						consumoFifo: redemptionResult.consumedFromAccumulations,
					},
				})
				.returning({ id: cashbackProgramTransactions.id });

			const transactionId = insertedTransaction[0]?.id;
			if (!transactionId) throw new createHttpError.InternalServerError("Erro ao registrar transacao de resgate de cashback.");

			return {
				transactionIds: [transactionId],
				newBalance: redemptionResult.newBalance,
			};
		})();
	}

	let couponRedemptionResult: { redemptionId: string; valorDesconto: number } | null = null;

	if (input.saleCouponId) {
		if (!clientId) throw new createHttpError.BadRequest("Cliente nao informado para resgate de cupom.");

		couponRedemptionResult = await (async () => {
			// Idempotencia: uma venda tem no maximo 1 cupom (fase 1); reconfirmacoes reaproveitam o resgate.
			const existingRedemption = await tx.query.couponRedemptions.findFirst({
				where: and(
					eq(couponRedemptions.organizacaoId, input.organization.id),
					eq(couponRedemptions.vendaId, input.saleId),
					eq(couponRedemptions.status, "UTILIZADO"),
				),
				columns: { id: true, valorDesconto: true },
			});
			if (existingRedemption) return { redemptionId: existingRedemption.id, valorDesconto: existingRedemption.valorDesconto };

			await tx
				.select({ id: coupons.id })
				.from(coupons)
				.where(and(eq(coupons.id, input.saleCouponId as string), eq(coupons.organizacaoId, input.organization.id)))
				.for("update");
			const coupon = await tx.query.coupons.findFirst({
				where: (fields, { eq, and }) => and(eq(fields.id, input.saleCouponId as string), eq(fields.organizacaoId, input.organization.id)),
				with: { alvos: true },
			});
			if (!coupon) throw new createHttpError.NotFound("Cupom nao encontrado.");

			const declaredDiscountValue = input.saleCouponDeclaredDiscountValue ?? 0;
			let discountValue = declaredDiscountValue;
			let giftSnapshot: TCouponBenefitSnapshot["brinde"];

			if (coupon.validacaoModo === "AUTOMATICA") {
				const previousConfirmedPurchases = await countPreviousConfirmedPurchases({
					trx: tx,
					organizacaoId: input.organization.id,
					clienteId: clientId,
					vendaId: input.saleId,
				});
				// Reavalia o carrinho no servidor: o valor do motor e o autoritativo.
				const productIds = [...new Set(sale.itens.map((item) => item.produtoId))];
				const productsResult =
					productIds.length > 0
						? await tx.query.products.findMany({
								where: (fields, { inArray }) => inArray(fields.id, productIds),
								columns: { id: true, grupo: true },
							})
						: [];
				const productGroupById = new Map(productsResult.map((product) => [product.id, product.grupo]));
				const cartItems: TCouponCartItem[] = sale.itens.map((item) => ({
					chave: readCouponItemIdentity(item),
					valorUnitarioBase: readCouponItemBasePrice(item),
					valorDesconto: item.valorTotalDesconto,
					produtoId: item.produtoId,
					produtoVarianteId: item.produtoVarianteId,
					grupo: productGroupById.get(item.produtoId) ?? null,
					quantidade: item.quantidade,
					valorVendaUnitario: item.valorVendaUnitario,
				}));

				const evaluation = evaluateCouponAgainstCart({
					brinde: input.saleCouponGift,
					coupon,
					targets: coupon.alvos,
					cartItems,
					context: {
						entregaModalidade: sale.entregaModalidade,
						comprasAnterioresConfirmadas: previousConfirmedPurchases,
						taxaEntrega: coupon.beneficioTipo === "FRETE_GRATIS" ? (input.saleCouponWaivedDeliveryFee ?? 0) : null,
					},
				});
				if (!evaluation.elegivel) throw new createHttpError.BadRequest(`Cupom nao elegivel para essa venda: ${evaluation.motivo}`);
				if (evaluation.aplicacao === "ENTREGA") {
					// Frete grátis isenta a taxa em vez de descontar: a venda não pode chegar aqui cobrando
					// entrega nem carregando um desconto de itens em nome deste cupom.
					if (declaredDiscountValue > 0.01 || readShopDeliveryFee(sale.rascunhoMetadados) > 0) {
						throw new createHttpError.BadRequest("O cupom de frete gratis esta desatualizado para esta venda. Reaplique o cupom e tente novamente.");
					}
				} else if (
					(evaluation.brinde || declaredDiscountValue > 0) &&
					(!Number.isFinite(declaredDiscountValue) || Math.abs(evaluation.valorDesconto - declaredDiscountValue) > (evaluation.brinde ? 0.000001 : 0.01))
				) {
					throw new createHttpError.BadRequest("O desconto do cupom esta desatualizado para o carrinho atual. Reaplique o cupom e tente novamente.");
				}
				if (evaluation.brinde) {
					// O cabeçalho já inclui cupom, cashback e desconto geral; os líquidos dos itens
					// ainda não incluem o brinde. Não confirme valores financeiros divergentes:
					// contabilidade, pagamentos e acúmulo usam sale.valorTotal nesta transação.
					const itemNetTotal = sale.itens.reduce(
						(sum, item) =>
							sum +
							normalizeCouponGiftItem(
								{
									quantidade: item.quantidade,
									valorUnitarioFinal: item.valorVendaUnitario,
									valorTotalBruto: item.valorVendaTotalBruto,
									valorDesconto: item.valorTotalDesconto,
									valorTotalLiquido: item.valorVendaTotalLiquido,
								},
								evaluation.brinde,
								readCouponItemIdentity(item),
							).valorTotalLiquido,
						0,
					);
					const discountsTotal = sale.descontosTotal ?? 0;
					const chargesTotal = sale.acrescimosTotal ?? 0;
					const expectedTotal = roundCouponGiftCurrency(Math.max(0, itemNetTotal - discountsTotal) + chargesTotal);
					if (
						![itemNetTotal, discountsTotal, chargesTotal, sale.valorTotal].every(Number.isFinite) ||
						chargesTotal < 0 ||
						discountsTotal + 0.000001 < evaluation.valorDesconto + redemptionValue ||
						Math.abs(sale.valorTotal - expectedTotal) > 0.000001
					) {
						throw new createHttpError.BadRequest(
							"Os totais da venda não correspondem ao brinde aplicado. Reaplique o cupom e salve o carrinho antes de confirmar.",
						);
					}
				}
				discountValue = evaluation.valorDesconto;
				giftSnapshot = evaluation.brinde;
			} else {
				// MANUAL: o operador valida as condicoes e informa/confirma o valor do desconto.
				if (coupon.beneficioTipo === "FRETE_GRATIS") throw new createHttpError.BadRequest("Cupons de frete gratis exigem validacao automatica.");
				if (discountValue <= 0) throw new createHttpError.BadRequest("Informe o valor do desconto do cupom de validacao manual.");
				const saleGrossItemsTotal = sale.itens.reduce((sum, item) => sum + item.valorVendaTotalBruto, 0);
				if (discountValue > saleGrossItemsTotal) {
					throw new createHttpError.BadRequest("O desconto do cupom nao pode superar o valor bruto da venda.");
				}
			}

			const redemption = await processCouponRedemption({
				brinde: giftSnapshot,
				trx: tx,
				organizacaoId: input.organization.id,
				cupomId: coupon.id,
				clienteId: clientId,
				surface: input.saleCouponRedemptionSurface ?? "POS",
				valorDesconto: discountValue,
				vendaId: input.saleId,
				vendaValor: sale.valorTotal,
				operadorId: input.saleAuthorId,
				operadorVendedorId: sale.vendedorId,
				entregaModalidade: sale.entregaModalidade,
			});

			if (giftSnapshot) {
				const giftedItem = sale.itens.find((item) => readCouponItemIdentity(item) === giftSnapshot.itemChave);
				if (!giftedItem) throw new createHttpError.BadRequest("Item do brinde não encontrado.");
				await tx
					.update(saleItems)
					.set({
						valorTotalDesconto: giftedItem.valorTotalDesconto + discountValue,
						valorVendaTotalBruto: roundCouponGiftCurrency(giftedItem.quantidade * giftedItem.valorVendaUnitario),
						valorVendaTotalLiquido: roundCouponGiftCurrency(
							roundCouponGiftCurrency(giftedItem.quantidade * giftedItem.valorVendaUnitario) - giftedItem.valorTotalDesconto - discountValue,
						),
						metadados: { ...(giftedItem.metadados as Record<string, unknown>), cupomBrindeDesconto: discountValue },
					})
					.where(and(eq(saleItems.id, giftedItem.id), eq(saleItems.organizacaoId, input.organization.id)));
			}
			return { redemptionId: redemption.redemptionId, valorDesconto: discountValue };
		})();
	}

	let cashbackAccumulationResult: Awaited<ReturnType<typeof accumulateCashbackForClient>> | null = null;
	let cashbackProgramId = input.saleCashbackProgramId ?? null;

	if (clientId && input.accumulateCashback !== false) {
		cashbackAccumulationResult = await (async () => {
			const program = input.saleCashbackProgramId
				? await tx.query.cashbackPrograms.findFirst({
						where: and(
							eq(cashbackPrograms.id, input.saleCashbackProgramId),
							eq(cashbackPrograms.organizacaoId, input.organization.id),
							eq(cashbackPrograms.ativo, true),
						),
					})
				: await tx.query.cashbackPrograms.findFirst({
						where: and(eq(cashbackPrograms.organizacaoId, input.organization.id), eq(cashbackPrograms.ativo, true)),
					});

			if (!program) return null;
			cashbackProgramId = program.id;

			// Sem regras por forma de pagamento: pontua o total na confirmação, como sempre. Com regras,
			// só o que já é pontuável agora; o resto fica para processSaleCashbackAccumulationIfEligible,
			// chamado quando o pagamento é efetivado ou o fiado é recebido.
			let accrualBase: number | null = null;
			let paymentRulesMetadata: Record<string, unknown> = {};
			if (hasCashbackPaymentAccrualRules(program)) {
				const payments = await loadSaleAccrualPayments({ executor: tx, organizationId: input.organization.id, saleId: input.saleId });
				const decision = resolveSaleAccrual({
					saleTotal: sale.valorTotal,
					saleDate: confirmedAt,
					payments,
					rules: program.acumuloRegrasPagamento,
					requireCoverage: true,
				});
				if (decision.status !== "PONTUAVEL") return null;
				accrualBase = decision.base;
				paymentRulesMetadata = { regrasPagamento: { base: decision.base, metodos: decision.metodos } };
			}

			return accumulateCashbackForClient({
				tx,
				orgId: input.organization.id,
				clientId,
				saleId: input.saleId,
				saleValue: sale.valorTotal,
				accrualBase,
				operatorId: input.saleAuthorId,
				operatorSellerId: sale.vendedorId,
				program,
				metadata: {
					origem: "POS",
					processamentoOrigem: sale.processamentoOrigem,
					...paymentRulesMetadata,
				},
			});
		})();
	}

	await captureSaleCampaignEvent({
		tx,
		organizationId: input.organization.id,
		saleId: input.saleId,
		clientId,
		occurredAt: confirmedAt,
		accumulation: cashbackAccumulationResult,
		programId: cashbackProgramId,
	});

	// Conversion attribution is the same step the POI and integrations run when a sale arrives. This
	// path (POS, tab, shop) went without it, so campaigns of organizations selling through it reported
	// no conversions at all. The status compare-and-set above makes it run once per sale.
	if (clientId) {
		await processConversionAttribution(tx, {
			vendaId: input.saleId,
			clienteId: clientId,
			organizacaoId: input.organization.id,
			valorVenda: sale.valorTotal,
			dataVenda: confirmedAt,
		});
	}

	return {
		vendaId: input.saleId,
		lancamentoContabilId: entry.id,
		pagamentos: paymentResults,
		cobrancasRemotas,
		tentativaPagamento,
		tentativasPagamento,
		troco: change?.valor ?? 0,
		cashbackResgate: cashbackRedemptionResult,
		cashbackAcumulo: cashbackAccumulationResult,
		cupomResgate: couponRedemptionResult,
	};
}
// Pós-commit com o resultado do cupom exposto: o fechamento de conta avisa o operador quando o
// cupom pedido no switch não saiu. Os demais chamadores usam processSaleConfirmationPostCommit.
export async function processSaleConfirmationPostCommitDetailed(input: TProcessSaleConfirmationPostCommitInput) {
	waitUntil(synchronizeSaleBoletoOutbox(input.organization.id, input.saleId));
	waitUntil(publishPendingCampaignEventsSafely({ organizationId: input.organization.id, sourceType: "VENDA", sourceId: input.saleId }));
	// Cupom automático ANTES da emissão fiscal: cupom é latência-sensível (TTL 30min) e a emissão
	// pode envolver o provedor. Um ponto cobre POS (create-and-confirm e confirm), comanda e shop.
	// Nunca lança; a chave de idempotência (CUPOM_VENDA:<vendaId>) absorve reconfirmações.
	const receiptPrint = await processSaleCupomAutoPrintIfEligible({
		organizacaoId: input.organization.id,
		saleId: input.saleId,
		configuracao: input.organization.configuracao,
		solicitadoPorId: input.saleAuthorId,
		override: input.receiptPrintOverride,
	});
	// Ticket de preparo: o orquestrador só imprime se a venda nasceu EM_PREPARO (entrega); balcão e
	// fechamento de conta (nasce ENTREGUE) passam reto. Nunca lança.
	await processSalePreparationTicketAutoPrintIfEligible({
		organizacaoId: input.organization.id,
		saleId: input.saleId,
		configuracao: input.organization.configuracao,
		solicitadoPorId: input.saleAuthorId,
	});
	// A decisão de emitir (org default vs. override por venda) vive na coluna sales.emissaoFiscalAutomatica,
	// resolvida dentro de processSaleAutomaticFiscalEmissionIfEligible — fonte única para confirm e entrega.
	const fiscal = await processSaleAutomaticFiscalEmissionIfEligible({
		organization: input.organization,
		saleId: input.saleId,
		authorId: input.saleAuthorId,
	});
	return { receiptPrint, fiscal };
}

export async function processSaleConfirmationPostCommit(input: TProcessSaleConfirmationPostCommitInput) {
	const { fiscal } = await processSaleConfirmationPostCommitDetailed(input);
	return fiscal;
}

export async function processSaleConfirmation(input: TProcessSaleConfirmationInput) {
	const confirmation = await db.transaction((tx) => processSaleConfirmationInTransaction({ tx, input }));
	// Online shop orders become operational only after the payment is consumed.
	const fiscal = input.initialAttendanceStatus === "AGUARDANDO_PAGAMENTO" ? null : await processSaleConfirmationPostCommit(input);

	return {
		...confirmation,
		fiscal,
	};
}
