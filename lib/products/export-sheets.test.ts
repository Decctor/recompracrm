import assert from "node:assert/strict";
import test from "node:test";
import * as XLSX from "xlsx";
import {
	listAllowedProductExportFields,
	normalizeProductExportFields,
	PRODUCT_EXPORT_FIELDS,
	PRODUCT_EXPORT_PRESETS,
	resolveProductExportPreset,
	resolveProductExportSources,
	type TProductExportEntry,
	type TProductExportPermissions,
} from "./export-fields";
import { resolveExportReplenishment, resolveProductExportStock, summarizeExportLots } from "./export-metrics";
import { buildProductExportSheets, listProductExportSkus } from "./export-sheets";
import { buildProductsSearchParams } from "./search-params";
import { resolveConsumption } from "@/lib/stock/analytics/consumption";

const ALL: TProductExportPermissions = { custos: true, fiscal: true, fornecedores: true, estoque: true };
const NONE: TProductExportPermissions = { custos: false, fiscal: false, fornecedores: false, estoque: false };

const variant = {
	id: "v1",
	nome: "Grande",
	codigo: "002",
	codigoBarras: "789",
	precoVenda: 20,
	precoCusto: null,
	quantidade: 4,
	ativo: true,
	rastreamentoEstoqueAtivo: true,
};

const product: TProductExportEntry = {
	id: "p1",
	codigo: "001",
	nome: "Produto",
	codigoBarras: "0012345678901",
	descricao: null,
	grupo: "Grupo",
	tipo: "Produto",
	unidade: "UN",
	ativo: true,
	vendavel: true,
	precoVenda: 12.5,
	precoCusto: 5,
	quantidade: 0,
	rastreamentoEstoqueAtivo: false,
	dataInsercao: new Date("2026-10-10T12:00:00Z"),
	dataAtualizacao: new Date("2026-10-10T12:00:00Z"),
	dataUltimaSincronizacao: null,
	estatisticas: { vendasValorTotal: 25, vendasQtdeTotal: 2, vendasCustoTotal: 10, curvaABC: "A", dataPrimeiraVenda: null, dataUltimaVenda: null },
	estoque: { saldo: 4, valorEstoqueCusto: 20, valorEstoqueVenda: 80 },
	variantes: [
		{ ...variant, estatisticas: { vendasValorTotal: 25, vendasQtdeTotal: 2, vendasCustoTotal: 10, dataPrimeiraVenda: null, dataUltimaVenda: null } },
		{ ...variant, id: "v2", nome: "Antiga", ativo: false, quantidade: 0 },
	],
};

test("catalog keys are unique and presets only name known fields", () => {
	const keys = PRODUCT_EXPORT_FIELDS.map((field) => field.key);
	assert.equal(new Set(keys).size, keys.length);
	const labels = PRODUCT_EXPORT_FIELDS.map((field) => field.label);
	assert.equal(new Set(labels).size, labels.length, "headers must be unique: a duplicate would overwrite a column");
	for (const preset of Object.values(PRODUCT_EXPORT_PRESETS)) for (const key of preset) assert.ok(keys.includes(key), key);
});

test("permissions hide fields and normalization keeps catalog order", () => {
	const allowed = listAllowedProductExportFields(NONE).map((field) => field.key);
	assert.equal(allowed.includes("precoCusto"), false);
	assert.equal(allowed.includes("ncm"), false);
	assert.equal(allowed.includes("coberturaDias"), false);
	assert.equal(allowed.includes("saldo"), true);
	assert.deepEqual(normalizeProductExportFields(["saldo", "precoVenda", "nope", "precoCusto", "saldo"], NONE), ["precoVenda", "saldo"]);
	assert.deepEqual(resolveProductExportPreset("ESTOQUE", NONE).includes("valorEstoqueCusto"), false);
});

test("sources follow the chosen fields only", () => {
	assert.deepEqual([...resolveProductExportSources(["codigoBarras", "precoVenda"])], []);
	assert.deepEqual([...resolveProductExportSources(["coberturaDias", "saldo"])].sort(), ["ESTOQUE", "REPOSICAO"]);
	assert.deepEqual([...resolveProductExportSources(["vendasValor", "proximaValidade"])].sort(), ["LOTES", "VENDAS"]);
});

