import assert from "node:assert/strict";
import test from "node:test";
import {
	bankDottedDate,
	bankNumericDate,
	bankPercentage,
	bankText,
	hybridCents,
	splitDocument,
	negotiationParts,
	parseBankDate,
	isBradescoMaintenance,
	certificateWarning,
	bradescoPollingDate,
	BRADESCO_PATHS,
} from "./contracts";
import {
	barcodeFromLine,
	buildBradescoDueDateChange,
	buildBradescoQuery,
	buildBradescoRegistration,
	buildBradescoWebhookRegistration,
	buildBradescoWriteOff,
	mapBradescoQuery,
	mapBradescoRegistration,
} from "./mapping";
import { BradescoCobrancaIntegrationConfigSchema } from "@/schemas/integrations";
import { encryptIntegrationSecret } from "@/lib/integrations/secrets";
import { createBradescoClient, BradescoRequestError, isBradescoTitleNotFound } from "./client";
import { readBradescoErrorBody } from "./errors";
import { buildBradescoAdapter } from "@/lib/payment-charges/providers/bradesco";
import { resolvePaymentChargeObservation } from "@/lib/payment-charges/state-machine";
import { boletoBarcodePath } from "@/lib/payment-charges/i25";
import type { TRegisterChargeOrderInput } from "@/lib/payment-charges/providers/types";

// Fixtures follow the manual 1.0.6 examples (negotiation 3861 / 0041000, CNPJ 68.542.653/1018-38).
const secret = { versao: 1 as const, cifra: "fixture" };
const config = BradescoCobrancaIntegrationConfigSchema.parse({
	tipo: "BRADESCO_COBRANCA",
	ambiente: "SANDBOX",
	clientId: "client",
	clientSecret: secret,
	certificado: secret,
	certificadoValidade: "2030-01-01T00:00:00Z",
	agencia: "3861",
	conta: "41000",
	carteira: "09",
	negociacao: "386100000000041000",
	documentoBeneficiario: "68542653101838",
	chavePix: "pix",
	contaFinanceiraId: "bank",
	cobranca: {
		prazoVencimentoDias: 7,
		diasLimitePagamentoAposVencimento: 30,
		juros: { tipo: "MENSAL", percentual: 1 },
		multaPercentual: 2,
		diasAposVencimentoParaEncargos: 0,
		instrucoes: "Não receber após prazo",
		tarifaPorBoleto: 2.5,
	},
});
const input: TRegisterChargeOrderInput = {
	integracaoId: "integration",
	registroId: "order",
	numeroProvedor: 46576895814,
	provedorPedidoId: null,
	configuracao: config,
	cobrancaId: "charge",
	valor: 50,
	moeda: "BRL",
	metodosAceitos: ["BOLETO", "PIX"],
	parcelasMaximas: 1,
	divisao: null,
	dataVencimento: new Date("2026-12-05T12:00:00Z"),
	dataExpiracao: null,
	pagador: {
		versao: 1,
		nome: "José da Silva",
		documento: "45886591893",
		email: "jose@example.com",
		telefone: "+55 (43) 91234-5678",
		endereco: { logradouro: "Rua Silva", numero: "330 A", bairro: "Centro", cidade: "Arapongas", uf: "pr", cep: "13560049" },
	},
};
const line = "23793.86101 94657.689587 14004.100005 1 99270000005000";
// Registration return, trimmed from the manual's example.
const registration = {
	statusHttp: 200,
	ctitloCobrCdent: 46576895814,
	codStatus10: 1,
	status10: "A VENCER/VENCIDO",
	dataVencto10: "05.12.2026",
	codBarras10: "",
	linhaDig10: line,
	iconcPgtoSpi: "20240902237093861004100046576895814",
	wqrcdPdraoMercd: "00020101021226930014BR.GOV.BCB.PIX2571qrpix-h.bradesco.com.br/qr/v2/cobv/4de4",
	nomeSacado10: "JOSE DA SILVA",
};
// Query return, trimmed from the manual's example: no nosso número, no txid, EBCDIC codBarras.
const query = {
	codMensagem: "CBTT0000",
	codStatus: 1,
	codBarras: "<NWnnwnNnWwWwnnNWnnnWwnNWnnn>",
	dataVencto: "05/12/2026",
	dataVenctoBol: "05/12/2026",
	linhaDig: line,
	mensagem: "OPERAÇÃO REALIZADA COM SUCESSO",
	semvQrcode: "00020101021226930014BR...",
	vlrPagto: 0,
	dtPagto: 0,
};
const notFound = () => new BradescoRequestError(400, "CBTT0552", "TITULO INEXISTENTE PARA O CONTRATO INFORMADO");

