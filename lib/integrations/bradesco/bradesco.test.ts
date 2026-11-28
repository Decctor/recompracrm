import assert from "node:assert/strict";
import test from "node:test";
import {
	bankDate,
	bankPercentage,
	bankText,
	hybridCents,
	splitDocument,
	negotiationForQuery,
	isBradescoMaintenance,
	certificateWarning,
	bradescoPollingDate,
} from "./contracts";
import { barcodeFromLine, buildBradescoRegistration, mapBradescoTitle } from "./mapping";
import { BradescoCobrancaIntegrationConfigSchema } from "@/schemas/integrations";
import { encryptIntegrationSecret } from "@/lib/integrations/secrets";
import { createBradescoClient, BradescoRequestError } from "./client";
import { buildBradescoAdapter } from "@/lib/payment-charges/providers/bradesco";
import { resolvePaymentChargeObservation } from "@/lib/payment-charges/state-machine";
import { boletoBarcodePath } from "@/lib/payment-charges/i25";
import type { TRegisterChargeOrderInput } from "@/lib/payment-charges/providers/types";

const secret = { versao: 1 as const, cifra: "fixture" };
const config = BradescoCobrancaIntegrationConfigSchema.parse({
	tipo: "BRADESCO_COBRANCA",
	ambiente: "SANDBOX",
	clientId: "client",
	clientSecret: secret,
	certificado: secret,
	certificadoValidade: "2030-01-01T00:00:00Z",
	agencia: "1",
	conta: "2",
	carteira: "3",
	negociacao: "123456789012345678",
	chavePix: "pix",
	contaFinanceiraId: "bank",
	cobranca: {
		prazoVencimentoDias: 7,
		diasLimitePagamentoAposVencimento: 30,
		juros: { tipo: "NENHUM", percentual: 0 },
		multaPercentual: 2,
		diasAposVencimentoParaEncargos: 2,
		instrucoes: "Não receber após prazo",
		tarifaPorBoleto: 2.5,
	},
});
const input: TRegisterChargeOrderInput = {
	integracaoId: "integration",
	registroId: "order",
	numeroProvedor: 42,
	provedorPedidoId: null,
	configuracao: config,
	cobrancaId: "charge",
	valor: 2,
	moeda: "BRL",
	metodosAceitos: ["BOLETO", "PIX"],
	parcelasMaximas: 1,
	divisao: null,
	dataVencimento: new Date("2026-12-05T12:00:00Z"),
	dataExpiracao: null,
	pagador: {
		versao: 1,
		nome: "José",
		documento: "12345678901",
		email: null,
		telefone: null,
		endereco: { logradouro: "Rua A", numero: "1", bairro: "Centro", cidade: "São Paulo", uf: "SP", cep: "12345678" },
	},
};
const title = {
	ctitloCobrCdent: "00042",
	codigoSituacao: 1,
	wqrcdPdraoMercd: "pix-EMV",
	iconcPgtoSpi: "x".repeat(35),
	linhaDigitavel: "23793.38128 60000.000003 00000.000009 1 00000000000200",
	raw: { cpf: "private" },
};

