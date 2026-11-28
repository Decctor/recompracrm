import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import test from "node:test";
import { ensureFirstPartyFinancialAccount, FIRST_PARTY_ACCOUNT_KEYS } from "@/lib/finances/first-party-accounts";
import { resolveAccountingDefaultAccountIdsAgainstChart } from "@/lib/finances/resolve-accounting-default-accounts";
import { getDefaultAccountChartCodeByKey } from "@/config/onboarding";

function loadService(path: string, mocks: Record<string, unknown>) {
	const testModule = { exports: {} as any };
	const require = createRequire(import.meta.url);
	runInNewContext(transformSync(readFileSync(path, "utf8"), { loader: "ts", format: "cjs" }).code, {
		module: testModule,
		exports: testModule.exports,
		Date,
		Map,
		Set,
		require: (id: string) => (id in mocks ? mocks[id] : id.startsWith("@/") ? {} : require(id)),
	});
	return testModule.exports;
}
test("manual settlement refuses live remote charges before any write", async () => {
	for (const status of ["ABERTA", "PAGA", "INCERTA"]) {
		let written = false;
		const tx = {
			select: () => ({ from: () => ({ where: () => ({ for: async () => [] }) }) }),
			query: {
				financialTransactions: { findFirst: async () => ({ id: "tx", metodo: "PIX" }) },
				paymentAttempts: { findFirst: async () => null },
				paymentCharges: { findFirst: async () => ({ id: "charge", status }) },
			},
			update: () => {
				written = true;
				throw new Error("unexpected write");
			},
		};
		const { effectFinancialTransactionCore } = loadService("lib/finances/effect-financial-transaction.ts", {
			"./run-sale-settlement-effects": {},
			"@/services/drizzle": { db: { transaction: async (fn: any) => fn(tx) } },
			"@/services/drizzle/schema": { financialTransactions: {} },
		});
		await assert.rejects(effectFinancialTransactionCore({ transactionId: "tx", orgId: "org", authorId: "user" }), /cobrança remota/);
		assert.equal(written, false);
	}
});
test("sale cancellation final gate cancels open charges without active orders and keeps unsupported refunds blocked", async () => {
	for (const status of ["ABERTA", "PAGA", "INCERTA", "CONSUMIDA"]) {
		for (const activeOrder of [false, true]) {
			const chargeTable = {};
			const eventsTable = {};
			const updates: any[] = [];
			const events: any[] = [];
			const tx: any = {
				select: () => ({
					from: (table: any) => ({
						where: () => ({
							for: async () => [{ statusVenda: "CONFIRMADA" }],
							orderBy: () => ({ for: async () => (table === chargeTable ? [{ id: "charge", status }] : []) }),
						}),
					}),
				}),
				query: {
					paymentChargeOrders: { findFirst: async () => (activeOrder ? { id: "order" } : null) },
					couponRedemptions: { findMany: async () => [] },
				},
				update: (table: any) => ({
					set: (data: any) => ({
						where: async () => {
							if (table === chargeTable) updates.push(data);
						},
					}),
				}),
				insert: (table: any) => ({
					values: async (data: any) => {
						if (table === eventsTable) events.push(data);
					},
				}),
			};
			const { processConfirmedSaleCancellation } = loadService("lib/sales/sale-processing/process-confirmed-sale-cancellation.ts", {
				"@/services/drizzle": {
					db: {
						query: {
							paymentCharges: { findMany: async () => [] },
							sales: {
								findFirst: async () => ({
									statusVenda: "CONFIRMADA",
									cobrancas: [{ id: "charge" }],
									documentosFiscais: [],
									lancamentosContabeis: [],
									movimentacoesEstoque: [],
								}),
							},
						},
						transaction: async (fn: any) => fn(tx),
					},
				},
				"@/services/drizzle/schema": {
					paymentCharges: chargeTable,
					paymentChargeEvents: eventsTable,
					paymentChargeOrders: {},
					paymentAttempts: {},
					sales: {},
					saleItems: {},
					couponRedemptions: {},
				},
				"@/lib/sales/sale-editability": { saleFiscalDocumentsAllowCancellation: () => true },
				"@/lib/sales-sessions": { resolveCashRefundSession: async () => null },
				"@/lib/sales/sale-processing/attendance": { attendanceStatusValues: () => ({}) },
				"@/lib/payment-attempts": { OPEN_PAYMENT_ATTEMPT_STATUSES: [] },
				"@/lib/payment-charges/create": { loadChargeIntegration: async () => ({ integration: { tipo: "BRADESCO_COBRANCA" } }) },
				"@/lib/payment-charges/providers": { getPaymentChargeProvider: () => ({ capabilities: { estorno: false } }) },
				"@/lib/payment-charges/refund": {
					recordRefundRequestInTransaction: async () => {
						throw Object.assign(new Error("Estorno integrado não disponível."), { statusCode: 409 });
					},
				},
			});
			const run = () => processConfirmedSaleCancellation({ organizationId: "org", saleId: "sale", authorId: null, reason: "expired" });
			if (status === "ABERTA" && !activeOrder) {
				await run();
				assert.equal(updates[0].status, "CANCELADA");
				assert.equal(events[0].origem, "SISTEMA");
				assert.equal(events[0].usuarioId, null);
			} else {
				await assert.rejects(run, { statusCode: 409 });
				assert.equal(updates.length, 0);
			}
		}
	}
});
test("Pagar.me clearing is keyed per integration and preserves iFood behavior", async () => {
	for (const key of [FIRST_PARTY_ACCOUNT_KEYS.IFOOD, FIRST_PARTY_ACCOUNT_KEYS.PAGARME("integration-1")]) {
		const inserted: any[] = [];
		const tx: any = {
			query: { financialAccounts: { findFirst: async () => null } },
			insert: () => ({
				values: (data: any) => {
					inserted.push(data);
					return { onConflictDoNothing: () => ({ returning: async () => [{ id: "account" }] }) };
				},
			}),
		};
		await ensureFirstPartyFinancialAccount(tx, { organizationId: "org", key, alias: "Loja Centro" });
		assert.equal(inserted[0].nome, key === "IFOOD" ? "iFood" : "Pagar.me — Loja Centro");
		assert.equal(inserted[0].tipo, "CARTEIRA_DIGITAL");
		assert.equal(inserted[0].chaveSistema, key);
	}
});
test("old organizations resolve charge fee accounting defaults against seed codes", () => {
	const result = resolveAccountingDefaultAccountIdsAgainstChart({
		defaults: undefined,
		kind: "taxasCobranca",
		accountIdByCode: new Map([
			[getDefaultAccountChartCodeByKey("despesas_financeiras")!, "expense"],
			[getDefaultAccountChartCodeByKey("contas_receber")!, "receivable"],
		]),
	});
	assert.equal(result.debitAccountId, "expense");
	assert.equal(result.creditAccountId, "receivable");
});
