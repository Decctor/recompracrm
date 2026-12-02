import assert from "node:assert/strict";
import test from "node:test";
import { computeSaleTaxation } from "./taxation-context";
import { mapSaleContextToSpedyInvoicePayload } from "./providers/spedy/mappers/invoice";
import type { TFiscalSaleContext } from "./types";
import type { TFiscalDocument, TFiscalTaxGroupRuleEntity } from "@/services/drizzle/schema";

// Indústria do Simples em MG (NCM 1905.90.20, CEST 17.056.02): sem ST no consumo final (CPF ou
// CNPJ que consome), ST destacado na revenda — CSOSN 202 / CFOP 5401, MVA 25%, alíquota interna 18%.
function revendaRule(patch: Partial<TFiscalTaxGroupRuleEntity> = {}): TFiscalTaxGroupRuleEntity {
	return {
		id: "rule",
		grupoTributarioId: "group",
		organizacaoId: "org",
		escopo: "INTRAESTADUAL",
		ufDestino: null,
		indicadorDestinatario: null,
		finalidade: null,
		destinacao: "REVENDA_INDUSTRIALIZACAO",
		csosn: "202",
		cfop: "5401",
		aliquotaIcms: null,
		percentualReducaoBc: null,
		percentualCreditoSn: null,
		temSubstituicaoTributaria: true,
		mvaSt: 25,
		aliquotaIcmsSt: null,
		aliquotaInternaDestino: 18,
		percentualReducaoBcSt: null,
		aliquotaFcp: null,
		aliquotaFcpSt: null,
		informacoesComplementares: null,
		ativo: true,
		dataInsercao: new Date("2026-12-02T00:00:00Z"),
		...patch,
	};
}

function context(): TFiscalSaleContext {
	return {
		dataCalculo: new Date("2026-12-02T15:00:00Z"),
		venda: {
			id: "sale",
			organizacaoId: "org",
			fiscalDestinacao: "REVENDA_INDUSTRIALIZACAO",
			fiscalCreditoIcms: "SEM_CREDITO",
			valorTotal: 100,
			descontosTotal: 0,
			acrescimosTotal: 0,
			entregaModalidade: "RETIRADA",
			integracaoMetadados: null,
			rascunhoMetadados: null,
			itens: [
				{
					id: "item",
					produtoId: "p",
					produtoVarianteId: null,
					quantidade: 10,
					valorVendaUnitario: 10,
					valorVendaTotalBruto: 100,
					valorVendaTotalLiquido: 100,
					valorTotalDesconto: 0,
					metadados: { nome: "Biscoito de polvilho" },
				},
			],
		},
		organizacao: {
			id: "org",
			fiscalConfiguracao: { regimeTributario: 1, ambiente: "HOMOLOGACAO", endereco: { uf: "MG" }, operacoesRevenda: { habilitada: true } },
		},
		serie: { serie: "1", proximoNumero: 20 },
		operacao: {
			tipoDocumento: "NFE",
			finalidade: "NORMAL",
			consumidorFinal: true,
			cfopPadrao: "5101",
			naturezaOperacao: "Venda de produção",
			presencaConsumidor: "OPERACAO_PRESENCIAL",
		},
		perfisProdutos: [
			{
				produtoId: "p",
				produtoVarianteId: null,
				grupoTributarioId: "group",
				ncm: "19059020",
				cest: "1705602",
				cfopPadrao: "5101",
				origemMercadoria: "NACIONAL",
				unidadeComercial: "UN",
			},
		],
		gruposTributarios: [
			{
				id: "group",
				organizacaoId: "org",
				csosn: "102",
				csosnComCredito: "101",
				csosnSemCredito: "102",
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
				regras: [revendaRule()],
			},
		],
		percentuaisCredito: [{ id: "rate", organizacaoId: "org", grupoTributarioId: "group", competencia: "2026-12", percentual: 2 }],
		ibptRates: [],
		destinatarioSnapshot: {
			nome: "Mercado",
			cpfCnpj: "24870244000193",
			indicadorInscricaoEstadual: "CONTRIBUINTE_ICMS",
			endereco: { estado: "MG" },
		},
		pagamentos: [{ metodo: "BOLETO", valor: 104.5 }],
	} as unknown as TFiscalSaleContext;
}

