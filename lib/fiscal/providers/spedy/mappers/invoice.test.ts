import assert from "node:assert/strict";
import test from "node:test";
import type { TFiscalSaleContext } from "@/lib/fiscal/types";
import type { TFiscalDocument } from "@/services/drizzle/schema";
import { mapSaleContextToSpedyInvoicePayload, resolveReceiverAddressNumber } from "./invoice";

test("envia o frete da loja nos itens e mantem pagamentos iguais ao total da NFC-e", () => {
	const context = {
		venda: {
			integracaoMetadados: null,
			rascunhoMetadados: { shop: { entrega: { taxa: 7 } } },
			entregaModalidade: "ENTREGA",
			acrescimosTotal: 7,
			itens: [
				{
					produtoId: "gelato",
					quantidade: 1,
					valorVendaUnitario: 28,
					valorVendaTotalBruto: 28,
					valorTotalDesconto: 0,
					metadados: { nome: "Gelato" },
				},
				{
					produtoId: "recompensa",
					quantidade: 1,
					valorVendaUnitario: 17,
					valorVendaTotalBruto: 17,
					valorTotalDesconto: 17,
					metadados: { nome: "Recompensa" },
				},
			],
		},
		organizacao: {
			id: "org",
			fiscalConfiguracao: {
				ambiente: "PRODUCAO",
				regimeTributario: 1,
				endereco: { uf: "MG" },
			},
		},
		serie: { serie: "3", proximoNumero: 97 },
		operacao: {
			tipoDocumento: "NFCE",
			finalidade: "NORMAL",
			presencaConsumidor: "OPERACAO_PRESENCIAL",
			consumidorFinal: true,
			cfopPadrao: "5102",
			naturezaOperacao: "Venda de mercadorias",
		},
		perfisProdutos: [
			{
				produtoId: "gelato",
				grupoTributarioId: "grupo",
				origemMercadoria: "NACIONAL",
				ncm: "21050010",
				cest: null,
				cfopPadrao: "5102",
				unidadeComercial: "UN",
			},
			{
				produtoId: "recompensa",
				grupoTributarioId: "grupo",
				origemMercadoria: "NACIONAL",
				ncm: "19053100",
				cest: null,
				cfopPadrao: "5102",
				unidadeComercial: "UN",
			},
		],
		gruposTributarios: [
			{
				id: "grupo",
				csosn: "102",
				aliquotaIcms: 0,
				percentualReducaoBc: 0,
				modalidadeBc: 3,
				percentualCreditoSn: null,
				temSubstituicaoTributaria: false,
				mvaSt: null,
				aliquotaIcmsSt: null,
				aliquotaInternaDestino: null,
				percentualReducaoBcSt: null,
				aliquotaFcp: 0,
				aliquotaFcpSt: 0,
				cstPis: "49",
				aliquotaPis: 0,
				cstCofins: "49",
				aliquotaCofins: 0,
				regras: [],
			},
		],
		ibptRates: [],
		destinatarioSnapshot: { nome: "Leonardo 🧸", cpfCnpj: "12345678909" },
		pagamentos: [{ metodo: "CARTAO_CREDITO", valor: 35 }],
	} as unknown as TFiscalSaleContext;
	const document = {
		tipo: "NFCE",
		referencia: "VENDA:test",
		numero: "96",
		tentativasEnvio: 1,
		chaveAcessoReferencia: null,
	} as unknown as TFiscalDocument;

	const payload = mapSaleContextToSpedyInvoicePayload(context, document) as {
		receiver: { name?: string };
		items: { freightAmount?: number }[];
		total: { invoiceAmount: number; freightAmount: number };
		payments: { amount: number }[];
	};

	assert.equal(payload.receiver.name, "Leonardo");
	assert.deepEqual(
		payload.items.map((item) => item.freightAmount ?? 0),
		[7, 0],
	);
	assert.equal(payload.total.freightAmount, 7);
	assert.equal(payload.total.invoiceAmount, 35);
	assert.equal(
		payload.payments.reduce((sum, payment) => sum + payment.amount, 0),
		35,
	);
});

