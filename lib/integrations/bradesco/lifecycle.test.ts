import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import test from "node:test";

function load(path: string, mocks: Record<string, unknown>) {
	const testModule = { exports: {} as any };
	const realRequire = createRequire(import.meta.url);
	runInNewContext(transformSync(readFileSync(path, "utf8"), { loader: "ts", format: "cjs" }).code, {
		module: testModule,
		exports: testModule.exports,
		Date,
		Promise,
		console,
		require: (id: string) => (id === "server-only" ? {} : id in mocks ? mocks[id] : id.startsWith("@/") || id.startsWith("./") ? {} : realRequire(id)),
	});
	return testModule.exports;
}
const orm = { and: (...values: unknown[]) => values, eq: (...values: unknown[]) => values, inArray: (...values: unknown[]) => values };
test("reissue confirms baixa before creating a new number; payment and unconfirmed baixa stop replacement", async () => {
	for (const status of ["CANCELADO", "PAGO", "REGISTRADO"]) {
		const calls: string[] = [];
		const charge = { id: "charge", status: "ABERTA", integracaoId: "integration", valor: 10, transacaoFinanceiraId: "transaction" };
		const order = { id: "old", cobrancaId: "charge", status: "REGISTRADO", bloqueadoEm: null };
		const tables = { paymentCharges: {}, paymentChargeOrders: {}, financialTransactions: {}, paymentChargeEvents: {} };
		const tx = {
			select: () => ({ from: (table: unknown) => ({ where: () => ({ for: async () => (table === tables.paymentCharges ? [charge] : [order]) }) }) }),
			update: () => ({ set: () => ({ where: async () => {} }) }),
			insert: (table: unknown) => ({
				values: () => {
					if (table === tables.paymentChargeOrders) calls.push("insert-new");
					return { returning: async () => [{ id: "new" }] };
				},
			}),
		};
		const service = load("lib/payment-charges/boleto-actions.ts", {
			"drizzle-orm": orm,
			"@/services/drizzle/schema": tables,
			"@/services/drizzle": { db: { transaction: async (fn: any) => fn(tx), update: tx.update } },
			"./register": {
				loadPaymentChargeOrder: async () => ({
					adapter: {
						provider: "BRADESCO",
						cancel: async () => {
							calls.push("baixa-query");
							return { status };
						},
					},
					ref: {},
				}),
				synchronizePaymentChargeOrder: async () => {
					calls.push("register-new");
				},
			},
			"./observe": {
				observePaymentCharge: async () => {
					calls.push("observe");
				},
			},
		});
		const run = () =>
			service.runBoletoAction({ organizationId: "org", chargeId: "charge", dueDate: new Date("2030-01-01T12:00:00Z"), reissue: true, authorId: "user" });
		if (status === "CANCELADO") {
			await run();
			assert.deepEqual(calls, ["baixa-query", "observe", "insert-new", "register-new"]);
		} else {
			await assert.rejects(run, { statusCode: 409 });
			assert.deepEqual(calls, ["baixa-query", "observe"]);
		}
	}
});
test("reconciliation queries the bank and refuses manual settlement until charge consumption succeeds", async () => {
	for (const state of ["none", "unconfirmed", "consumed", "paid"]) {
		let consumed = state === "consumed";
		let queries = 0;
		const charge = { id: "charge", integracaoId: "integration", status: state === "paid" ? "PAGA" : "ABERTA" };
		const service = load("lib/payment-charges/reconciliation.ts", {
			"drizzle-orm": orm,
			"@/services/drizzle/schema": { paymentCharges: {}, paymentChargeOrders: {}, integrations: {} },
			"@/services/drizzle": {
				db: {
					query: {
						paymentCharges: { findFirst: async () => (state === "none" ? null : consumed ? { ...charge, status: "CONSUMIDA" } : charge) },
						integrations: { findFirst: async () => ({ tipo: "BRADESCO_COBRANCA" }) },
						paymentChargeOrders: { findFirst: async () => ({ id: "order" }) },
					},
				},
			},
			"./register": {
				synchronizePaymentChargeOrder: async () => {
					queries++;
				},
			},
			"./consume": {
				consumePaidPaymentCharge: async () => {
					consumed = true;
				},
			},
		});
		if (state === "unconfirmed") {
			await assert.rejects(service.reconcileBradescoPaymentCharge("org", "transaction"), { statusCode: 409 });
			assert.equal(queries, 1);
		} else assert.equal(await service.reconcileBradescoPaymentCharge("org", "transaction"), state !== "none");
	}
});
test("manual refund uses the selected organization account and settled SAIDA, atomically with its charge event", async () => {
	for (const validAccount of [false, true]) {
		const writes: any[] = [];
		const tables = {
			financialTransactions: {},
			accountingEntries: {},
			paymentChargeOrders: {},
			paymentChargeEvents: {},
			paymentCharges: {},
			financialAccounts: {},
		};
		const tx = {
			query: {
				financialAccounts: { findFirst: async () => (validAccount ? { id: "bank" } : null) },
				financialTransactions: { findFirst: async () => ({ contaFinanceiraId: "original", metodo: "BOLETO" }) },
				accountingEntries: { findFirst: async () => ({ id: "reversal" }) },
			},
			insert: (table: unknown) => ({
				values: async (data: any) => {
					writes.push({ table, data });
				},
			}),
			update: () => ({ set: () => ({ where: async () => {} }) }),
		};
		const service = load("lib/payment-charges/refund.ts", {
			"drizzle-orm": orm,
			"@/services/drizzle/schema": tables,
			"@/lib/finances/financial-transaction-value": { normalizeFinancialTransactionValue: ({ valor }: any) => ({ valor }) },
			"./create": { loadChargeIntegration: async () => ({ integration: { tipo: "BRADESCO_COBRANCA" } }) },
			"./providers": { getPaymentChargeProvider: () => ({ capabilities: { estorno: false } }) },
			"./paid-order": { findPaidPaymentChargeOrder: async () => ({ id: "principal" }) },
		});
		const run = () =>
			service.recordManualPaymentChargeRefund(
				tx,
				{
					id: "charge",
					organizacaoId: "org",
					transacaoFinanceiraId: "transaction",
					integracaoId: "integration",
					vendaId: "sale",
					valor: 10,
					status: "CONSUMIDA",
				},
				{ cobrancaId: "charge", contaFinanceiraId: "bank", metodo: "PIX", comprovante: "Devolvido via Pix, comprovante 42" },
				"user",
			);
		if (!validAccount) {
			await assert.rejects(run, { statusCode: 400 });
			assert.equal(writes.length, 0);
		} else {
			await run();
			const outflow = writes.find((write) => write.table === tables.financialTransactions).data;
			assert.equal(outflow.tipo, "SAIDA");
			assert.equal(outflow.contaFinanceiraId, "bank");
			assert.equal(outflow.metodo, "PIX");
			assert.ok(outflow.dataEfetivacao);
			assert.equal(outflow.efetivacaoOrigem, "MANUAL");
			assert.equal(writes.at(-1).data.tipo, "DEVOLUCAO_MANUAL");
		}
	}
});