test("revenda interna: CSOSN 202, CFOP 5401 e ST calculado pela MVA com dedução do ICMS próprio presumido", () => {
	const result = computeSaleTaxation(context());
	assert.deepEqual(result.erros, []);
	assert.equal(result.scenario.destinacao, "REVENDA_INDUSTRIALIZACAO");
	const item = result.itens[0].result;
	assert.equal(item.icms.csosn, "202");
	assert.equal(item.cfop, "5401");
	// BC-ST = 100 × 1,25 = 125; ST = 125 × 18% − 100 × 18% = 22,50 − 18,00 = 4,50
	assert.deepEqual(item.icms.st, { vBCST: 125, pMVAST: 25, pRedBCST: 0, pICMSST: 18, vICMSST: 4.5, vFCPST: 0 });
	assert.equal(result.totais.vST, 4.5);
	assert.equal(result.totais.vNF, 104.5);
});

test("revenda com crédito: a decisão de crédito segue a família da regra (201, não 101)", () => {
	const ctx = context();
	ctx.venda.fiscalCreditoIcms = "COM_CREDITO";
	const result = computeSaleTaxation(ctx);
	assert.deepEqual(result.erros, []);
	const item = result.itens[0].result;
	assert.equal(item.icms.csosn, "201");
	assert.equal(item.icms.vCredICMSSN, 2);
	assert.equal(item.icms.st?.vICMSST, 4.5);
});

test("consumo final (CNPJ que consome ou CPF): 102 / 5101, sem ST e sem aviso de CEST", () => {
	for (const patch of [
		{ destinatario: { cpfCnpj: "24870244000193", indicadorInscricaoEstadual: "CONTRIBUINTE_ICMS" } },
		{ destinatario: { cpfCnpj: "52998224725", indicadorInscricaoEstadual: "NAO_CONTRIBUINTE" } },
	] as const) {
		const ctx = context();
		ctx.venda.fiscalDestinacao = "CONSUMO_FINAL";
		Object.assign(ctx.destinatarioSnapshot!, patch.destinatario);
		const result = computeSaleTaxation(ctx);
		assert.deepEqual(result.erros, []);
		assert.equal(result.scenario.destinacao, "CONSUMO_FINAL");
		assert.equal(result.itens[0].result.icms.csosn, "102");
		assert.equal(result.itens[0].result.cfop, "5101");
		assert.equal(result.itens[0].result.icms.st, null);
		assert.equal(result.totais.vNF, 100);
	}
});

test("sem o fluxo de revenda, a destinação vem da operação e a regra de revenda não se aplica", () => {
	const ctx = context();
	ctx.organizacao.fiscalConfiguracao!.operacoesRevenda = { habilitada: false };
	const result = computeSaleTaxation(ctx);
	assert.equal(result.scenario.destinacao, "CONSUMO_FINAL");
	assert.equal(result.itens[0].result.icms.csosn, "102");
	assert.equal(result.totais.vST, 0);
});

test("revenda interestadual não casa com a regra interna e mantém o padrão do grupo", () => {
	const ctx = context();
	ctx.destinatarioSnapshot!.endereco = { estado: "SP" };
	const result = computeSaleTaxation(ctx);
	assert.equal(result.itens[0].result.icms.csosn, "102");
	assert.equal(result.itens[0].result.cfop, "6101");
	assert.equal(result.totais.vST, 0);
});

test("a destinação vence regras que só refinam UF, destinatário ou finalidade", () => {
	const ctx = context();
	ctx.gruposTributarios[0].regras = [
		revendaRule({
			id: "uf",
			destinacao: null,
			ufDestino: "MG",
			indicadorDestinatario: "CONTRIBUINTE_ICMS",
			finalidade: "NORMAL",
			csosn: "102",
			cfop: "5101",
			temSubstituicaoTributaria: false,
		}),
		revendaRule(),
	];
	assert.equal(computeSaleTaxation(ctx).itens[0].result.icms.csosn, "202");
});

test("CSOSN de ST sem CEST bloqueia a emissão (rejeição 806)", () => {
	const ctx = context();
	ctx.perfisProdutos[0].cest = null;
	assert.ok(computeSaleTaxation(ctx).erros.some((e) => e.codigo === "CEST_AUSENTE_ST" && e.severidade === "ERRO"));
});