test("desconto geral da venda entra como vDesc e a nota fecha com os pagamentos (rejeicao 865)", () => {
	// Regressao da venda 9f785668 (Congelatte): item de R$ 33, desconto geral de R$ 20 no
	// cabecalho, pagamento liquido de R$ 13. Sem o rateio do desconto, a nota saia por R$ 33
	// com pagamentos de R$ 13 — rejeicao SEFAZ 865.
	const context = {
		venda: {
			integracaoMetadados: null,
			rascunhoMetadados: { descontoGeral: 20, troco: 20 },
			entregaModalidade: "PRESENCIAL",
			valorTotal: 13,
			descontosTotal: 20,
			acrescimosTotal: 0,
			itens: [
				{
					produtoId: "petit-gateau",
					quantidade: 1,
					valorVendaUnitario: 33,
					valorVendaTotalBruto: 33,
					valorTotalDesconto: 0,
					metadados: { nome: "Petit Gateau" },
				},
			],
		},
		organizacao: {
			id: "org",
			fiscalConfiguracao: {
				ambiente: "PRODUCAO",
				regimeTributario: 1,
				endereco: { uf: "MG" },
			},
		},
		serie: { serie: "3", proximoNumero: 1187 },
		operacao: {
			tipoDocumento: "NFCE",
			finalidade: "NORMAL",
			presencaConsumidor: "OPERACAO_PRESENCIAL",
			consumidorFinal: true,
			cfopPadrao: "5102",
			naturezaOperacao: "Venda de mercadorias",
		},
		perfisProdutos: [
			{
				produtoId: "petit-gateau",
				grupoTributarioId: "grupo",
				origemMercadoria: "NACIONAL",
				ncm: "21050010",
				cest: null,
				cfopPadrao: "5102",
				unidadeComercial: "UN",
			},
		],
		gruposTributarios: [
			{
				id: "grupo",
				csosn: "102",
				aliquotaIcms: 0,
				percentualReducaoBc: 0,
				modalidadeBc: 3,
				percentualCreditoSn: null,
				temSubstituicaoTributaria: false,
				mvaSt: null,
				aliquotaIcmsSt: null,
				aliquotaInternaDestino: null,
				percentualReducaoBcSt: null,
				aliquotaFcp: 0,
				aliquotaFcpSt: 0,
				cstPis: "49",
				aliquotaPis: 0,
				cstCofins: "49",
				aliquotaCofins: 0,
				regras: [],
			},
		],
		ibptRates: [],
		destinatarioSnapshot: { nome: "Cliente", cpfCnpj: "12345678909" },
		pagamentos: [{ metodo: "CARTAO_CREDITO", valor: 13 }],
	} as unknown as TFiscalSaleContext;
	const document = {
		tipo: "NFCE",
		referencia: "VENDA:desconto-geral",
		numero: "1187",
		tentativasEnvio: 1,
		chaveAcessoReferencia: null,
	} as unknown as TFiscalDocument;

	const payload = mapSaleContextToSpedyInvoicePayload(context, document) as {
		items: { totalAmount: number; discountAmount?: number }[];
		total: { invoiceAmount: number; productAmount: number; discountAmount: number };
		payments: { amount: number }[];
	};

	assert.deepEqual(
		payload.items.map((item) => item.discountAmount ?? 0),
		[20],
	);
	assert.equal(payload.total.productAmount, 33);
	assert.equal(payload.total.discountAmount, 20);
	assert.equal(payload.total.invoiceAmount, 13);
	assert.equal(
		payload.payments.reduce((sum, payment) => sum + payment.amount, 0),
		13,
	);
});

