import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import test from "node:test";
import { PaymentChargeObservationSchema } from "@/schemas/payment-charges";
import { resolvePaymentChargeObservation, resolvePaymentChargeOrderObservation } from "./state-machine";

function loadService(path: string, mocks: Record<string, unknown>) {
	const testModule = { exports: {} as any };
	const require = createRequire(import.meta.url);
	runInNewContext(transformSync(readFileSync(path, "utf8"), { loader: "ts", format: "cjs" }).code, {
		module: testModule,
		exports: testModule.exports,
		Date,
		Map,
		Set,
		console,
		crypto,
		require: (id: string) => (id === "server-only" ? {} : id in mocks ? mocks[id] : id.startsWith("@/") || id.startsWith("./") ? {} : require(id)),
	});
	return testModule.exports;
}
function serialDatabase(tx: any) {
	let tail = Promise.resolve();
	return {
		transaction: async (run: (tx: any) => Promise<any>) => {
			const previous = tail;
			let release!: () => void;
			tail = new Promise<void>((resolve) => {
				release = resolve;
			});
			await previous;
			try {
				return await run(tx);
			} finally {
				release();
			}
		},
	};
}
test("concurrent consumers settle once and preserve PAGA if settlement fails", async () => {
	for (const fail of [false, true]) {
		const charge = {
			id: "charge",
			organizacaoId: "org",
			vendaId: "sale",
			transacaoFinanceiraId: "transaction",
			status: "PAGA",
			metodoPago: "PIX",
			valor: 10,
			metodosAceitos: ["PIX"],
			versao: 1,
			autorId: null,
		};
		const events: unknown[] = [];
		let settlements = 0;
		let effects = 0;
		const tx = {
			select: () => ({ from: () => ({ where: () => ({ for: async () => [charge] }) }) }),
			query: { paymentChargeOrders: { findFirst: async () => ({ id: "order", provedorPedidoId: "or_order" }) } },
			update: () => ({
				set: (data: any) => ({
					where: () => ({
						returning: async () => {
							Object.assign(charge, data);
							return [{ id: charge.id }];
						},
					}),
				}),
			}),
			insert: () => ({ values: async (data: unknown) => events.push(data) }),
		};
		const service = loadService("lib/payment-charges/consume.ts", {
			"@/services/drizzle": { db: { ...serialDatabase(tx), query: { paymentCharges: { findFirst: async () => charge } } } },
			"@/services/drizzle/schema": { paymentCharges: {}, paymentChargeEvents: {}, paymentChargeOrders: {} },
			"./paid-order": { findPaidPaymentChargeOrder: async () => ({ id: "original-order", provedorPedidoId: "or_original", status: "PAGO" }) },
			"@/lib/finances/settle-sale-pending-transaction": {
				settleSalePendingTransaction: async () => {
					if (fail) throw new Error("mismatch");
					settlements++;
					return { id: "transaction" };
				},
			},
			"@/lib/finances/run-sale-settlement-effects": {
				runSaleSettlementEffects: async () => {
					effects++;
				},
			},
		});
		const results = await Promise.allSettled([
			service.consumePaidPaymentCharge({ organizationId: "org", chargeId: "charge" }),
			service.consumePaidPaymentCharge({ organizationId: "org", chargeId: "charge" }),
		]);
		assert.equal(settlements, fail ? 0 : 1);
		assert.equal(events.length, fail ? 0 : 1);
		assert.equal(effects, fail ? 0 : 1);
		assert.equal(charge.status, fail ? "PAGA" : "CONSUMIDA");
		assert.equal(
			results.every((result) => result.status === (fail ? "rejected" : "fulfilled")),
			true,
		);
	}
});
test("replayed evidence does not settle twice; a paid different order records excess without settlement", async () => {
	const charge: any = { id: "charge", status: "ABERTA", valor: 10, metodosAceitos: ["PIX"], versao: 1 };
	const order: any = { id: "order", cobrancaId: "charge", status: "PENDENTE_REGISTRO", provedorPedidoId: null, resultadoSanitizado: null, versao: 1 };
	const chargeTable = {};
	const events: any[] = [];
	let consumed = 0;
	const tx = {
		query: { paymentChargeOrders: { findFirst: async () => order } },
		select: () => ({ from: (table: unknown) => ({ where: () => ({ for: async () => [table === chargeTable ? charge : order] }) }) }),
		update: (table: unknown) => ({ set: (data: unknown) => ({ where: async () => Object.assign(table === chargeTable ? charge : order, data) }) }),
		insert: () => ({ values: async (data: unknown) => events.push(data) }),
	};
	const service = loadService("lib/payment-charges/observe.ts", {
		"@/services/drizzle": { db: serialDatabase(tx) },
		"@/services/drizzle/schema": { paymentCharges: chargeTable, paymentChargeOrders: {}, paymentChargeEvents: {} },
		"@/schemas/payment-charges": { PaymentChargeObservationSchema },
		"./state-machine": { resolvePaymentChargeObservation, resolvePaymentChargeOrderObservation },
		"./paid-order": { findPaidPaymentChargeOrder: async () => ({ id: "order" }) },
		"./refund": {
			recordPaymentChargeRefund: async () => {
				throw new Error("Excess refund must not reverse the sale.");
			},
		},
		"./consume": {
			consumePaidPaymentCharge: async () => {
				charge.status = "CONSUMIDA";
				consumed++;
			},
		},
	});
	const observation = PaymentChargeObservationSchema.parse({
		versao: 1,
		status: "PAGO",
		provedorStatus: "paid",
		provedorPedidoId: "or_first",
		valorPago: 10,
		metodo: "PIX",
		parcelas: 1,
		dataPagamento: "2026-11-28T12:00:00Z",
		artefatos: null,
	});
	const call = () => service.observePaymentCharge({ organizationId: "org", orderId: order.id, observation, origin: "FIXTURE" });
	await call();
	await call();
	assert.equal(consumed, 1);
	order.id = "other-order";
	order.status = "REGISTRADO";
	order.resultadoSanitizado = null;
	order.provedorPedidoId = null;
	await service.observePaymentCharge({
		organizationId: "org",
		orderId: order.id,
		observation: { ...observation, provedorPedidoId: "or_second" },
		origin: "FIXTURE",
	});
	assert.equal(consumed, 1);
	assert.equal(events.at(-1).tipo, "PAGAMENTO_EXCEDENTE");
	assert.equal(charge.status, "CONSUMIDA");
	await service.observePaymentCharge({
		organizationId: "org",
		orderId: order.id,
		observation: { ...observation, status: "ESTORNADO", provedorPedidoId: "or_second" },
		origin: "FIXTURE",
	});
	assert.equal(charge.status, "CONSUMIDA");
	assert.equal(consumed, 1);
});
test("remote local-provider transactions are pending, single and outside the cash session", async () => {
	const rows: any[] = [];
	const tx = {
		insert: () => ({
			values: (data: any) => ({
				returning: async () => {
					rows.push(data);
					return [{ id: "transaction" }];
				},
			}),
		}),
	};
	const service = loadService("lib/payments/providers/local.ts", {
		"@/schemas/financial": { PaymentReceiptConditionsSchema: { parse: (value: unknown) => value } },
		"@/lib/finances/financial-transaction-value": { normalizeFinancialTransactionValue: ({ valor }: { valor: number }) => ({ valor }) },
		"@/services/drizzle": {},
		"@/services/drizzle/schema": { financialTransactions: {} },
	});
	await new service.LocalPaymentProvider().processPayments(
		{
			organizacaoId: "org",
			lancamentoContabilId: "entry",
			sessaoVendaId: "session",
			autorId: "operator",
			pagamentos: [
				{
					metodo: "CARTAO_CREDITO",
					valor: 100,
					totalParcelas: 3,
					efetivacaoTipo: "PENDENTE",
					cobrancaRemota: { integracaoId: "integration" },
					condicoesRecebimento: { comportamentoParcelas: "TRANSACOES_PARCELADAS" },
				},
			],
		},
		tx,
	);
	assert.equal(rows.length, 1);
	assert.equal(rows[0].sessaoVendaId, null);
	assert.equal(rows[0].dataEfetivacao, null);
	assert.equal(rows[0].provedorStatus, "PENDENTE");
});
