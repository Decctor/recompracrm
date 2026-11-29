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
test("expired local Stripe checkout re-fetches an issued async boleto without canceling or replacing", async () => {
	const charge = { id: "charge", status: "ABERTA", dataExpiracao: null, integracaoId: "integration" };
	const order = { id: "order", cobrancaId: "charge", status: "REGISTRADO", dataExpiracao: new Date(0), cobranca: charge };
	let reads = 0,
		observations = 0;
	const tx = {
		select: () => ({ from: () => ({ where: () => ({ for: async () => [charge] }) }) }),
		query: { paymentChargeOrders: { findFirst: async () => order } },
	};
	const service = loadService("lib/payment-charges/register.ts", {
		"@/services/drizzle": { db: { transaction: (run: any) => run(tx), query: tx.query } },
		"@/services/drizzle/schema": { paymentCharges: {}, paymentChargeOrders: {}, paymentChargeEvents: {} },
		"./create": {
			loadChargeIntegration: async () => ({ integration: { tipo: "STRIPE_CONNECT", id: "integration" }, config: { tipo: "STRIPE_CONNECT" } }),
		},
		"./providers": {
			getPaymentChargeProvider: () => ({
				lookup: async () => {
					reads++;
					return { status: "REGISTRADO", dataExpiracao: null, artefatos: { urlPagamento: "https://payments.stripe.com/voucher/test" } };
				},
			}),
		},
		"./observe": {
			observePaymentCharge: async () => {
				observations++;
			},
		},
	});
	const result = await service.registerPaymentCharge({ organizationId: "org", chargeId: "charge" });
	assert.equal(result.url, "https://payments.stripe.com/voucher/test");
	assert.equal(reads, 1);
	assert.equal(observations, 1);
});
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

class TestProviderError extends Error {
	constructor(
		message: string,
		public readonly definitive: boolean,
	) {
		super(message);
	}
}
function loadRegister({ order, adapter, updates, events, observed }: { order: any; adapter: any; updates: any[]; events: any[]; observed: any[] }) {
	const tx = {
		select: () => ({ from: () => ({ where: () => ({ for: async () => [{ id: order.cobrancaId, status: "ABERTA" }] }) }) }),
		update: () => ({
			set: (data: any) => ({
				where: () => {
					updates.push(data);
					const result: any = Promise.resolve([]);
					result.returning = async () => [{ id: order.id }];
					return result;
				},
			}),
		}),
		insert: () => ({ values: async (data: unknown) => events.push(data) }),
	};
	const noop = () => null;
	return loadService("lib/payment-charges/register.ts", {
		"drizzle-orm": { and: noop, eq: noop, inArray: noop, isNull: noop, lt: noop, or: noop, sql: noop },
		"@/services/drizzle": { db: { ...serialDatabase(tx), update: tx.update, query: { paymentChargeOrders: { findFirst: async () => order } } } },
		"@/services/drizzle/schema": { paymentCharges: {}, paymentChargeOrders: {}, paymentChargeEvents: {} },
		"./create": { loadChargeIntegration: async () => ({ integration: { id: "integration", tipo: "PAGARME" }, config: { tipo: "PAGARME" } }) },
		"./providers": { getPaymentChargeProvider: () => adapter },
		"./observe": { observePaymentCharge: async (input: unknown) => observed.push(input) },
		"./providers/errors": { PaymentChargeProviderError: TestProviderError },
		"./tokens": { buildPaymentChargePublicUrl: () => "https://example.test/pagamento/token" },
		"@/lib/integrations/bradesco/contracts": { bradescoPollingDate: () => new Date() },
	});
}
const pendingOrder = {
	id: "order",
	cobrancaId: "charge",
	status: "PENDENTE_REGISTRO",
	numeroProvedor: 7,
	provedorPedidoId: null,
	valor: 10,
	tentativasSincronizacao: 0,
	cobranca: { moeda: "BRL" },
};
test("non-idempotent provider writes reserve durable markers before external mutation", async () => {
	for (const operation of ["REGISTRO", "ESTORNO"] as const) {
		const updates: any[] = [];
		const service = loadRegister({ order: { ...pendingOrder }, adapter: {}, updates, events: [], observed: [] });
		const { ref } = await service.loadPaymentChargeOrder("org", "order");
		await ref.reserveMutation(operation);
		assert.ok(updates[0][operation === "REGISTRO" ? "registroEnviadoEm" : "estornoEnviadoEm"] instanceof Date);
	}
});
const observationOf = (status: string) =>
	PaymentChargeObservationSchema.parse({
		versao: 1,
		status,
		provedorStatus: status.toLowerCase(),
		provedorPedidoId: "or_remote",
		valorPago: status === "PAGO" ? 10 : null,
		metodo: status === "PAGO" ? "PIX" : null,
		parcelas: null,
		dataPagamento: null,
		artefatos: null,
	});