test("acrescimo geral da venda entra como vOutro e a nota fecha com os pagamentos (rejeicao 866)", () => {
	// Regressao das vendas da Congelatte de 03/10: o acrescimo geral do PDV nao chegava a nota,
	// que saia pelos itens com um Pix maior que o total — rejeicao SEFAZ 866. Dois itens para
	// conferir que o rateio do vOutro fecha centavo a centavo com o total.
	const context = {
		venda: {
			integracaoMetadados: null,
			rascunhoMetadados: {},
			entregaModalidade: "PRESENCIAL",
			valorTotal: 55,
			descontosTotal: null,
			acrescimosTotal: 10,
			itens: [
				{
					produtoId: "gelato-80",
					quantidade: 1,
					valorVendaUnitario: 17,
					valorVendaTotalBruto: 17,
					valorTotalDesconto: 0,
					metadados: { nome: "Gelato 80ml" },
				},
				{
					produtoId: "gelato-180",
					quantidade: 1,
					valorVendaUnitario: 28,
					valorVendaTotalBruto: 28,
					valorTotalDesconto: 0,
					metadados: { nome: "Gelato 180ml" },
				},
			],
		},
		organizacao: {
			id: "org",
			fiscalConfiguracao: {
				ambiente: "PRODUCAO",
				regimeTributario: 1,
				endereco: { uf: "MG" },
			},
		},
		serie: { serie: "3", proximoNumero: 3878 },
		operacao: {
			tipoDocumento: "NFCE",
			finalidade: "NORMAL",
			presencaConsumidor: "OPERACAO_PRESENCIAL",
			consumidorFinal: true,
			cfopPadrao: "5102",
			naturezaOperacao: "Venda de mercadorias",
		},
		perfisProdutos: ["gelato-80", "gelato-180"].map((produtoId) => ({
			produtoId,
			grupoTributarioId: "grupo",
			origemMercadoria: "NACIONAL",
			ncm: "21050010",
			cest: null,
			cfopPadrao: "5102",
			unidadeComercial: "UN",
		})),
		gruposTributarios: [
			{
				id: "grupo",
				csosn: "102",
				aliquotaIcms: 0,
				percentualReducaoBc: 0,
				modalidadeBc: 3,
				percentualCreditoSn: null,
				temSubstituicaoTributaria: false,
				mvaSt: null,
				aliquotaIcmsSt: null,
				aliquotaInternaDestino: null,
				percentualReducaoBcSt: null,
				aliquotaFcp: 0,
				aliquotaFcpSt: 0,
				cstPis: "49",
				aliquotaPis: 0,
				cstCofins: "49",
				aliquotaCofins: 0,
				regras: [],
			},
		],
		ibptRates: [],
		destinatarioSnapshot: null,
		pagamentos: [{ metodo: "PIX", valor: 55 }],
	} as unknown as TFiscalSaleContext;
	const document = {
		tipo: "NFCE",
		referencia: "VENDA:acrescimo-geral",
		numero: "3878",
		tentativasEnvio: 1,
		chaveAcessoReferencia: null,
	} as unknown as TFiscalDocument;

	const payload = mapSaleContextToSpedyInvoicePayload(context, document) as {
		items: { othersAmount?: number; freightAmount?: number }[];
		total: { invoiceAmount: number; productAmount: number; othersAmount: number; freightAmount: number };
		payments: { amount: number }[];
	};

	assert.deepEqual(
		payload.items.map((item) => item.othersAmount ?? 0),
		[3.78, 6.22],
	);
	assert.deepEqual(
		payload.items.map((item) => item.freightAmount ?? 0),
		[0, 0],
	);
	assert.equal(payload.total.productAmount, 45);
	assert.equal(payload.total.othersAmount, 10);
	assert.equal(payload.total.freightAmount, 0);
	assert.equal(payload.total.invoiceAmount, 55);
	assert.equal(
		payload.payments.reduce((sum, payment) => sum + payment.amount, 0),
		55,
	);
});