test("PRODUTOS: product sheet plus a variant sheet with only the variant's own fields", () => {
	const sheets = buildProductExportSheets({ products: [product], fieldKeys: ["grupo", "precoVenda", "precoCusto", "margemBruta", "curvaABC", "saldo"], scope: "PRODUTOS" });
	assert.deepEqual(
		sheets.map((sheet) => sheet.name),
		["Produtos", "Variantes"],
	);
	const [products, variants] = sheets;
	assert.deepEqual(products.headers, ["ID DO PRODUTO", "CÓDIGO DO PRODUTO", "PRODUTO", "GRUPO", "PREÇO DE VENDA", "PREÇO DE CUSTO", "MARGEM BRUTA (%)", "CURVA ABC", "SALDO EM ESTOQUE"]);
	assert.equal(products.rows[0]["MARGEM BRUTA (%)"], 60);
	assert.equal(products.rows[0]["CURVA ABC"], "A");
	// Grupo é herdado e a curva é só do produto: nenhum dos dois entra na aba Variantes.
	assert.equal(variants.headers?.includes("GRUPO"), false);
	assert.equal(variants.headers?.includes("CURVA ABC"), false);
	assert.equal(variants.rows.length, 2);
	// Variante sem custo próprio usa o do produto.
	assert.equal(variants.rows[0]["PREÇO DE CUSTO"], 5);
	assert.equal(variants.rows[0]["MARGEM BRUTA (%)"], 75);
});

test("ESTOQUE: one row per active variant, inherited attributes repeated, product-only metrics blank", () => {
	const [sheet] = buildProductExportSheets({ products: [product], fieldKeys: ["grupo", "curvaABC", "vendasValor"], scope: "ESTOQUE" });
	assert.equal(sheet.name, "Estoque");
	assert.equal(sheet.rows.length, 1, "inactive variant is not a SKU row");
	assert.equal(sheet.rows[0].VARIANTE, "Grande");
	assert.equal(sheet.rows[0].GRUPO, "Grupo");
	assert.equal(sheet.rows[0]["CURVA ABC"], null);
	assert.equal(sheet.rows[0]["VALOR VENDIDO NO PERÍODO"], 25);

	const [plain] = buildProductExportSheets({ products: [{ ...product, variantes: [] }], fieldKeys: ["curvaABC"], scope: "ESTOQUE" });
	assert.equal(plain.rows[0]["ID DA VARIANTE"], null);
	assert.equal(plain.rows[0]["CURVA ABC"], "A");
	assert.deepEqual(listProductExportSkus({ ...product, variantes: [{ ...variant, ativo: false }] }), [null]);
});

test("unrequested sections stay blank and the workbook keeps numbers as numbers", () => {
	const { estatisticas: _stats, ...withoutStats } = product;
	const [sheet] = buildProductExportSheets({ products: [withoutStats], fieldKeys: ["vendasValor", "precoVenda"], scope: "PRODUTOS" });
	assert.equal(sheet.rows[0]["VALOR VENDIDO NO PERÍODO"], null);
	const workbook = XLSX.utils.book_new();
	XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheet.rows, { header: sheet.headers }), sheet.name);
	const restored = XLSX.read(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }), { type: "buffer" });
	const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(restored.Sheets.Produtos);
	assert.equal(rows[0]["PREÇO DE VENDA"], 12.5);
	assert.equal(rows[0]["CÓDIGO DO PRODUTO"], "001");
});

