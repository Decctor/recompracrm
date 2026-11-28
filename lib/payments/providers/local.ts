import dayjs from "dayjs";
import { PaymentReceiptConditionsSchema } from "@/schemas/financial";
import { normalizeFinancialTransactionValue } from "@/lib/finances/financial-transaction-value";
import { db, type DBTransaction } from "@/services/drizzle";
import { financialTransactions } from "@/services/drizzle/schema";
import { eq } from "drizzle-orm";
import type { IPaymentProvider, TPaymentIntentResult, TProcessPaymentsInput, TRefundResult } from "../types";

function resolveDate(value?: string | Date | null, fallback = new Date()) {
	if (!value) return fallback;
	const parsed = value instanceof Date ? value : dayjs(value).toDate();
	return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

function buildTransactionTitle(method: string, observacoes?: string | null, saleLabel?: string | null) {
	const suffix = observacoes?.trim() ? ` (${observacoes.trim()})` : "";
	return `Pagamento via ${method}${suffix} - ${saleLabel?.trim() || "Venda"}`;
}

export class LocalPaymentProvider implements IPaymentProvider {
	async processPayments(input: TProcessPaymentsInput, tx: DBTransaction): Promise<TPaymentIntentResult[]> {
		const results: TPaymentIntentResult[] = [];

		for (const [indicePagamento, pagamento] of input.pagamentos.entries()) {
			const now = new Date();
			// Cobrança na maquininha: uma única transação PENDENTE, mesmo parcelada — a aprovação no
			// terminal efetiva tudo de uma vez (lib/payment-attempts/consume.ts). Parcelas mensais
			// no contas-a-receber são do crédito "a receber do emissor", não do terminal.
			const isTerminalPayment = Boolean(pagamento.dispositivoId || pagamento.cobrancaRemota);
			const grupoPagamentoId = crypto.randomUUID();
			const condicoesRecebimento = PaymentReceiptConditionsSchema.parse(pagamento.condicoesRecebimento);
			const isInstallmentPayment =
				!isTerminalPayment && condicoesRecebimento.comportamentoParcelas === "TRANSACOES_PARCELADAS" && (pagamento.totalParcelas ?? 1) > 1;

			if (isInstallmentPayment) {
				const totalParcelas = pagamento.totalParcelas ?? 1;
				const primeiraData = resolveDate(pagamento.dataPrevisao, now);
				const totalCents = Math.round(pagamento.valor * 100);
				const valorParcelaBase = Math.floor(totalCents / totalParcelas) / 100;
				let valorAcumulado = 0;

				for (let parcela = 1; parcela <= totalParcelas; parcela++) {
					const valorParcela = parcela === totalParcelas ? Number((pagamento.valor - valorAcumulado).toFixed(2)) : valorParcelaBase;
					valorAcumulado += valorParcela;
					const dataPrevisao = dayjs(primeiraData)
						.add((parcela - 1) * (condicoesRecebimento.intervaloMeses ?? 1), "month")
						.toDate();

					const [inserted] = await tx
						.insert(financialTransactions)
						.values({
							grupoPagamentoId,
							condicoesRecebimento,
							organizacaoId: input.organizacaoId,
							lancamentoContabilId: input.lancamentoContabilId,
							contaFinanceiraId: pagamento.contaFinanceiraId ?? null,
							sessaoVendaId: input.sessaoVendaId ?? null,
							titulo: buildTransactionTitle(pagamento.metodo, pagamento.observacoes, input.saleLabel),
							tipo: "ENTRADA",
							...normalizeFinancialTransactionValue({ valor: valorParcela }),
							metodo: pagamento.metodo,
							dataPrevisao,
							dataEfetivacao: null,
							parcela,
							totalParcelas,
							provedorReferencia: null,
							provedorStatus: "PENDENTE",
							autorId: input.autorId,
						})
						.returning({ id: financialTransactions.id });

					results.push({
						transacaoId: inserted.id,
						indicePagamento,
						provedorReferencia: null,
						provedorStatus: "PENDENTE",
						efetivado: false,
					});
				}

				continue;
			}

			const isImmediate = !isTerminalPayment && pagamento.efetivacaoTipo === "IMEDIATA";
			const dataPrevisao = isImmediate || isTerminalPayment ? now : resolveDate(pagamento.dataPrevisao, now);
			const dataEfetivacao = isImmediate ? now : null;
			const provedorStatus = isImmediate ? "APROVADO" : "PENDENTE";

			const [inserted] = await tx
				.insert(financialTransactions)
				.values({
					grupoPagamentoId,
					condicoesRecebimento,
					organizacaoId: input.organizacaoId,
					lancamentoContabilId: input.lancamentoContabilId,
					contaFinanceiraId: pagamento.contaFinanceiraId ?? null,
					sessaoVendaId: pagamento.cobrancaRemota ? null : (input.sessaoVendaId ?? null),
					titulo: buildTransactionTitle(pagamento.metodo, pagamento.observacoes, input.saleLabel),
					tipo: "ENTRADA",
					...normalizeFinancialTransactionValue({ valor: pagamento.valor }),
					metodo: pagamento.metodo,
					dataPrevisao,
					dataEfetivacao,
					efetivacaoAutorId: isImmediate ? input.autorId : null,
					efetivacaoOrigem: isImmediate ? "IMEDIATA" : null,
					parcela: null,
					totalParcelas: pagamento.totalParcelas ?? null,
					provedorReferencia: null,
					provedorStatus,
					autorId: input.autorId,
				})
				.returning({ id: financialTransactions.id });

			results.push({
				transacaoId: inserted.id,
				indicePagamento,
				provedorReferencia: null,
				provedorStatus,
				efetivado: isImmediate,
			});
		}

		return results;
	}

	async refundPayment(transacaoId: string, _valor?: number): Promise<TRefundResult> {
		await db.update(financialTransactions).set({ provedorStatus: "ESTORNADO" }).where(eq(financialTransactions.id, transacaoId));

		return {
			provedorReferencia: null,
			provedorStatus: "ESTORNADO",
		};
	}

	async getPaymentStatus(_provedorReferencia: string): Promise<string> {
		return "APROVADO";
	}
}