test("payload da NF-e leva CSOSN, CFOP e ST do item e soma o ST ao total da nota", () => {
	const payload = mapSaleContextToSpedyInvoicePayload(context(), { tipo: "NFE", referencia: "sale", tentativasEnvio: 1 } as TFiscalDocument);
	const item = (
		payload.items as {
			cfop: number;
			cest: string;
			taxes: { icms: { csosn: number; stAmount: number; baseTaxSt: number; baseTaxStReduction?: number } };
		}[]
	)[0];
	assert.equal(item.cfop, 5401);
	assert.equal(item.taxes.icms.csosn, 202);
	assert.equal(item.taxes.icms.baseTaxSt, 125);
	// Sem redução, o pRedBCST não vai (nada de percentual zero no XML).
	assert.equal(item.taxes.icms.baseTaxStReduction, undefined);
	assert.equal(item.taxes.icms.stAmount, 4.5);
	assert.equal((payload.total as { icmsStAmount: number; invoiceAmount: number }).icmsStAmount, 4.5);
	assert.equal((payload.total as { invoiceAmount: number }).invoiceAmount, 104.5);
});

test("o ST da nota vira o imposto acrescido da venda e entra no valor a receber, não no total", async () => {
	const { resolveSaleAddedTaxes } = await import("./sale-added-taxes");
	const { resolveSaleAmountDue } = await import("@/lib/sales/amount-due");
	const taxation = computeSaleTaxation(context());
	const added = resolveSaleAddedTaxes(taxation.totais);
	assert.deepEqual(added, { valores: { icmsSt: 4.5, fcpSt: 0 }, total: 4.5 });
	// valorTotal segue comercial (100); o cliente paga 104,50 — exatamente o vNF que os pagamentos precisam cobrir.
	assert.equal(resolveSaleAmountDue({ valorTotal: 100, impostosAcrescidosTotal: added.total }), taxation.totais.vNF);
	assert.equal(resolveSaleAmountDue({ valorTotal: 100, impostosAcrescidosTotal: 0 }), 100);
	assert.equal(resolveSaleAmountDue({ valorTotal: 100 }), 100);
});

test("lançamento da venda com ST: débito pelo valor a receber, receita pelo total e ST em obrigações tributárias", async () => {
	const { buildSaleAccountingEntryLines, buildReversalAccountingEntryLines } = await import("@/lib/finances/accounting-entry-lines");
	const plain = buildSaleAccountingEntryLines({ debitAccountId: "receber", creditAccountId: "receita", saleValue: 100 });
	assert.equal(plain.entryValue, 100);
	assert.equal(plain.lines.length, 2);

	const withSt = buildSaleAccountingEntryLines({
		debitAccountId: "receber",
		creditAccountId: "receita",
		saleValue: 100,
		addedTaxes: { value: 4.5, accountId: "obrigacoes" },
	});
	assert.equal(withSt.entryValue, 104.5);
	assert.deepEqual(
		withSt.lines.map((line) => [line.contaContabilId, line.natureza, line.valor]),
		[
			["receber", "DEBITO", 104.5],
			["receita", "CREDITO", 100],
			["obrigacoes", "CREDITO", 4.5],
		],
	);
	// O estorno do cancelamento inverte perna a perna: o ST volta contra obrigações, não contra a receita.
	const reversal = buildReversalAccountingEntryLines({ lines: withSt.lines });
	assert.equal(reversal.entryValue, 104.5);
	assert.deepEqual(
		reversal.lines.map((line) => [line.contaContabilId, line.natureza, line.valor]),
		[
			["receber", "CREDITO", 104.5],
			["receita", "DEBITO", 100],
			["obrigacoes", "DEBITO", 4.5],
		],
	);
});

const REDUCAO_TEXTO = "Base de cálculo do ICMS-ST reduzida em 33,33% conforme item 49, Parte 6, Anexo II do RICMS/MG (Decreto nº 48.589/2023).";

function additionalInformationOf(ctx: TFiscalSaleContext) {
	const payload = mapSaleContextToSpedyInvoicePayload(ctx, { tipo: "NFE", referencia: "sale", tentativasEnvio: 1 } as TFiscalDocument);
	return payload.additionalInformation as string | undefined;
}