test("effective stock sums the tracked active variants and refuses to value unknown cost", () => {
	const stock = resolveProductExportStock(
		{
			quantidade: 0,
			precoVenda: 10,
			precoCusto: null,
			rastreamentoEstoqueAtivo: false,
			ativo: true,
			variantes: [
				{ id: "a", quantidade: 3, precoVenda: 10, precoCusto: 4, rastreamentoEstoqueAtivo: true, ativo: true },
				{ id: "b", quantidade: 2, precoVenda: 12, precoCusto: null, rastreamentoEstoqueAtivo: true, ativo: true },
				{ id: "c", quantidade: 9, precoVenda: 12, precoCusto: 1, rastreamentoEstoqueAtivo: true, ativo: false },
				{ id: "d", quantidade: 9, precoVenda: 12, precoCusto: 1, rastreamentoEstoqueAtivo: false, ativo: true },
			],
		},
		true,
	);
	assert.equal(stock.product.saldo, 5);
	assert.equal(stock.product.valorEstoqueVenda, 54);
	assert.equal(stock.product.valorEstoqueCusto, null, "variant b has stock and no cost anywhere");
	assert.equal(stock.variants.get("a")?.valorEstoqueCusto, 12);
	assert.equal(stock.variants.get("d")?.saldo, null);

	const untracked = resolveProductExportStock({ quantidade: 7, precoVenda: 1, precoCusto: 1, rastreamentoEstoqueAtivo: false, ativo: true, variantes: [] }, true);
	assert.equal(untracked.product.saldo, null);
	const hidden = resolveProductExportStock({ quantidade: 7, precoVenda: 1, precoCusto: 1, rastreamentoEstoqueAtivo: true, ativo: true, variantes: [] }, false);
	assert.equal(hidden.product.valorEstoqueCusto, null);
});

test("replenishment: coverage, reorder point and idle days", () => {
	const days = Array.from({ length: 30 }, (_, index) => `2026-11-${String(index + 1).padStart(2, "0")}`);
	const consumption = resolveConsumption({ lines: days.map((dia) => ({ dia, quantidade: 2 })), days });
	const now = Date.UTC(2026, 11, 1);
	const result = resolveExportReplenishment({
		saldo: 10,
		consumption,
		weightedDeltaSum: 0,
		outflow: 60,
		dayCount: 30,
		leadTime: { prazoDias: 7, origem: "PADRAO" },
		lastEntry: null,
		lastOutflow: now - 3 * 86_400_000,
		insertedAt: now - 400 * 86_400_000,
		now,
	});
	assert.equal(result.coberturaDias, 5);
	assert.equal(result.pontoPedido, 14);
	assert.equal(result.abaixoPontoPedido, true);
	assert.equal(result.giro, 6);
	assert.equal(result.diasSemSaida, 3);
	assert.equal(result.dataUltimaEntrada, null);
});

test("lot summary picks the earliest valid expiry", () => {
	const now = Date.UTC(2026, 11, 1);
	const summary = summarizeExportLots(
		[
			{ lotesAtivos: 1, proximaValidade: now + 10 * 86_400_000, quantidadeVencendo30Dias: 3, quantidadeVencida: 0 },
			{ lotesAtivos: 2, proximaValidade: now + 2 * 86_400_000, quantidadeVencendo30Dias: 1, quantidadeVencida: 4 },
		],
		now,
	);
	assert.equal(summary.lotesAtivos, 3);
	assert.equal(summary.diasAteValidade, 2);
	assert.equal(summary.quantidadeVencendo30Dias, 4);
	assert.equal(summary.quantidadeVencida, 4);
	assert.equal(summarizeExportLots([], now).proximaValidade, null);
});

test("serializes arrays, dates and zero bounds without empty query values", () => {
	const query = buildProductsSearchParams({
		search: ["cafe", "leite"],
		statsPeriodBefore: null,
		groups: [],
		priceMin: 0,
		trackedOnly: false,
		statsPeriodAfter: new Date("2026-10-01T00:00:00Z"),
		fields: ["saldo", "grupo"],
		page: 2,
	});
	assert.equal(query.get("search"), "cafe,leite");
	assert.equal(query.get("priceMin"), "0");
	assert.equal(query.get("statsPeriodAfter"), "2026-10-01T00:00:00.000Z");
	assert.equal(query.get("fields"), "saldo,grupo");
	assert.equal(query.has("groups"), false);
	assert.equal(query.has("trackedOnly"), false);
});