test("hybrid formatters preserve cents, five decimals, document split and bank text limits", () => {
	assert.equal(hybridCents(2), 200);
	assert.equal(hybridCents(0.29), 29);
	assert.throws(() => hybridCents(NaN));
	assert.throws(() => bankPercentage(-1));
	assert.equal(bankPercentage(2), "2.00000");
	assert.equal(bankDate(input.dataVencimento!), "05122026");
	assert.deepEqual(splitDocument("123.456.789-01"), { raiz: "123456789", filial: "0000", digito: "01" });
	assert.deepEqual(splitDocument("12.345.678/0001-90"), { raiz: "12345678", filial: "0001", digito: "90" });
	assert.throws(() => splitDocument("123"));
	assert.equal(bankText("São João! / 12", 10), "Sao Joao 1");
	assert.equal(negotiationForQuery(config.negociacao), "89012345678");
	const body = buildBradescoRegistration(input);
	assert.equal(body.valorNominal, 200);
	assert.equal(body.percentualMulta, "2.00000");
	assert.equal(body.diasEncargos, 3);
	assert.equal(body.valorDesconto, 0);
});
test("maintenance guard uses São Paulo midnight through 03h, and due-window polling is bounded", () => {
	assert.equal(isBradescoMaintenance(new Date("2026-11-28T02:59:59Z")), false);
	assert.equal(isBradescoMaintenance(new Date("2026-11-28T03:00:00Z")), true);
	assert.equal(isBradescoMaintenance(new Date("2026-11-28T05:59:59Z")), true);
	assert.equal(isBradescoMaintenance(new Date("2026-11-28T06:00:00Z")), false);
	const now = new Date("2026-11-28T12:00:00Z");
	assert.equal(bradescoPollingDate(now, now).getTime() - now.getTime(), 900_000);
	assert.equal(bradescoPollingDate(null, now).getTime() - now.getTime(), 3_600_000);
	assert.match(certificateWarning("2026-11-29", now)!, /1 dias/);
	assert.equal(certificateWarning("2027-11-29", now), null);
});
test("status allowlist distinguishes Pix and boleto, uses only the local principal and never invents payment dates", () => {
	for (const code of [13, 51, 61, 62]) {
		const result = mapBradescoTitle({ ...title, codigoSituacao: code }, 42);
		assert.equal(result.status, "PAGO");
		assert.equal(result.metodo, code === 51 ? "PIX" : "BOLETO");
		assert.equal(result.valorPago, null);
		assert.equal(result.dataPagamento, null);
		assert.equal("raw" in result, false);
		assert.deepEqual(resolvePaymentChargeObservation({ status: "ABERTA", valor: 2, metodosAceitos: ["BOLETO", "PIX"], observation: result }), {
			kind: "TRANSITION",
			nextStatus: "INCERTA",
		});
	}
	assert.equal(mapBradescoTitle({ ...title, codigoSituacao: 57 }, 42).status, "CANCELADO");
	assert.equal(mapBradescoTitle({ ...title, codigoSituacao: 999 }, 42).status, "PENDENTE_REGISTRO");
	assert.throws(() => mapBradescoTitle(title, 43));
	assert.equal(barcodeFromLine(title.linhaDigitavel).length, 44);
	assert.ok(boletoBarcodePath(barcodeFromLine(title.linhaDigitavel))?.path.startsWith("M10"));
	assert.equal(boletoBarcodePath("123"), null);
	const nominal = mapBradescoTitle({ ...title, codigoSituacao: 51 }, 42, false, 2);
	assert.equal(nominal.valorPago, 2);
	assert.deepEqual(resolvePaymentChargeObservation({ status: "ABERTA", valor: 2, metodosAceitos: ["BOLETO", "PIX"], observation: nominal }), {
		kind: "TRANSITION",
		nextStatus: "PAGA",
	});
});
test("registration queries first; timeout and duplicate 69 query again without changing nosso número", async () => {
	for (const scenario of ["existing", "timeout", "69", "ambiguous"]) {
		const calls: string[] = [];
		let queries = 0;
		const client: ReturnType<typeof createBradescoClient> = {
			validateCredentials: async () => "token",
			query: async () => {
				calls.push("query");
				queries++;
				if (scenario === "ambiguous") throw new BradescoRequestError(500);
				if (queries === 1 && scenario !== "existing") throw new BradescoRequestError(404);
				return title;
			},
			register: async (body: any) => {
				calls.push("register");
				assert.equal(body.nossoNumero, "42");
				throw scenario === "69" ? new BradescoRequestError(422, "69") : new Error("timeout");
			},
			cancel: async () => ({}),
			alter: async () => ({}),
		};
		const adapter = buildBradescoAdapter(() => client);
		if (scenario === "ambiguous") {
			await assert.rejects(adapter.register(input));
			assert.deepEqual(calls, ["query"]);
		} else {
			assert.equal((await adapter.register(input)).provedorPedidoId, "42");
			assert.deepEqual(calls, scenario === "existing" ? ["query"] : ["query", "register", "query"]);
		}
	}
});
test("baixa and alteration never mutate a title whose authenticated query reports payment", async () => {
	let mutations = 0;
	const adapter = buildBradescoAdapter(() => ({
		validateCredentials: async () => "token",
		query: async () => ({ ...title, codigoSituacao: 51 }),
		register: async () => {
			mutations++;
		},
		cancel: async () => {
			mutations++;
		},
		alter: async () => {
			mutations++;
		},
	}));
	assert.equal((await adapter.cancel(input)).status, "PAGO");
	assert.equal((await adapter.changeDueDate!(input, input.dataVencimento!)).status, "PAGO");
	assert.equal(mutations, 0);
});

