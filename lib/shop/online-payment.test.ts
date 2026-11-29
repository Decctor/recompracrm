import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { transformSync } from "esbuild";
import { ShopPaymentConfigurationSchema } from "@/schemas/shop";
import { isValidAttendanceTransition, attendanceStatusValues } from "@/lib/sales/sale-processing/attendance";
import { resolvePaymentChargeObservation } from "@/lib/payment-charges/state-machine";

function loadService(path: string, mocks: Record<string, unknown>, extraSource = "") {
	const testModule = { exports: {} as any };
	const require = createRequire(import.meta.url);
	runInNewContext(transformSync(readFileSync(path, "utf8") + extraSource, { loader: "ts", format: "cjs" }).code, {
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

test("online payment accepts active Stripe, Pagar.me and Asaas methods and rejects unsupported providers", async () => {
	for (const tipo of ["STRIPE_CONNECT", "PAGARME", "ASAAS", "BRADESCO_COBRANCA"]) {
		const service = loadService("lib/shop/online-payment.ts", {
			"@/services/drizzle": { db: {} },
			"@/lib/payment-charges/create": { loadChargeIntegration: async () => ({ config: { tipo, cobranca: { metodos: ["CARTAO_CREDITO"] } } }) },
		});
		const online = { ativo: true, integracaoId: "integration", metodos: ["CARTAO_CREDITO"], validadeMinutos: 30 };
		if (tipo === "BRADESCO_COBRANCA") await assert.rejects(service.validateShopOnlinePayment("org", online));
		else {
			assert.equal((await service.validateShopOnlinePayment("org", online)).integracaoId, "integration");
			await assert.rejects(service.validateShopOnlinePayment("org", { ...online, metodos: ["PIX"] }));
		}
	}
});

test("Asaas online payment requires one allowed method per charge", async () => {
	const service = loadService("lib/shop/online-payment.ts", {
		"@/services/drizzle": { db: {} },
		"@/lib/payment-charges/create": {
			loadChargeIntegration: async () => ({ config: { tipo: "ASAAS", cobranca: { metodos: ["PIX", "CARTAO_CREDITO"] } } }),
		},
	});
	await assert.rejects(
		service.validateShopOnlinePayment("org", { ativo: true, integracaoId: "integration", metodos: ["PIX", "CARTAO_CREDITO"], validadeMinutos: 30 }),
	);
});

test("legacy payment JSON remains offline; online validity defaults to thirty minutes", () => {
	assert.equal(ShopPaymentConfigurationSchema.parse({ metodosAceitos: ["PIX"] }).online, null);
	assert.equal(ShopPaymentConfigurationSchema.parse({ online: { ativo: false } }).online?.validadeMinutos, 30);
	assert.equal(ShopPaymentConfigurationSchema.safeParse({ online: { metodos: ["BOLETO"] } }).success, false);
	assert.equal(ShopPaymentConfigurationSchema.safeParse({ online: { validadeMinutos: 0 } }).success, false);
});

test("offline idempotency hashes remain compatible with pre-online checkout requests", () => {
	const service = loadService(
		"app/api/shop/[orgId]/orders/route.ts",
		{
			"next/server": {},
			"@/lib/app-api": { appApiHandler: (value: unknown) => value },
			"@/lib/sales/sale-reward-redemption": { resolveRewardRedemptionLinesInput: () => undefined },
		},
		"\nexport { hashShopOrderPayload };\n",
	);
	const legacy = { idempotencyKey: "request", pagamento: { metodo: "PIX", observacoes: null } };
	const expected = createHash("sha256").update(JSON.stringify(legacy)).digest("hex");
	assert.equal(service.hashShopOrderPayload({ ...legacy, pagamento: { online: false, email: null, ...legacy.pagamento } }), expected);
	assert.notEqual(service.hashShopOrderPayload({ ...legacy, pagamento: { online: true, email: "payer@example.com", ...legacy.pagamento } }), expected);
});

test("awaiting payment is absent from the shared board/sidebar scope and manual transitions", () => {
	const { ACTIVE_ATTENDANCE_STATUSES } = loadService("lib/sales/fulfillment-scope.ts", { "@/services/drizzle/schema": {} });
	assert.equal(ACTIVE_ATTENDANCE_STATUSES.includes("AGUARDANDO_PAGAMENTO"), false);
	for (const status of ["NAO_INICIADO", "EM_PREPARO", "ENTREGUE", "CANCELADO"] as const)
		assert.equal(isValidAttendanceTransition("AGUARDANDO_PAGAMENTO", status), false);
});

test("manual attendance service refuses awaiting orders before any financial or stock write", async () => {
	const service = loadService("lib/sales/sale-processing/process-sale-attendance-status-change.ts", {
		"@/services/drizzle": {
			db: {
				query: { sales: { findFirst: async () => ({ statusVenda: "CONFIRMADA", statusAtendimento: "AGUARDANDO_PAGAMENTO" }) } },
				transaction: () => {
					throw new Error("Unexpected transaction");
				},
			},
		},
	});
	await assert.rejects(
		service.processSaleAttendanceStatusChange({ organization: { id: "org" }, saleId: "sale", authorId: "operator", targetStatus: "NAO_INICIADO" }),
		/aguarda pagamento/,
	);
});

test("concurrent paid shop consumers release and run operational effects once", async () => {
	const charge: any = {
		id: "charge",
		vendaId: "sale",
		origem: "LOJA",
		status: "PAGA",
		metodoPago: "PIX",
		transacaoFinanceiraId: "transaction",
		valor: 10,
		metodosAceitos: ["PIX"],
		versao: 1,
	};
	const sale: any = { id: "sale", statusVenda: "CONFIRMADA", statusAtendimento: "AGUARDANDO_PAGAMENTO" };
	const charges = {},
		sales = {};
	let settlements = 0,
		releases = 0,
		effects = 0;
	const tx = {
		select: () => ({ from: (table: unknown) => ({ where: () => ({ for: async () => [table === sales ? sale : charge] }) }) }),
		update: (table: unknown) => ({
			set: (data: any) => ({
				where: () => ({
					returning: async () => {
						if (table === sales) {
							Object.assign(sale, data);
							releases++;
							return [{ id: sale.id }];
						}
						Object.assign(charge, data);
						return [{ id: charge.id }];
					},
				}),
			}),
		}),
		insert: () => ({ values: async () => {} }),
	};
	const service = loadService("lib/payment-charges/consume.ts", {
		"@/services/drizzle": { db: { ...serialDatabase(tx), query: { paymentCharges: { findFirst: async () => charge } } } },
		"@/services/drizzle/schema": { paymentCharges: charges, sales, paymentChargeEvents: {} },
		"./paid-order": { findPaidPaymentChargeOrder: async () => ({ id: "principal", status: "PAGO", provedorPedidoId: "or_principal" }) },
		"@/lib/finances/settle-sale-pending-transaction": {
			settleSalePendingTransaction: async () => {
				settlements++;
			},
		},
		"@/lib/finances/run-sale-settlement-effects": { runSaleSettlementEffects: async () => {} },
		"@/lib/sales/sale-processing/attendance": { attendanceStatusValues },
		"@/lib/shop/payment-lifecycle": {
			runShopOrderReleaseEffects: async () => {
				effects++;
			},
		},
	});
	await Promise.all([1, 2].map(() => service.consumePaidPaymentCharge({ organizationId: "org", chargeId: "charge" })));
	assert.equal(settlements, 1);
	assert.equal(releases, 1);
	assert.equal(effects, 1);
	assert.equal(sale.statusAtendimento, "NAO_INICIADO");
	assert.equal(charge.status, "CONSUMIDA");
	sale.statusVenda = "CANCELADA";
	await service.consumePaidPaymentCharge({ organizationId: "org", chargeId: "charge" });
	assert.equal(settlements, 1);
	assert.equal(releases, 1);
});

test("expired shop cancellation reverses cashback and coupon once under concurrent retries", async () => {
	const sales = {},
		charges = {};
	const sale: any = {
		id: "sale",
		statusVenda: "CONFIRMADA",
		clienteId: "client",
		cobrancas: [{ id: "charge" }],
		documentosFiscais: [],
		lancamentosContabeis: [],
		movimentacoesEstoque: [],
		observacoes: null,
	};
	let cashbackReversals = 0,
		couponReversals = 0;
	const tx = {
		select: () => ({
			from: (table: unknown) => ({
				where: () => {
					const query = { for: async () => (table === sales ? [sale] : []), orderBy: () => query };
					return query;
				},
			}),
		}),
		query: { couponRedemptions: { findMany: async () => [{ id: "coupon" }] } },
		update: (table: unknown) => ({
			set: (data: any) => ({
				where: async () => {
					if (table === sales) Object.assign(sale, data);
				},
			}),
		}),
	};
	const service = loadService("lib/sales/sale-processing/process-confirmed-sale-cancellation.ts", {
		"@/services/drizzle": {
			db: {
				...serialDatabase(tx),
				query: { sales: { findFirst: async () => sale }, paymentCharges: { findMany: async () => [{ id: "charge", status: "EXPIRADA" }] } },
			},
		},
		"@/services/drizzle/schema": { sales, paymentCharges: charges, paymentAttempts: {}, couponRedemptions: {}, saleItems: {} },
		"@/lib/sales/sale-editability": { saleFiscalDocumentsAllowCancellation: () => true },
		"@/lib/sales-sessions": { resolveCashRefundSession: async () => null },
		"@/lib/payment-attempts": { OPEN_PAYMENT_ATTEMPT_STATUSES: [] },
		"@/lib/sales/sale-processing/attendance": { attendanceStatusValues },
		"@/lib/cashback/reverse-sale-cashback": {
			reverseSaleCashback: async () => {
				cashbackReversals++;
			},
		},
		"@/lib/coupons/redemption": {
			cancelCouponRedemption: async () => {
				couponReversals++;
			},
		},
	});
	const results = await Promise.allSettled(
		[1, 2].map(() =>
			service.processConfirmedSaleCancellation({ organizationId: "org", saleId: "sale", authorId: null, reason: "Pagamento não realizado" }),
		),
	);
	assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
	assert.equal(cashbackReversals, 1);
	assert.equal(couponReversals, 1);
	assert.equal(sale.statusVenda, "CANCELADA");
	assert.equal(sale.statusAtendimento, "CANCELADO");
});

test("expiry cancellation retries after failure and release effects never propagate errors", async () => {
	let calls = 0;
	const service = loadService("lib/shop/payment-lifecycle.ts", {
		"@/services/drizzle/schema": { sales: {}, paymentCharges: {} },
		"@/services/drizzle": {
			db: {
				select: () => ({
					from: () => ({
						innerJoin: () => ({
							where: () => ({ orderBy: () => ({ limit: async () => (calls < 2 ? [{ organizationId: "org", saleId: "sale" }] : []) }) }),
						}),
					}),
				}),
				query: { organizations: { findFirst: async () => ({ id: "org" }) } },
			},
		},
		"@/lib/sales/sale-processing/process-confirmed-sale-cancellation": {
			processConfirmedSaleCancellation: async (input: any) => {
				assert.equal(input.authorId, null);
				assert.equal(input.reason, "Pagamento não realizado");
				if (++calls === 1) throw new Error("transient");
			},
		},
		"@/lib/sales/sale-processing/process-sale-confirmation": {
			processSaleConfirmationPostCommit: async () => {
				throw new Error("effects unavailable");
			},
		},
	});
	assert.equal((await service.cancelExpiredShopOrders()).failed, 1);
	assert.equal((await service.cancelExpiredShopOrders()).failed, 0);
	assert.equal((await service.cancelExpiredShopOrders()).processed, 0);
	await service.runShopOrderReleaseEffects({ organizationId: "org", saleId: "sale" });
});

test("a payment observed after expiry is excess and cannot resurrect the order", () => {
	const resolution = resolvePaymentChargeObservation({
		status: "EXPIRADA",
		valor: 10,
		metodosAceitos: ["PIX"],
		observation: {
			versao: 1,
			status: "PAGO",
			provedorStatus: "paid",
			provedorPedidoId: "or_late",
			valorPago: 10,
			metodo: "PIX",
			parcelas: 1,
			dataPagamento: new Date().toISOString(),
			artefatos: null,
		},
	});
	assert.deepEqual(resolution, { kind: "CONFLICT", pagamentoExcedente: true });
});