function refusingAdapter(lookup: () => Promise<unknown>, calls: string[]) {
	return {
		lookup: async () => {
			calls.push("lookup");
			return lookup();
		},
		register: async () => {
			throw new Error("closing must never register");
		},
		cancel: async (ref: any) => {
			calls.push(`cancel:${ref.provedorPedidoId}`);
			return observationOf("CANCELADO");
		},
	};
}
test("closing a registration the provider never received closes it locally without registering", async () => {
	const updates: any[] = [];
	const events: any[] = [];
	const observed: any[] = [];
	const calls: string[] = [];
	const service = loadRegister({ order: { ...pendingOrder }, adapter: refusingAdapter(async () => null, calls), updates, events, observed });
	assert.equal(await service.closePaymentChargeOrder("org", "order", "CANCELAMENTO"), "CANCELADO");
	assert.deepEqual(calls, ["lookup"]);
	assert.equal(updates[0].status, "CANCELADO");
	assert.equal(events[0].tipo, "REGISTRO_DESCARTADO");
	assert.equal(observed.length, 0);
});
test("closing a pending registration the provider did receive cancels that provider order", async () => {
	const calls: string[] = [];
	const observed: any[] = [];
	const service = loadRegister({
		order: { ...pendingOrder },
		adapter: refusingAdapter(async () => observationOf("REGISTRADO"), calls),
		updates: [],
		events: [],
		observed,
	});
	assert.equal(await service.closePaymentChargeOrder("org", "order", "CANCELAMENTO"), "CANCELADO");
	assert.deepEqual(calls, ["lookup", "cancel:or_remote"]);
	assert.equal(observed.length, 2);
});
test("closing a pending registration that was already paid stops before cancelling", async () => {
	const calls: string[] = [];
	const service = loadRegister({
		order: { ...pendingOrder },
		adapter: refusingAdapter(async () => observationOf("PAGO"), calls),
		updates: [],
		events: [],
		observed: [],
	});
	assert.equal(await service.closePaymentChargeOrder("org", "order", "CANCELAMENTO"), "PAGO");
	assert.deepEqual(calls, ["lookup"]);
});
test("a refund the provider refuses for good stops retrying and asks for a person", async () => {
	const updates: any[] = [];
	const service = loadRegister({
		order: { ...pendingOrder, status: "ESTORNO_SOLICITADO" },
		adapter: {
			capabilities: { estorno: true },
			fetch: async () => observationOf("PAGO"),
			refund: async () => {
				throw new TestProviderError("Estorno requer conciliação do pagamento no portal Pagar.me.", true);
			},
		},
		updates,
		events: [],
		observed: [],
	});
	await assert.rejects(service.synchronizePaymentChargeOrder("org", "order"));
	assert.equal(updates.at(-1).erroCodigo, "ESTORNO_FALHOU");
	assert.equal(updates.at(-1).proximaSincronizacaoEm, null);
});
test("a refund that keeps failing transiently gives up after the attempt budget", async () => {
	const updates: any[] = [];
	const failing = (attempts: number) =>
		loadRegister({
			order: { ...pendingOrder, status: "ESTORNO_SOLICITADO", tentativasSincronizacao: attempts },
			adapter: {
				capabilities: { estorno: true },
				fetch: async () => {
					throw new Error("timeout");
				},
			},
			updates,
			events: [],
			observed: [],
		});
	await assert.rejects(failing(0).synchronizePaymentChargeOrder("org", "order"));
	assert.equal(updates.at(-1).erroCodigo, "ESTORNO_PENDENTE");
	assert.ok(updates.at(-1).proximaSincronizacaoEm instanceof Date);
	await assert.rejects(failing(11).synchronizePaymentChargeOrder("org", "order"));
	assert.equal(updates.at(-1).erroCodigo, "ESTORNO_FALHOU");
	assert.equal(updates.at(-1).proximaSincronizacaoEm, null);
});