test("alteration uses persisted txid when query omits artifacts and requires authenticated confirmation", async () => {
	let alteration: { body: any; txid: string } | undefined;
	let queries = 0;
	const adapter = buildBradescoAdapter(() => ({
		validateCredentials: async () => "token",
		query: async () => {
			queries++;
			return { ctitloCobrCdent: "42", codigoSituacao: 1, ...(queries > 1 ? { dataVencimento: "06122026" } : {}) };
		},
		register: async () => ({}),
		cancel: async () => ({}),
		alter: async (body, txid) => {
			alteration = { body, txid };
			return {};
		},
	}));
	const result = await adapter.changeDueDate!({ ...input, artefatos: { versao: 1, pixTxid: "persisted-txid" } }, new Date("2026-12-06T12:00:00Z"));
	assert.equal(queries, 2);
	assert.equal(alteration?.txid, "persisted-txid");
	assert.equal(alteration?.body.dataVencimento, "06122026");
	assert.equal(result.dataVencimento, "2026-12-06T12:00:00.000Z");
	assert.equal(result.artefatos?.pixTxid, undefined);
});
test("mTLS token transport fixture caches tokens, redacts provider errors and makes no network call", async (t) => {
	const previous = process.env.INTEGRATION_SECRETS_KEY;
	process.env.INTEGRATION_SECRETS_KEY = Buffer.alloc(32, 9).toString("base64");
	t.after(() => {
		if (previous === undefined) delete process.env.INTEGRATION_SECRETS_KEY;
		else process.env.INTEGRATION_SECRETS_KEY = previous;
	});
	const encrypted = {
		...config,
		clientSecret: encryptIntegrationSecret("secret"),
		certificado: encryptIntegrationSecret("fixture-pfx"),
		certificadoSenha: encryptIntegrationSecret("password"),
	};
	let tokenCalls = 0;
	let queryCalls = 0;
	const client = createBradescoClient(
		encrypted,
		async (url, options) => {
			assert.ok(url.startsWith("https://openapisandbox.prebanco.com.br/"));
			assert.ok(options.agent);
			if (url.endsWith("/token")) {
				tokenCalls++;
				assert.equal(new URLSearchParams(options.body).get("client_secret"), "secret");
				return { status: 200, data: { access_token: "token", expires_in: 3600 } };
			}
			queryCalls++;
			assert.equal(options.headers.Authorization, "Bearer token");
			return { status: 200, data: title };
		},
		() => new Date("2026-11-28T12:00:00Z"),
	);
	await client.query({});
	await client.query({});
	assert.equal(tokenCalls, 1);
	assert.equal(queryCalls, 2);
	let calls = 0;
	const maintenance = createBradescoClient(
		encrypted,
		async () => {
			calls++;
			return { status: 200, data: {} };
		},
		() => new Date("2026-11-28T04:00:00Z"),
	);
	await assert.rejects(maintenance.query({}), /manutenção/);
	assert.equal(calls, 0);
	const production = createBradescoClient(
		{ ...encrypted, ambiente: "PRODUCAO" },
		async () => {
			calls++;
			return { status: 200, data: {} };
		},
		() => new Date("2026-11-28T12:00:00Z"),
	);
	await assert.rejects(production.query({}), /homologação/);
	assert.equal(calls, 0);
});
