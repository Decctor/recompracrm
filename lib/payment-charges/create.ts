import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import createHttpError from "http-errors";
import type { DBTransaction } from "@/services/drizzle";
import {
	clients,
	financialTransactions,
	integrations,
	paymentAttempts,
	paymentCharges,
	paymentChargeOrders,
	paymentChargeEvents,
	sales,
} from "@/services/drizzle/schema";
import { OPEN_PAYMENT_ATTEMPT_STATUSES } from "@/lib/payment-attempts/state-machine";
import { OPEN_PAYMENT_CHARGE_STATUSES } from "./state-machine";
import { buildPaymentChargePublicUrl, getPaymentChargeToken, hashPaymentChargeToken } from "./tokens";
import type { TPaymentMethodEnum } from "@/schemas/enums";
import { PaymentChargePayerSchema, type TPaymentChargePayer } from "@/schemas/payment-charges";
import {
	PagarmeIntegrationConfigSchema,
	BradescoCobrancaIntegrationConfigSchema,
	StripeConnectIntegrationConfigSchema,
	AsaasIntegrationConfigSchema,
} from "@/schemas/integrations";
import { isValidCpfCnpj } from "@/lib/validation";

export async function loadChargeIntegration(tx: Pick<DBTransaction, "query">, organizationId: string, integrationId: string, requireActive = true) {
	const integration = await tx.query.integrations.findFirst({
		where: and(eq(integrations.id, integrationId), eq(integrations.organizacaoId, organizationId)),
	});
	if (!integration || (requireActive && !integration.ativo)) throw new createHttpError.BadRequest("Integração de cobrança não encontrada ou inativa.");
	const config =
		integration.tipo === "PAGARME"
			? PagarmeIntegrationConfigSchema.parse(integration.configuracao)
			: integration.tipo === "BRADESCO_COBRANCA"
				? BradescoCobrancaIntegrationConfigSchema.parse(integration.configuracao)
				: integration.tipo === "STRIPE_CONNECT"
					? StripeConnectIntegrationConfigSchema.parse(integration.configuracao)
					: integration.tipo === "ASAAS"
						? AsaasIntegrationConfigSchema.parse(integration.configuracao)
						: null;
	if (!config) throw new createHttpError.BadRequest("Integração não permite cobranças remotas.");
	return { integration, config };
}