function loadCancel({ charge, events, close }: { charge: any; events: any[]; close: () => Promise<string> }) {
	const tx = {
		select: () => ({ from: () => ({ where: () => ({ for: async () => [charge] }) }) }),
		query: {
			paymentChargeOrders: { findFirst: async () => ({ id: "order", status: "REGISTRADO", bloqueadoEm: null }) },
			paymentChargeEvents: { findFirst: async () => events.find((event) => event.tipo === "CANCELAMENTO_SOLICITADO") },
		},
		update: () => ({
			set: (data: any) => ({
				where: async () => {
					if (data.status) Object.assign(charge, data);
				},
			}),
		}),
		insert: () => ({ values: async (data: unknown) => events.push(data) }),
	};
	const noop = () => null;
	return loadService("lib/payment-charges/cancel.ts", {
		"drizzle-orm": { and: noop, eq: noop, inArray: noop, sql: noop },
		"@/services/drizzle": { db: { ...serialDatabase(tx), update: tx.update } },
		"@/services/drizzle/schema": { paymentCharges: {}, paymentChargeOrders: {}, paymentChargeEvents: {} },
		"./register": { closePaymentChargeOrder: close },
	});
}
test("a cancellation the provider fails to confirm is finished by the cron as CANCELADA, with its author", async () => {
	const charge = { id: "charge", status: "ABERTA", dataExpiracao: null };
	const events: any[] = [];
	let fail = true;
	const close = async () => {
		if (fail) throw new Error("timeout");
		return "CANCELADO";
	};
	await assert.rejects(loadCancel({ charge, events, close }).cancelPaymentCharge({ organizationId: "org", chargeId: "charge", authorId: "user" }));
	assert.equal(charge.status, "ABERTA");
	assert.equal(events[0].tipo, "CANCELAMENTO_SOLICITADO");
	fail = false;
	await loadCancel({ charge, events, close }).cancelPaymentCharge({ organizationId: "org", chargeId: "charge", authorId: null, expired: true });
	assert.equal(charge.status, "CANCELADA");
	assert.equal(events.at(-1).tipo, "CANCELADA");
	assert.equal(events.at(-1).usuarioId, "user");
	assert.equal(events.filter((event) => event.tipo === "CANCELAMENTO_SOLICITADO").length, 1);
});
test("natural expiry without a cancellation request still ends EXPIRADA", async () => {
	const charge = { id: "charge", status: "ABERTA", dataExpiracao: new Date(Date.now() - 1000) };
	const events: any[] = [];
	await loadCancel({ charge, events, close: async () => "CANCELADO" }).cancelPaymentCharge({
		organizationId: "org",
		chargeId: "charge",
		authorId: null,
		expired: true,
	});
	assert.equal(charge.status, "EXPIRADA");
	assert.deepEqual(
		events.map((event) => event.tipo),
		["EXPIRADA"],
	);
});
test("missing fees are asked again less often as the payment ages and stop after a week", () => {
	const { resolveFeesRetry } = loadService("lib/payment-charges/fees.ts", {});
	const now = new Date("2026-11-28T12:00:00Z");
	const at = (ms: number) => resolveFeesRetry(new Date(now.getTime() - ms), now).nextAt;
	assert.equal(at(60_000).getTime() - now.getTime(), 5 * 60_000);
	assert.equal(at(4 * 3_600_000).getTime() - now.getTime(), 3_600_000);
	assert.equal(at(3 * 86_400_000).getTime() - now.getTime(), 6 * 3_600_000);
	assert.equal(at(8 * 86_400_000), null);
});
test("a shop payment for an order already cancelled goes to conciliation instead of retrying forever", async () => {
	const charge = {
		id: "charge",
		organizacaoId: "org",
		vendaId: "sale",
		origem: "LOJA",
		status: "PAGA",
		versao: 1,
		transacaoFinanceiraId: "t",
		metodoPago: "PIX",
	};
	const events: any[] = [];
	const rows = [[{ id: "sale", statusVenda: "CANCELADA" }], [charge]];
	let settled = false;
	const tx = {
		select: () => ({ from: () => ({ where: () => ({ for: async () => rows.shift() }) }) }),
		update: () => ({ set: (data: any) => ({ where: async () => Object.assign(charge, data) }) }),
		insert: () => ({ values: async (data: unknown) => events.push(data) }),
	};
	const service = loadService("lib/payment-charges/consume.ts", {
		"@/services/drizzle": { db: { ...serialDatabase(tx), query: { paymentCharges: { findFirst: async () => charge } } } },
		"@/services/drizzle/schema": { paymentCharges: {}, paymentChargeEvents: {}, sales: {} },
		"@/lib/finances/settle-sale-pending-transaction": {
			settleSalePendingTransaction: async () => {
				settled = true;
			},
		},
		"@/lib/finances/run-sale-settlement-effects": {
			runSaleSettlementEffects: async () => {
				settled = true;
			},
		},
		"@/lib/shop/payment-lifecycle": { runShopOrderReleaseEffects: async () => undefined },
		"@/lib/sales/sale-processing/attendance": { attendanceStatusValues: () => ({}) },
	});
	const result = await service.consumePaidPaymentCharge({ organizationId: "org", chargeId: "charge" });
	assert.equal(result.conciliation, true);
	assert.equal(charge.status, "INCERTA");
	assert.equal(events[0].tipo, "PAGAMENTO_APOS_CANCELAMENTO");
	assert.equal(settled, false);
});