// Contexto minimo de NFC-e da Congelatte, parametrizado pela presenca e pelo destinatario.
function buildDeliveryContext({
	presencaConsumidor,
	destinatarioSnapshot,
}: {
	presencaConsumidor: string;
	destinatarioSnapshot: Record<string, unknown>;
}) {
	return {
		venda: {
			integracaoMetadados: null,
			rascunhoMetadados: { shop: { entrega: { taxa: 7 } } },
			entregaModalidade: "ENTREGA",
			valorTotal: 35,
			acrescimosTotal: 7,
			itens: [
				{
					produtoId: "gelato",
					quantidade: 1,
					valorVendaUnitario: 28,
					valorVendaTotalBruto: 28,
					valorTotalDesconto: 0,
					metadados: { nome: "Gelato" },
				},
			],
		},
		organizacao: {
			id: "org",
			fiscalConfiguracao: {
				ambiente: "PRODUCAO",
				regimeTributario: 1,
				cpfCnpj: "53.825.696/0001-51",
				nomeRazaoSocial: "CONGELATTE GELATERIA LTDA",
				inscricaoEstadual: "ISENTO",
				emailFiscal: "fiscal@congelatte.com.br",
				telefoneFiscal: "(34) 99999-0000",
				endereco: {
					logradouro: "Avenida Treze  ",
					numero: "500",
					complemento: null,
					bairro: "Centro ",
					cidade: "ITUIUTABA",
					uf: "MG",
					cep: "38300-000",
				},
			},
		},
		serie: { serie: "3", proximoNumero: 1611 },
		operacao: {
			tipoDocumento: "NFCE",
			finalidade: "NORMAL",
			presencaConsumidor,
			consumidorFinal: true,
			cfopPadrao: "5102",
			naturezaOperacao: "Venda de mercadorias",
		},
		perfisProdutos: [
			{
				produtoId: "gelato",
				grupoTributarioId: "grupo",
				origemMercadoria: "NACIONAL",
				ncm: "21050010",
				cest: null,
				cfopPadrao: "5102",
				unidadeComercial: "UN",
			},
		],
		gruposTributarios: [
			{
				id: "grupo",
				csosn: "102",
				aliquotaIcms: 0,
				percentualReducaoBc: 0,
				modalidadeBc: 3,
				percentualCreditoSn: null,
				temSubstituicaoTributaria: false,
				mvaSt: null,
				aliquotaIcmsSt: null,
				aliquotaInternaDestino: null,
				percentualReducaoBcSt: null,
				aliquotaFcp: 0,
				aliquotaFcpSt: 0,
				cstPis: "49",
				aliquotaPis: 0,
				cstCofins: "49",
				aliquotaCofins: 0,
				regras: [],
			},
		],
		ibptRates: [],
		destinatarioSnapshot,
		pagamentos: [{ metodo: "CARTAO_CREDITO", valor: 35 }],
	} as unknown as TFiscalSaleContext;
}

const DELIVERY_DOCUMENT = {
	tipo: "NFCE",
	referencia: "VENDA:entrega",
	numero: "1611",
	tentativasEnvio: 1,
	chaveAcessoReferencia: null,
} as unknown as TFiscalDocument;

test("devolução informa a nota de origem em cada item (exigência da Spedy)", () => {
	const context = buildDeliveryContext({ presencaConsumidor: "ENTREGA_DOMICILIO", destinatarioSnapshot: {} });
	context.operacao.finalidade = "DEVOLUCAO";
	const chave = "31261155210882000101550010000000011217567858";
	const payload = mapSaleContextToSpedyInvoicePayload(context, { ...DELIVERY_DOCUMENT, chaveAcessoReferencia: chave } as TFiscalDocument);
	const items = payload.items as { sourceDocument?: { accessKey: string } }[];

	assert.equal(payload.operationType, "incoming");
	assert.deepEqual(payload.referencedDocuments, [{ accessKey: chave }]);
	for (const item of items) assert.deepEqual(item.sourceDocument, { accessKey: chave });

	const sale = mapSaleContextToSpedyInvoicePayload(
		buildDeliveryContext({ presencaConsumidor: "ENTREGA_DOMICILIO", destinatarioSnapshot: {} }),
		DELIVERY_DOCUMENT,
	);
	for (const item of sale.items as { sourceDocument?: unknown }[]) assert.equal(item.sourceDocument, undefined);
});

