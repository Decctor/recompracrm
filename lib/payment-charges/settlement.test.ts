import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { transformSync } from "esbuild";
import test from "node:test";

function loadService(path: string, mocks: Record<string, unknown>) {
	const testModule = { exports: {} as any };
	runInNewContext(transformSync(readFileSync(path, "utf8"), { loader: "ts", format: "cjs" }).code, {
		module: testModule,
		exports: testModule.exports,
		Date,
		console: { error() {} },
		require: (id: string) => {
			if (!(id in mocks)) throw new Error(`Unexpected dependency: ${id}`);
			return mocks[id];
		},
	});
	return testModule.exports;
}
function settlementHarness(overrides = {}) {
	const transaction = {
		id: "tx",
		valor: 10,
		metodo: "A_DEFINIR",
		dataEfetivacao: null,
		tentativaPagamentoId: null,
		cobrancaId: null,
		dataCancelamento: null,
		provedorStatus: null,
		...overrides,
	};
	let writes = 0;
	const tx = {
		select: () => ({ from: () => ({ where: () => ({ for: async () => [transaction] }) }) }),
		update: () => ({
			set: (data: any) => ({
				where: async () => {
					Object.assign(transaction, data);
					writes++;
				},
			}),
		}),
	};
	const service = loadService("lib/finances/settle-sale-pending-transaction.ts", {
		"@/services/drizzle/schema": { financialTransactions: {} },
		"drizzle-orm": { and() {}, eq() {} },
	});
	const settle = (executor = { cobrancaId: "charge" }) =>
		service.settleSalePendingTransaction({
			tx,
			organizationId: "org",
			transactionId: "tx",
			expected: { valor: 10, metodos: ["PIX", "BOLETO"] },
			settlement: { metodo: "PIX", provedorReferencia: "order", autorId: null },
			executor,
		});
	return { transaction, settle, writes: () => writes };
}
test("shared settlement stamps one executor, resolves A_DEFINIR, and repeated consumption is idempotent", async () => {
	const h = settlementHarness();
	await h.settle();
	assert.equal(h.transaction.metodo, "PIX");
	assert.equal(h.transaction.cobrancaId, "charge");
	assert.equal(h.transaction.tentativaPagamentoId, null);
	assert.equal(h.transaction.provedorStatus, "APROVADO");
	await h.settle();
	assert.equal(h.writes(), 1);
	await assert.rejects(
		h.settle({ tentativaPagamentoId: "terminal" } as any),
		(error: any) => error.status === 409 && error.code === "INVALID_TRANSITION",
	);
});
test("cancelled, externally settled or altered transactions cannot consume", async () => {
	for (const overrides of [
		{ dataCancelamento: new Date() },
		{ provedorStatus: "CANCELADO" },
		{ dataEfetivacao: new Date() },
		{ tentativaPagamentoId: "terminal" },
		{ valor: 11 },
		{ metodo: "DINHEIRO" },
	]) {
		const h = settlementHarness(overrides);
		await assert.rejects(h.settle());
		assert.equal(h.writes(), 0);
	}
});
test("hybrid boleto may settle via PIX while preserving its fixed transaction method", async () => {
	const h = settlementHarness({ metodo: "BOLETO" });
	await h.settle();
	assert.equal(h.transaction.metodo, "BOLETO");
});
test("post-commit failures never throw and do not skip the other effect", async () => {
	let fiscalCalls = 0;
	const { runSaleSettlementEffects } = loadService("lib/finances/run-sale-settlement-effects.ts", {
		"@/lib/sales/sale-processing": {
			processSaleCashbackAccumulationIfEligible: async () => {
				throw new Error("cashback failed");
			},
			processSaleAutomaticFiscalEmissionIfEligible: async () => {
				fiscalCalls++;
				throw new Error("fiscal failed");
			},
		},
		"@/services/drizzle": { db: { query: { organizations: { findFirst: async () => ({ id: "org" }) } } } },
		"@/services/drizzle/schema": { organizations: {} },
		"drizzle-orm": { eq() {} },
	});
	await runSaleSettlementEffects({ organizationId: "org", saleId: "sale" });
	assert.equal(fiscalCalls, 1);
});