test("formatters follow the hybrid layout: cents, five decimals, dotted dates and document split", () => {
	assert.equal(hybridCents(2), 200);
	assert.equal(hybridCents(0.29), 29);
	assert.throws(() => hybridCents(NaN));
	assert.throws(() => bankPercentage(-1));
	assert.throws(() => bankPercentage(100));
	assert.equal(bankPercentage(2), "2.00000");
	assert.equal(bankDottedDate(input.dataVencimento!), "05.12.2026");
	// 01h UTC is still the previous day in São Paulo.
	assert.equal(bankDottedDate(new Date("2026-12-06T01:00:00Z")), "05.12.2026");
	assert.equal(bankNumericDate(input.dataVencimento!), 5122026);
	assert.deepEqual(splitDocument("458.865.918-93"), { raiz: "458865918", filial: "0", digito: "93" });
	assert.deepEqual(splitDocument("68.542.653/1018-38"), { raiz: "68542653", filial: "1018", digito: "38" });
	assert.throws(() => splitDocument("123"));
	assert.equal(bankText("São João! / 12", 10), "SAO JOAO 1");
	assert.equal(parseBankDate("05/12/2026"), "2026-12-05T12:00:00.000Z");
	assert.equal(parseBankDate("05.12.2026"), "2026-12-05T12:00:00.000Z");
	assert.equal(parseBankDate("05122026"), "2026-12-05T12:00:00.000Z");
	assert.equal(parseBankDate(0), null);
	assert.equal(parseBankDate(""), null);
	assert.equal(parseBankDate("31/02/2026"), null);
});
test("negotiation keeps the agency: 18 digits AAAA0000000CCCCCCC become AAAACCCCCCC", () => {
	assert.equal(negotiationParts("386100000000041000").contaProduto, 38610041000);
	assert.throws(() => negotiationParts("123456789012345678"), /7 zeros/);
	assert.deepEqual(buildBradescoQuery(config, 974439324), {
		cpfCnpjUsuario: 68542653,
		filialCnpjUsuario: 1018,
		controleCpfCnpjUsuario: 38,
		idProduto: 9,
		contaProduto: 38610041000,
		nomePersonalizado: "",
		nossoNumero: 974439324,
		seqTitulo: 0,
		status: 0,
	});
	assert.deepEqual(buildBradescoWriteOff(config, 42360000024), {
		cpfCnpj: { cpfCnpj: 68542653, filial: 1018, controle: 38 },
		produto: 9,
		negociacao: 38610041000,
		nossoNumero: 42360000024,
		sequencia: 0,
		codigoBaixa: 57,
	});
	assert.throws(() => buildBradescoQuery({ ...config, documentoBeneficiario: undefined }, 1), /beneficiário/);
});
test("registration body uses the manual's field names, fixed values and string encoding", () => {
	const body = buildBradescoRegistration(input, new Date("2026-11-28T15:00:00Z"));
	assert.equal(body.ctitloCobrCdent, "46576895814");
	assert.equal(body.codUsuario, "APISERVIC");
	assert.equal(body.registrarTitulo, "1");
	assert.equal(body.tipoAcesso, "2");
	assert.equal(body.codigoBanco, "237");
	assert.equal(body.nroCpfCnpjBenef, "68542653");
	assert.equal(body.filCpfCnpjBenef, "1018");
	assert.equal(body.digCpfCnpjBenef, "38");
	assert.equal(body.cidtfdProdCobr, "09");
	assert.equal(body.cnegocCobr, "386100000000041000");
	assert.equal(body.demisTitloCobr, "28.11.2026");
	assert.equal(body.dvctoTitloCobr, "05.12.2026");
	assert.equal(body.vnmnalTitloCobr, "5000");
	assert.equal(body.cindcdEconmMoeda, "6");
	assert.equal(body.cformaEmisPplta, "02");
	assert.equal(body.fase, "1");
	assert.equal(body.cindcdCobrMisto, "S");
	assert.equal(body.ialiasAdsaoCta, "", "the Pix key comes from the negotiation");
	assert.equal(body.ptxJuroVcto, "1.00000");
	assert.equal(body.pmultaAplicVcto, "2.00000");
	assert.equal(body.vdiaJuroMora, "0", "percentage and value are never sent together");
	assert.equal(body.qdiaInicJuro, "1", "minimum 1, no N+1");
	assert.equal(body.qdiaInicMulta, "1");
	assert.equal(body.qtdDecurPrz, "30");
	assert.equal(body.isacdoTitloCobr, "JOSE DA SILVA");
	assert.equal(body.elogdrSacdoTitlo, "RUA SILVA");
	assert.equal(body.enroLogdrSacdo, "330");
	assert.equal(body.ccepSacdoTitlo, "13560");
	assert.equal(body.ccomplCepSacdo, "049");
	assert.equal(body.csglUfSacdo, "PR");
	assert.equal(body.indCpfCnpjSacdo, "1");
	assert.equal(body.nroCpfCnpjSacdo, "00045886591893");
	assert.equal(body.cdddFoneSacdo, "43");
	assert.equal(body.cfoneSacdoTitlo, "912345678");
	assert.ok(Object.values(body).every((value) => typeof value === "string"));
	const daily = buildBradescoRegistration(
		{
			...input,
			configuracao: {
				...config,
				cobranca: { ...config.cobranca, juros: { tipo: "DIARIO", percentual: 0.1 }, multaPercentual: 0, diasAposVencimentoParaEncargos: 3 },
			},
		},
		new Date("2026-11-28T15:00:00Z"),
	);
	assert.equal(daily.ptxJuroVcto, "3.00000");
	assert.equal(daily.qdiaInicJuro, "3");
	assert.equal(daily.qdiaInicMulta, "0", "no penalty, no start day");
	assert.throws(() => buildBradescoRegistration({ ...input, pagador: { ...input.pagador!, endereco: null } }));
});
test("due-date change and webhook registration follow their layouts", () => {
	const body = buildBradescoDueDateChange(config, 35594134219, new Date("2025-01-15T12:00:00Z"), 6.55);
	assert.equal(body.codUsuario, "OPENAPI");
	assert.equal(body.vnmnalTitloCobr, 655);
	assert.deepEqual(body.chave, { cnpjCpf: 68542653, filial: 1018, controle: "38", idprod: 9, ctaprod: 38610041000, nossoNumero: "35594134219" });
	assert.equal(body.dadosTitulo.dataVencimento, 15012025);
	assert.equal(body.dadosTitulo.dataEmissao, 0);
	assert.deepEqual(buildBradescoWebhookRegistration(config, "https://example.test/w", "I"), {
		documento: { cpfCnpj: "68542653", filial: "1018", controle: "38" },
		versaoLayout: "1",
		tipoCadastro: "I",
		utilizaWebhook: "S",
		urlEnvio: "https://example.test/w",
		tipoAviso: "1",
	});
	assert.notEqual(BRADESCO_PATHS.SANDBOX.alter, BRADESCO_PATHS.PRODUCAO.alter);
});
test("registration and query responses map to the same observation; codBarras is ignored", () => {
	const registered = mapBradescoRegistration(registration, input.numeroProvedor, 50);
	assert.equal(registered.status, "REGISTRADO");
	assert.equal(registered.dataVencimento, "2026-12-05T12:00:00.000Z");
	assert.equal(registered.artefatos?.pixTxid, registration.iconcPgtoSpi);
	assert.equal(registered.artefatos?.linhaDigitavel, line);
	assert.equal(registered.artefatos?.codigoBarras, barcodeFromLine(line));
	assert.ok(boletoBarcodePath(registered.artefatos!.codigoBarras!)?.path.startsWith("M10"));
	assert.equal("nomeSacado10" in registered, false);
	assert.throws(() => mapBradescoRegistration(registration, 43));
	const queried = mapBradescoQuery(query, input.numeroProvedor, 50);
	assert.equal(queried.status, "REGISTRADO");
	assert.equal(queried.artefatos?.codigoBarras, barcodeFromLine(line));
	assert.equal(queried.artefatos?.pixCopiaECola, query.semvQrcode);
	assert.equal(queried.artefatos?.pixTxid, undefined);
	assert.equal(queried.dataVencimento, "2026-12-05T12:00:00.000Z");
	assert.throws(
		() => mapBradescoQuery({ ...query, codMensagem: "CBTT0552", mensagem: "TITULO INEXISTENTE PARA O CONTRATO INFORMADO" }, 1),
		(error) => isBradescoTitleNotFound(error),
	);
});
test("status table: paid allowlist, 51 is Pix, 57 cancelled, 53 lapsed, unknown write-offs need a human", () => {
	for (const code of [13, 51, 61, 62]) {
		const result = mapBradescoQuery({ ...query, codStatus: code }, 42);
		assert.equal(result.status, "PAGO");
		assert.equal(result.metodo, code === 51 ? "PIX" : "BOLETO");
		assert.equal(result.valorPago, null);
		assert.equal(result.dataPagamento, null);
		assert.deepEqual(resolvePaymentChargeObservation({ status: "ABERTA", valor: 2, metodosAceitos: ["BOLETO", "PIX"], observation: result }), {
			kind: "TRANSITION",
			nextStatus: "INCERTA",
		});
	}
	const nominal = mapBradescoQuery({ ...query, codStatus: 51 }, 42, 2);
	assert.equal(nominal.valorPago, 2);
	assert.deepEqual(resolvePaymentChargeObservation({ status: "ABERTA", valor: 2, metodosAceitos: ["BOLETO", "PIX"], observation: nominal }), {
		kind: "TRANSITION",
		nextStatus: "PAGA",
	});
	assert.equal(mapBradescoQuery({ ...query, codStatus: 57 }, 42).status, "CANCELADO");
	assert.equal(mapBradescoQuery({ ...query, codStatus: 53 }, 42).status, "EXPIRADO");
	for (const code of [1, 2, 11, 31, 99]) assert.equal(mapBradescoQuery({ ...query, codStatus: code }, 42).status, "REGISTRADO");
	for (const code of [52, 65, 68, 69, 98]) assert.throws(() => mapBradescoQuery({ ...query, codStatus: code }, 42), /conferência manual/);
	assert.throws(() => mapBradescoQuery({ ...query, codStatus: undefined }, 42));
});
test("error envelopes: only CBTT0552 means not found; business refusals are definitive, outages are not", () => {
	assert.deepEqual(readBradescoErrorBody({ codMensagem: "CBTT0552", mensagem: "TÍTULO INEXISTENTE PARA O CONTRATO INFORMADO" }), {
		code: "CBTT0552",
		message: "TITULO INEXISTENTE PARA O CONTRATO INFORMADO",
	});
	assert.equal(readBradescoErrorBody({ status: 412, causa: "CBTT0942 - CPF/CNPJ DO SACADOR AVALISTA INVALIDO" }).code, "CBTT0942");
	assert.equal(readBradescoErrorBody({ listaErros: [{ codigoErro: "CBCA0226", descricaoErro: "CLIENTE JA CADASTRADO" }] }).code, "CBCA0226");
	assert.equal(readBradescoErrorBody({ statusHttp: 400, errorMessage: "Titulo ja cadastrado" }).message, "Titulo ja cadastrado");
	assert.equal(isBradescoTitleNotFound(new BradescoRequestError(404, "CBTT0552")), true);
	assert.equal(isBradescoTitleNotFound(new BradescoRequestError(400, null, "TITULO INEXISTENTE PARA O CONTRATO INFORMADO")), true);
	assert.equal(isBradescoTitleNotFound(new BradescoRequestError(404)), false, "a bare 404 is a gateway, not the title");
	assert.equal(isBradescoTitleNotFound(new BradescoRequestError(500, "CBTT0552")), false);
	assert.equal(new BradescoRequestError(400, null, "CEP invalido").definitive, true);
	assert.equal(new BradescoRequestError(400, null, "Servico indisponivel no momento. Tente novamente mais tarde.").definitive, false);
	assert.equal(new BradescoRequestError(400, "CBTT9100", "ERRO DE ACESSO DB2").definitive, false);
	assert.equal(new BradescoRequestError(503).definitive, false);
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
function fakeClient(overrides: Partial<ReturnType<typeof createBradescoClient>>): ReturnType<typeof createBradescoClient> {
	return {
		validateCredentials: async () => "token",
		query: async () => query,
		register: async () => registration,
		cancel: async () => ({}),
		alter: async () => ({}),
		registerWebhook: async () => ({}),
		...overrides,
	};
}
test("registration queries first and asks the bank again after any failed submission", async () => {
	for (const scenario of ["new", "existing", "timeout", "duplicate", "refused", "ambiguous"]) {
		const calls: string[] = [];
		let queries = 0;
		const adapter = buildBradescoAdapter(() =>
			fakeClient({
				query: async (body: any) => {
					calls.push("query");
					queries++;
					assert.equal(body.nossoNumero, 46576895814);
					if (scenario === "ambiguous") throw new BradescoRequestError(500);
					if (scenario === "existing") return query;
					if (queries === 1 || scenario === "refused") throw notFound();
					return query;
				},
				register: async (body: any) => {
					calls.push("register");
					assert.equal(body.ctitloCobrCdent, "46576895814");
					if (scenario === "new") return registration;
					if (scenario === "timeout") throw new Error("timeout");
					throw new BradescoRequestError(400, null, scenario === "duplicate" ? "Titulo ja cadastrado" : "CEP invalido");
				},
			}),
		);
		if (scenario === "ambiguous") {
			await assert.rejects(adapter.register(input));
			assert.deepEqual(calls, ["query"]);
		} else if (scenario === "refused") {
			await assert.rejects(adapter.register(input), (error) => error instanceof BradescoRequestError && error.definitive);
			assert.deepEqual(calls, ["query", "register", "query"]);
		} else {
			const result = await adapter.register(input);
			assert.equal(result.provedorPedidoId, "46576895814");
			assert.deepEqual(calls, scenario === "existing" ? ["query"] : scenario === "new" ? ["query", "register"] : ["query", "register", "query"]);
			if (scenario === "new") assert.equal(result.artefatos?.pixTxid, registration.iconcPgtoSpi);
		}
	}
	const lookup = buildBradescoAdapter(() => fakeClient({ query: async () => Promise.reject(notFound()) }));
	assert.equal(await lookup.lookup(input), null);
	const gateway = buildBradescoAdapter(() => fakeClient({ query: async () => Promise.reject(new BradescoRequestError(404)) }));
	await assert.rejects(gateway.lookup(input));
});
test("baixa and alteration never mutate a title whose authenticated query reports payment", async () => {
	let mutations = 0;
	const adapter = buildBradescoAdapter(() =>
		fakeClient({
			query: async () => ({ ...query, codStatus: 51 }),
			register: async () => {
				mutations++;
			},
			cancel: async () => {
				mutations++;
			},
			alter: async () => {
				mutations++;
			},
		}),
	);
	assert.equal((await adapter.cancel(input)).status, "PAGO");
	assert.equal((await adapter.changeDueDate!(input, input.dataVencimento!)).status, "PAGO");
	assert.equal(mutations, 0);
});
test("baixa sends code 57 and trusts only the follow-up query", async () => {
	let queries = 0;
	let writeOff: any;
	const adapter = buildBradescoAdapter(() =>
		fakeClient({
			query: async () => ({ ...query, codStatus: queries++ === 0 ? 1 : 57 }),
			cancel: async (body) => {
				writeOff = body;
				return { status: 200, mensagem: "CBTT0532 - SOLICITACAO DE BAIXA EFETUADA", dados: { status: 57, statusAnterior: 1 } };
			},
		}),
	);
	assert.equal((await adapter.cancel(input)).status, "CANCELADO");
	assert.equal(writeOff.codigoBaixa, 57);
	assert.equal(writeOff.negociacao, 38610041000);
});
test("alteration uses the persisted txid and reports the date the query echoes", async () => {
	let alteration: { body: any; txid: string } | undefined;
	let queries = 0;
	const adapter = buildBradescoAdapter(() =>
		fakeClient({
			query: async () => {
				queries++;
				return { ...query, dataVencto: queries > 1 ? "06/12/2026" : "05/12/2026" };
			},
			alter: async (body, txid) => {
				alteration = { body, txid };
				return { codigo: "CBTT0445", mensagem: "ALTERACAO EFETUADA" };
			},
		}),
	);
	const result = await adapter.changeDueDate!({ ...input, artefatos: { versao: 1, pixTxid: "persisted-txid" } }, new Date("2026-12-06T12:00:00Z"));
	assert.equal(queries, 2);
	assert.equal(alteration?.txid, "persisted-txid");
	assert.equal(alteration?.body.dadosTitulo.dataVencimento, 6122026);
	assert.equal(alteration?.body.chave.nossoNumero, "46576895814");
	assert.equal(result.dataVencimento, "2026-12-06T12:00:00.000Z");
	await assert.rejects(adapter.changeDueDate!(input, new Date("2026-12-06T12:00:00Z")), /Txid/);
});
test("mTLS transport caches tokens, routes per environment, parses bank errors and makes no network call", async (t) => {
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
	const urls: string[] = [];
	const client = createBradescoClient(
		encrypted,
		async (url, options) => {
			urls.push(url);
			assert.ok(url.startsWith("https://openapisandbox.prebanco.com.br/"));
			assert.ok(options.agent);
			if (url.endsWith("/token")) {
				tokenCalls++;
				assert.equal(new URLSearchParams(options.body).get("client_secret"), "secret");
				return { status: 200, data: { access_token: "token", expires_in: 3600 } };
			}
			assert.equal(options.headers.Authorization, "Bearer token");
			if (url.endsWith("/alterar")) assert.equal(options.headers.txId, "txid");
			if (url.endsWith("/consultar"))
				return { status: 400, data: { codMensagem: "CBTT0552", mensagem: "TITULO INEXISTENTE PARA O CONTRATO INFORMADO" } };
			return { status: 200, data: {} };
		},
		() => new Date("2026-11-28T12:00:00Z"),
	);
	await assert.rejects(client.query({}), (error) => isBradescoTitleNotFound(error));
	await client.alter({}, "txid");
	await client.registerWebhook({});
	assert.equal(tokenCalls, 1);
	assert.ok(urls.some((url) => url.endsWith("/boleto/cobranca-altera/v1/alterar")));
	assert.ok(urls.some((url) => url.endsWith("/boleto/cobranca-webhook/v1/cadastrar")));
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
	const productionUrls: string[] = [];
	const production = createBradescoClient(
		{ ...encrypted, ambiente: "PRODUCAO", clientId: "production" },
		async (url) => {
			productionUrls.push(url);
			return url.endsWith("/token") ? { status: 200, data: { access_token: "token", expires_in: 3600 } } : { status: 200, data: {} };
		},
		() => new Date("2026-11-28T12:00:00Z"),
	);
	await production.alter({}, "txid");
	await production.registerWebhook({});
	assert.deepEqual(productionUrls, [
		"https://openapi.bradesco.com.br/auth/server-mtls/v2/token",
		"https://openapi.bradesco.com.br/boleto-hibrido/cobranca-alteracao/v1/alteraBoletoConsulta",
		"https://openapi.bradesco.com.br/boleto/cobranca-webhook/v1/executar",
	]);
});