/** Locks sale then pending transaction before admitting an executor; call inside sale confirmation too. */
export async function createPaymentCharge({
	tx,
	organizationId,
	saleId,
	transactionId,
	integrationId,
	methods,
	authorId,
	idempotencyKey,
	payer = null,
	origin = "PDV",
	expiresAt,
	dueDate = null,
}: {
	tx: DBTransaction;
	organizationId: string;
	saleId: string;
	transactionId: string;
	integrationId: string;
	methods: TPaymentMethodEnum[];
	authorId: string | null;
	idempotencyKey?: string | null;
	payer?: TPaymentChargePayer | null;
	origin?: "PDV" | "LOJA";
	expiresAt?: Date | null;
	dueDate?: Date | null;
}) {
	const [sale] = await tx
		.select()
		.from(sales)
		.where(and(eq(sales.id, saleId), eq(sales.organizacaoId, organizationId)))
		.for("update");
	if (!sale || sale.statusVenda !== "CONFIRMADA") throw new createHttpError.Conflict("Somente vendas confirmadas podem gerar cobrança.");
	const [transaction] = await tx
		.select()
		.from(financialTransactions)
		.where(and(eq(financialTransactions.id, transactionId), eq(financialTransactions.organizacaoId, organizationId)))
		.for("update");
	if (idempotencyKey) {
		const replay = await tx.query.paymentCharges.findFirst({
			where: and(eq(paymentCharges.organizacaoId, organizationId), eq(paymentCharges.chaveIdempotencia, idempotencyKey)),
		});
		if (replay) {
			if (
				replay.transacaoFinanceiraId !== transactionId ||
				replay.integracaoId !== integrationId ||
				JSON.stringify(replay.metodosAceitos) !== JSON.stringify(methods)
			)
				throw new createHttpError.Conflict("Chave de idempotência já utilizada com outra cobrança.");
			return { id: replay.id, urlPublica: buildPaymentChargePublicUrl(replay.id) };
		}
	}
	if (
		!transaction ||
		transaction.tipo !== "ENTRADA" ||
		transaction.dataEfetivacao ||
		transaction.dataCancelamento ||
		transaction.cobrancaId ||
		transaction.tentativaPagamentoId ||
		["CANCELADO", "ESTORNADO"].includes(transaction.provedorStatus ?? "")
	)
		throw new createHttpError.Conflict("Transação indisponível para cobrança remota.");
	const entry = await tx.query.accountingEntries.findFirst({
		where: (fields, { and, eq }) =>
			and(eq(fields.id, transaction.lancamentoContabilId), eq(fields.vendaId, saleId), eq(fields.organizacaoId, organizationId)),
	});
	if (!entry) throw new createHttpError.BadRequest("Transação não pertence à venda.");
	const attempt = await tx.query.paymentAttempts.findFirst({
		where: and(eq(paymentAttempts.transacaoFinanceiraId, transactionId), inArray(paymentAttempts.status, [...OPEN_PAYMENT_ATTEMPT_STATUSES])),
	});
	const charge = await tx.query.paymentCharges.findFirst({
		where: and(eq(paymentCharges.transacaoFinanceiraId, transactionId), inArray(paymentCharges.status, [...OPEN_PAYMENT_CHARGE_STATUSES])),
	});
	if (attempt || charge) throw new createHttpError.Conflict("Este pagamento já possui um executor ativo.");
	// Lock integration so disconnect cannot race creation.
	await tx.select({ id: integrations.id }).from(integrations).where(eq(integrations.id, integrationId)).for("update");
	const { config } = await loadChargeIntegration(tx, organizationId, integrationId);
	if (!payer && sale.clienteId) {
		const client = await tx.query.clients.findFirst({ where: and(eq(clients.id, sale.clienteId), eq(clients.organizacaoId, organizationId)) });
		if (client) {
			const document = client.cpfCnpj?.replace(/\D/g, "") ?? null;
			const address =
				client.localizacaoLogradouro &&
				client.localizacaoNumero &&
				client.localizacaoBairro &&
				client.localizacaoCidade &&
				client.localizacaoEstado &&
				client.localizacaoCep
					? {
							logradouro: client.localizacaoLogradouro,
							numero: client.localizacaoNumero,
							bairro: client.localizacaoBairro,
							cidade: client.localizacaoCidade,
							uf: client.localizacaoEstado,
							cep: client.localizacaoCep.replace(/\D/g, ""),
						}
					: null;
			const snapshot = PaymentChargePayerSchema.safeParse({
				versao: 1,
				nome: client.nome,
				documento: document && /^\d{11}$|^\d{14}$/.test(document) ? document : null,
				email: PaymentChargePayerSchema.shape.email.safeParse(client.email).success ? client.email : null,
				telefone: client.telefone?.replace(/\D/g, "") ?? null,
				endereco: address,
			});
			payer = snapshot.success ? snapshot.data : null;
		}
	}
	if (config.tipo === "ASAAS" && methods.length !== 1) throw new createHttpError.BadRequest("Selecione um único método para a cobrança Asaas.");
	const supported = config.tipo !== "BRADESCO_COBRANCA" ? config.cobranca.metodos : ["BOLETO", "PIX"];
	if (!methods.length || new Set(methods).size !== methods.length || methods.some((method) => !supported.includes(method as never)))
		throw new createHttpError.BadRequest("Métodos não aceitos por esta integração.");
	if (
		config.tipo !== "STRIPE_CONNECT" &&
		config.tipo !== "ASAAS" &&
		methods.includes("BOLETO") &&
		(!dueDate || !payer?.documento || !payer.endereco || !sale.clienteId)
	)
		throw new createHttpError.BadRequest("Boleto exige cliente com documento, endereço e vencimento.");
	if (
		config.tipo === "BRADESCO_COBRANCA" &&
		(methods.length !== 2 || !methods.includes("BOLETO") || !methods.includes("PIX") || !isValidCpfCnpj(payer?.documento ?? ""))
	)
		throw new createHttpError.BadRequest("Boleto híbrido exige CPF/CNPJ válido e os métodos BOLETO e PIX.");
	const method = config.tipo === "BRADESCO_COBRANCA" ? "BOLETO" : methods.length === 1 ? methods[0] : "A_DEFINIR";
	const chargeId = randomUUID();
	const token = getPaymentChargeToken(chargeId);
	const publicUrl = buildPaymentChargePublicUrl(chargeId);
	const expiry =
		expiresAt !== undefined
			? expiresAt
			: config.tipo === "PAGARME" && config.cobranca.validadeLinkHoras
				? new Date(Date.now() + config.cobranca.validadeLinkHoras * 3_600_000)
				: null;
	await tx
		.update(financialTransactions)
		.set({
			metodo: method,
			contaFinanceiraId: config.contaFinanceiraId,
			...(config.tipo === "BRADESCO_COBRANCA" ? { dataPrevisao: dueDate! } : {}),
			sessaoVendaId: null,
			condicoesRecebimento: { versao: 1, comportamentoParcelas: "TRANSACAO_UNICA", intervaloMeses: null },
		})
		.where(eq(financialTransactions.id, transactionId));
	const [created] = await tx
		.insert(paymentCharges)
		.values({
			id: chargeId,
			organizacaoId: organizationId,
			vendaId: saleId,
			transacaoFinanceiraId: transactionId,
			integracaoId: integrationId,
			origem: origin,
			valor: transaction.valor,
			metodosAceitos: methods,
			parcelasMaximas: config.tipo === "PAGARME" ? config.cobranca.parcelasMaximas : 1,
			tokenPublicoHash: hashPaymentChargeToken(token),
			dataExpiracao: expiry,
			dataVencimento: dueDate,
			pagador: payer,
			chaveIdempotencia: idempotencyKey,
			autorId: authorId,
		})
		.returning();
	if (config.tipo === "BRADESCO_COBRANCA") {
		await tx.insert(paymentChargeOrders).values({
			organizacaoId: organizationId,
			cobrancaId: created.id,
			integracaoId: integrationId,
			valor: transaction.valor,
			dataVencimento: dueDate,
			dataExpiracao: null,
			proximaSincronizacaoEm: new Date(),
		});
	}
	await tx.insert(paymentChargeEvents).values({
		organizacaoId: organizationId,
		cobrancaId: created.id,
		origem: "BACKEND",
		tipo: "CRIACAO",
		statusPosterior: "ABERTA",
		usuarioId: authorId,
	});
	return { id: created.id, urlPublica: publicUrl };
}