test("usa o código da variante, do produto ou o ID interno no item da nota", () => {
	const context = buildDeliveryContext({ presencaConsumidor: "ENTREGA_DOMICILIO", destinatarioSnapshot: {} });
	const item = context.venda.itens[0];
	item.produto = { codigo: " 00042 ", nome: "Gelato do catálogo" };
	item.produtoVariante = { codigo: "00042-500G" };
	const mapItem = () => (mapSaleContextToSpedyInvoicePayload(context, DELIVERY_DOCUMENT).items as { code: string; description: string }[])[0];

	assert.equal(mapItem().code, "00042-500G");
	assert.equal(mapItem().description, "Gelato");

	item.produtoVariante.codigo = " ";
	item.metadados = null;
	assert.equal(mapItem().code, "00042");
	assert.equal(mapItem().description, "Gelato do catálogo");

	item.produto.codigo = " ";
	assert.equal(mapItem().code, item.produtoId);

	item.produto = undefined;
	item.produtoVariante = undefined;
	assert.equal(mapItem().code, item.produtoId);
});

test("NFC-e de entrega a domicilio leva o transportador da propria loja (rejeicao 786)", () => {
	const context = buildDeliveryContext({
		presencaConsumidor: "ENTREGA_DOMICILIO",
		destinatarioSnapshot: { nome: "Gustavo", cpfCnpj: "09908909614" },
	});

	const payload = mapSaleContextToSpedyInvoicePayload(context, DELIVERY_DOCUMENT) as {
		presenceType: string;
		transport?: {
			freightModality: string;
			carrier: { name?: string; federalTaxNumber?: string; stateTaxNumber?: string; address?: { city?: { state?: string } } };
		};
	};

	assert.equal(payload.presenceType, "delivery");
	// modFrete 9 ("sem ocorrencia de transporte"): entrega propria, sem frete contratado — declarar
	// modalidade contratada aqui devolve a rejeicao 753.
	assert.equal(payload.transport?.freightModality, "free");
	assert.equal(payload.transport?.carrier.name, "CONGELATTE GELATERIA LTDA");
	assert.equal(payload.transport?.carrier.federalTaxNumber, "53825696000151");
	assert.equal(payload.transport?.carrier.stateTaxNumber, "ISENTO");
	assert.equal(payload.transport?.carrier.address?.city?.state, "mg");
});

test("NFC-e presencial nao leva transportador (rejeicao 754)", () => {
	const context = buildDeliveryContext({
		presencaConsumidor: "OPERACAO_PRESENCIAL",
		destinatarioSnapshot: { nome: "Gustavo", cpfCnpj: "09908909614" },
	});

	const payload = mapSaleContextToSpedyInvoicePayload(context, DELIVERY_DOCUMENT) as {
		presenceType: string;
		transport?: unknown;
	};

	assert.equal(payload.presenceType, "presence");
	assert.equal(payload.transport, undefined);
});

test("endereco do destinatario sai sem espaco sobrando (falha de schema em xBairro/xCpl)", () => {
	const context = buildDeliveryContext({
		presencaConsumidor: "ENTREGA_DOMICILIO",
		destinatarioSnapshot: {
			nome: "Gustavo",
			cpfCnpj: "09908909614",
			endereco: {
				cep: "38300-072",
				estado: "MG",
				cidade: "ITUIUTABA",
				bairro: "Alvorada ",
				logradouro: "Rua Dezoito ",
				numero: "1534",
				complemento: "Esquina com rua 19 de marco ",
			},
		},
	});

	const payload = mapSaleContextToSpedyInvoicePayload(context, DELIVERY_DOCUMENT) as {
		receiver: { address?: { street?: string; district?: string; additionalInformation?: string; postalCode?: string } };
	};

	assert.equal(payload.receiver.address?.street, "Rua Dezoito");
	assert.equal(payload.receiver.address?.district, "Alvorada");
	assert.equal(payload.receiver.address?.additionalInformation, "Esquina com rua 19 de marco");
	assert.equal(payload.receiver.address?.postalCode, "38300072");
});

test("numero de endereco em texto livre cabe nos 10 caracteres da Spedy (HTTP 400 Receiver.Address.Number)", () => {
	// Regressao das NFC-e 4011 e 662 da Congelatte: a Spedy recusava o payload inteiro.
	const context = buildDeliveryContext({
		presencaConsumidor: "ENTREGA_DOMICILIO",
		destinatarioSnapshot: {
			nome: "Melina",
			cpfCnpj: "09908909614",
			endereco: {
				cep: "38300-070",
				estado: "MG",
				cidade: "ITUIUTABA",
				bairro: "Setor Norte",
				logradouro: "Rua Dezesseis",
				numero: "Com 3 e 5 número 491",
				complemento: "Apto 501",
			},
		},
	});

	const payload = mapSaleContextToSpedyInvoicePayload(context, DELIVERY_DOCUMENT) as {
		receiver: { address?: { number?: string; additionalInformation?: string } };
	};

	assert.equal(payload.receiver.address?.number, "491");
	assert.equal(payload.receiver.address?.additionalInformation, "Apto 501 - Com 3 e 5 número 491");
});