test("redução da base de ST: a regra reduz a BC-ST e leva o fundamento às informações complementares", () => {
	const ctx = context();
	ctx.gruposTributarios[0].regras = [revendaRule({ percentualReducaoBcSt: 33.33, informacoesComplementares: REDUCAO_TEXTO })];
	const result = computeSaleTaxation(ctx);
	// BC-ST = 100 × 1,25 × (1 − 0,3333) = 83,34; ST bruto = 15,00. O ICMS próprio presumido cai na
	// mesma proporção (100 × 18% × 0,6667 = 12,00), senão a dedução cheia (18,00) zeraria o ST.
	assert.equal(result.itens[0].result.icms.st?.vBCST, 83.34);
	assert.equal(result.itens[0].result.icms.st?.vICMSST, 3);
	assert.equal(result.totais.vNF, 103);
	assert.deepEqual(result.informacoesComplementares, [REDUCAO_TEXTO]);
	assert.equal(additionalInformationOf(ctx), REDUCAO_TEXTO);
	// O percentual vai para a Spedy como pRedBCST, ao lado da base já reduzida.
	const payload = mapSaleContextToSpedyInvoicePayload(ctx, { tipo: "NFE", referencia: "sale", tentativasEnvio: 1 } as TFiscalDocument);
	const icms = (payload.items as { taxes: { icms: { baseTaxSt: number; baseTaxStReduction?: number } } }[])[0].taxes.icms;
	assert.equal(icms.baseTaxSt, 83.34);
	assert.equal(icms.baseTaxStReduction, 33.33);
});

test("informações complementares: o texto sai uma vez por nota, mesmo com vários itens no grupo", () => {
	const ctx = context();
	ctx.gruposTributarios[0].regras = [revendaRule({ informacoesComplementares: REDUCAO_TEXTO })];
	ctx.venda.itens.push({ ...ctx.venda.itens[0], id: "item-2" });
	assert.deepEqual(computeSaleTaxation(ctx).informacoesComplementares, [REDUCAO_TEXTO]);
});

test("informações complementares: regra em branco herda o texto do grupo; venda fora da regra não leva o texto da regra", () => {
	const blankRule = context();
	blankRule.gruposTributarios[0].informacoesComplementares = "Texto do grupo.";
	blankRule.gruposTributarios[0].regras = [revendaRule({ informacoesComplementares: "   " })];
	assert.deepEqual(computeSaleTaxation(blankRule).informacoesComplementares, ["Texto do grupo."]);

	const consumo = context();
	consumo.venda.fiscalDestinacao = "CONSUMO_FINAL";
	consumo.gruposTributarios[0].regras = [revendaRule({ informacoesComplementares: REDUCAO_TEXTO })];
	assert.deepEqual(computeSaleTaxation(consumo).informacoesComplementares, []);
	// Sem texto próprio, o infCpl fica com a Spedy (que já põe a estimativa do IBPT).
	assert.equal(additionalInformationOf(consumo), undefined);
});

test("informações complementares: o texto vem antes do crédito do Simples, e texto longo demais bloqueia a emissão", () => {
	const ctx = context();
	ctx.venda.fiscalCreditoIcms = "COM_CREDITO";
	ctx.gruposTributarios[0].regras = [revendaRule({ informacoesComplementares: REDUCAO_TEXTO })];
	const info = additionalInformationOf(ctx);
	assert.ok(info?.startsWith(REDUCAO_TEXTO));
	assert.match(info ?? "", /R\$ 2,00/);

	const tooLong = context();
	tooLong.gruposTributarios[0].regras = [revendaRule({ informacoesComplementares: "x".repeat(4900) })];
	assert.ok(computeSaleTaxation(tooLong).erros.some((e) => e.codigo === "INFORMACOES_COMPLEMENTARES_EXCEDIDAS"));
});

test("redução da base de ST no biscoito a R$ 11,50: ST de R$ 0,34 por unidade, carga efetiva de 12%", () => {
	const ctx = context();
	ctx.gruposTributarios[0].regras = [revendaRule({ percentualReducaoBcSt: 33.33 })];
	Object.assign(ctx.venda.itens[0], { quantidade: 1, valorVendaUnitario: 11.5, valorVendaTotalBruto: 11.5, valorVendaTotalLiquido: 11.5 });
	ctx.venda.valorTotal = 11.5;
	// BC-ST = 11,50 × 1,25 × 0,6667 = 9,58; 9,58 × 18% − 11,50 × 18% × 0,6667 = 1,72 − 1,38 = 0,34
	assert.deepEqual(computeSaleTaxation(ctx).itens[0].result.icms.st, {
		vBCST: 9.58,
		pMVAST: 25,
		pRedBCST: 33.33,
		pICMSST: 18,
		vICMSST: 0.34,
		vFCPST: 0,
	});
});