test("endereco com rua e sem numero sai com S/N (SPD003: enderDest sem nro)", () => {
	// Regressao da NFC-e 4064 da Congelatte: destinatario com CPF, rua sem numero cadastrado.
	const context = buildDeliveryContext({
		presencaConsumidor: "ENTREGA_DOMICILIO",
		destinatarioSnapshot: {
			nome: "Luany",
			cpfCnpj: "09908909614",
			endereco: { cep: "38300-078", estado: "MG", cidade: "ITUIUTABA", bairro: "Centro", logradouro: "Rua colina", numero: null, complemento: null },
		},
	});

	const payload = mapSaleContextToSpedyInvoicePayload(context, DELIVERY_DOCUMENT) as {
		receiver: { address?: { number?: string; street?: string } };
	};

	assert.equal(payload.receiver.address?.street, "Rua colina");
	assert.equal(payload.receiver.address?.number, "S/N");
});

test("endereco sem rua nao vai no destinatario (SPD003: enderDest com cMun e sem xLgr)", () => {
	// Regressao da NFC-e 7928 da Congelatte: cliente com CPF e cadastro so com cidade/UF.
	const context = buildDeliveryContext({
		presencaConsumidor: "ENTREGA_DOMICILIO",
		destinatarioSnapshot: {
			nome: "Ana",
			cpfCnpj: "09908909614",
			endereco: { cep: null, estado: "MG", cidade: "ITUIUTABA", bairro: null, logradouro: "  ", numero: null, complemento: null },
		},
	});

	const payload = mapSaleContextToSpedyInvoicePayload(context, DELIVERY_DOCUMENT) as {
		receiver: { federalTaxNumber?: string; address?: unknown };
	};

	assert.equal(payload.receiver.federalTaxNumber, "09908909614");
	assert.equal(payload.receiver.address, undefined);
});

test("endereco sem bairro nao vai no destinatario (SPD003: enderDest sem xBairro)", () => {
	// Regressao da NFC-e 9783 da Congelatte: rua e numero cadastrados, bairro vazio.
	const context = buildDeliveryContext({
		presencaConsumidor: "ENTREGA_DOMICILIO",
		destinatarioSnapshot: {
			nome: "Maria",
			cpfCnpj: "09908909614",
			endereco: { cep: null, estado: "MG", cidade: "ITUIUTABA", bairro: null, logradouro: "Rua 10 com a 31", numero: "892", complemento: null },
		},
	});

	const payload = mapSaleContextToSpedyInvoicePayload(context, DELIVERY_DOCUMENT) as { receiver: { address?: unknown } };

	assert.equal(payload.receiver.address, undefined);
});

test("resolveReceiverAddressNumber preserva numero curto e trata texto sem digitos", () => {
	assert.deepEqual(resolveReceiverAddressNumber({ numero: " 1534 ", complemento: "Casa 2 " }), {
		number: "1534",
		additionalInformation: "Casa 2",
	});
	assert.deepEqual(resolveReceiverAddressNumber({ numero: "Número 491 residencial harmonia ", complemento: "Ap 501 " }), {
		number: "491",
		additionalInformation: "Ap 501 - Número 491 residencial harmonia",
	});
	assert.deepEqual(resolveReceiverAddressNumber({ numero: "sem numero, casa azul", complemento: null }), {
		number: "S/N",
		additionalInformation: "sem numero, casa azul",
	});
	assert.equal(
		resolveReceiverAddressNumber({ numero: "Lote 12 quadra 4 condominio das palmeiras", complemento: "Bloco B apartamento 1203 torre norte" })
			.additionalInformation?.length,
		60,
	);
});
