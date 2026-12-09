import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { PgDialect } from "drizzle-orm/pg-core";
import { buildCampaignFilterCondition, collectCustomFieldIds, normalizeAudienceSliceSeed } from "./audience-sql";
import {
	CampaignAudienceSliceFilterConfigSchema,
	CampaignClientMetricFilterConfigSchema,
	type TCampaignFilterCondition,
	type TCampaignFiltersTree,
	type TCampaignFilterTreeNode,
} from "@/schemas/campaigns";

const dialect = new PgDialect();
const NOW = new Date("2026-12-04T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

const leaf = (condicao: TCampaignFilterCondition): TCampaignFilterTreeNode => ({ tipo: "CONDICAO", condicao });
const tree = (operador: "AND" | "OR" | "NOT", itens: TCampaignFilterTreeNode[]): TCampaignFiltersTree => ({ tipo: "GRUPO", operador, itens });

function render(node: TCampaignFiltersTree | TCampaignFilterTreeNode, customFieldTypes = new Map<string, string>()) {
	return dialect.sqlToQuery(buildCampaignFilterCondition(node, { organizationId: "org-1", customFieldTypes, now: NOW }));
}

describe("CampaignClientMetricFilterConfigSchema", () => {
	it("exige mínimo ou máximo", () => {
		assert.equal(CampaignClientMetricFilterConfigSchema.safeParse({ metrica: "TOTAL_PEDIDOS" }).success, false);
		assert.equal(CampaignClientMetricFilterConfigSchema.safeParse({ metrica: "TOTAL_PEDIDOS", minimo: null, maximo: null }).success, false);
		assert.equal(CampaignClientMetricFilterConfigSchema.safeParse({ metrica: "TOTAL_PEDIDOS", maximo: 0 }).success, true);
	});

	it("recusa mínimo maior que o máximo e valores negativos", () => {
		assert.equal(CampaignClientMetricFilterConfigSchema.safeParse({ metrica: "VALOR_TOTAL", minimo: 10, maximo: 5 }).success, false);
		assert.equal(CampaignClientMetricFilterConfigSchema.safeParse({ metrica: "VALOR_TOTAL", minimo: -1 }).success, false);
		assert.equal(CampaignClientMetricFilterConfigSchema.safeParse({ metrica: "VALOR_TOTAL", minimo: 5, maximo: 5 }).success, true);
	});
});

describe("collectCustomFieldIds", () => {
	it("acha campos em qualquer profundidade, sem repetir", () => {
		const field = (campoId: string) => leaf({ tipo: "CAMPO_PERSONALIZADO", configuracao: { campoId, operador: "PREENCHIDO", valores: [] } });
		const ids = collectCustomFieldIds(tree("AND", [field("a"), { tipo: "GRUPO", operador: "NOT", itens: [tree("OR", [field("b"), field("a")])] }]));
		assert.deepEqual(ids.sort(), ["a", "b"]);
	});
});

describe("buildCampaignFilterCondition", () => {
	it("grupo vazio é o universo", () => {
		assert.equal(render(tree("AND", [])).sql, "true");
	});

	it("NÃO envolve uma folha de dois valores (cliente sem cidade fica no complemento)", () => {
		const { sql } = render(tree("NOT", [leaf({ tipo: "LOCALIZAÇÃO", configuracao: { cidades: ["Uberlândia"] } })]));
		assert.match(sql, /^\(not coalesce\(/);
	});

	it("campo apagado: ninguém satisfaz, e não preenchido vale para todos", () => {
		const field = (operador: "IGUAL" | "NAO_PREENCHIDO") =>
			leaf({ tipo: "CAMPO_PERSONALIZADO", configuracao: { campoId: "sumiu", operador, valores: ["x"] } });
		assert.equal(render(field("IGUAL")).sql, "false");
		assert.equal(render(field("NAO_PREENCHIDO")).sql, "true");
	});

	it("escolha múltipla usa ?| e escolha única compara o texto", () => {
		const condition = (campoId: string) => leaf({ tipo: "CAMPO_PERSONALIZADO", configuracao: { campoId, operador: "IGUAL", valores: ["a"] } });
		const types = new Map([
			["multi", "ESCOLHA_MULTIPLA"],
			["unica", "ESCOLHA_UNICA"],
		]);
		assert.match(render(condition("multi"), types).sql, /\?\|/);
		assert.match(render(condition("unica"), types).sql, /#>> '\{\}'\) in \(/);
	});

	it("dias desde a última compra viram limites de data: d ≥ N e d ≤ M", () => {
		const { sql, params } = render(leaf({ tipo: "METRICA_CLIENTE", configuracao: { metrica: "DIAS_DESDE_ULTIMA_COMPRA", minimo: 45, maximo: 90 } }));
		assert.match(sql, /"ultima_compra_data" <= \$1 and .*"ultima_compra_data" > \$2/);
		assert.deepEqual(params, [new Date(NOW.getTime() - 45 * DAY_MS).toISOString(), new Date(NOW.getTime() - 91 * DAY_MS).toISOString()]);
	});

	it("valores em dinheiro comparam arredondados em centavos", () => {
		const { sql } = render(leaf({ tipo: "METRICA_CLIENTE", configuracao: { metrica: "VALOR_TOTAL", minimo: 100 } }));
		assert.match(sql, /round\(\(coalesce\(.*"metadata_valor_total_compras", 0\)\)::numeric, 2\) >= \$1/);
	});

	it("ticket médio é nulo para quem nunca comprou", () => {
		const { sql, params } = render(leaf({ tipo: "METRICA_CLIENTE", configuracao: { metrica: "TICKET_MEDIO", minimo: 30 } }));
		assert.match(sql, /nullif\(.*"metadata_total_compras", 0\)/);
		assert.match(sql, /^coalesce\(/);
		assert.deepEqual(params, [30]);
	});

	it("pedidos contam zero para quem nunca comprou", () => {
		const { sql } = render(leaf({ tipo: "METRICA_CLIENTE", configuracao: { metrica: "TOTAL_PEDIDOS", maximo: 0 } }));
		assert.match(sql, /coalesce\(.*"metadata_total_compras", 0\) <= \$1/);
	});

	it("saldo do clube é um semi-join agregado na organização, não uma subconsulta por cliente", () => {
		const { sql, params } = render(leaf({ tipo: "METRICA_CLIENTE", configuracao: { metrica: "SALDO_CASHBACK", minimo: 10, maximo: 50 } }));
		assert.match(
			sql,
			/"id" in \(select .*"cliente_id" from "ampmais_cashback_program_balances" where .* group by .* having \(round\(\(sum\(.*\)\)::numeric, 2\) >= \$2 and round\(.*\) <= \$3\)\)$/,
		);
		assert.deepEqual(params, ["org-1", 10, 50]);
	});

	it("tag sem ids não alcança ninguém; com ids vira EXISTS da organização", () => {
		assert.equal(render(leaf({ tipo: "TAG", configuracao: { tagIds: [] } })).sql, "false");
		const { sql, params } = render(leaf({ tipo: "TAG", configuracao: { tagIds: ["t1", "t2"] } }));
		assert.match(sql, /^exists \(select 1 from "ampmais_client_tag_references"/);
		assert.deepEqual(params, ["org-1", "t1", "t2"]);
	});
});

/** Espelho em JS do sorteio de `buildAudienceSliceSql`: 28 primeiros bits do md5 de `id:semente`, módulo 100. */
function audienceSliceBucket(clientId: string, semente: string) {
	const hex = createHash("md5")
		.update(`${clientId}:${normalizeAudienceSliceSeed(semente)}`)
		.digest("hex");
	return Number.parseInt(hex.slice(0, 7), 16) % 100;
}

describe("FATIA", () => {
	const slice = (inicio: number, fim: number, semente = "reinauguracao"): TCampaignFilterCondition => ({
		tipo: "FATIA",
		configuracao: { semente, inicio, fim },
	});

	it("valida faixa e nome da divisão", () => {
		assert.equal(CampaignAudienceSliceFilterConfigSchema.safeParse({ semente: "x", inicio: 25, fim: 25 }).success, false);
		assert.equal(CampaignAudienceSliceFilterConfigSchema.safeParse({ semente: "x", inicio: 0, fim: 101 }).success, false);
		assert.equal(CampaignAudienceSliceFilterConfigSchema.safeParse({ semente: "  ", inicio: 0, fim: 25 }).success, false);
		assert.equal(CampaignAudienceSliceFilterConfigSchema.safeParse({ semente: "x", inicio: 0, fim: 25.5 }).success, false);
		assert.equal(CampaignAudienceSliceFilterConfigSchema.safeParse({ semente: "x", inicio: 50, fim: 100 }).success, true);
	});

	it("base inteira é o universo; faixa vazia é ninguém", () => {
		assert.equal(render(leaf(slice(0, 100))).sql, "true");
		assert.equal(render(leaf({ tipo: "FATIA", configuracao: { semente: "x", inicio: 30, fim: 30 } })).sql, "false");
	});

	it("sorteia pelo md5 de id e semente normalizada, com a faixa como parâmetro", () => {
		const { sql, params } = render(leaf(slice(25, 50, "  Reinauguracao ")));
		assert.match(sql, /md5\("ampmais_clients"\."id" \|\| ':' \|\| \$1::text\)/);
		assert.match(sql, /::bit\(28\)::int % 100\) >= \$\d+ and/);
		assert.deepEqual(params, ["reinauguracao", 25, "reinauguracao", 50]);
	});

	it("ondas 0–25, 25–50 e 50–100 dividem a base sem sobra e sem repetição, nas proporções pedidas", () => {
		const ids = Array.from({ length: 20000 }, () => crypto.randomUUID());
		const waves = [
			[0, 25],
			[25, 50],
			[50, 100],
		] as const;
		const counts = waves.map(
			([inicio, fim]) =>
				ids.filter((id) => {
					const bucket = audienceSliceBucket(id, "reinauguracao");
					return bucket >= inicio && bucket < fim;
				}).length,
		);
		assert.equal(
			counts.reduce((sum, value) => sum + value, 0),
			ids.length,
		);
		assert.ok(Math.abs(counts[0] / ids.length - 0.25) < 0.015, `onda 1: ${counts[0]}`);
		assert.ok(Math.abs(counts[1] / ids.length - 0.25) < 0.015, `onda 2: ${counts[1]}`);
		assert.ok(Math.abs(counts[2] / ids.length - 0.5) < 0.015, `onda 3: ${counts[2]}`);
	});

	it("outra semente embaralha de novo; a mesma semente com outra caixa não", () => {
		const ids = Array.from({ length: 2000 }, () => crypto.randomUUID());
		const same = ids.filter((id) => audienceSliceBucket(id, "a") === audienceSliceBucket(id, "b")).length;
		assert.ok(same < 100, `coincidências entre sementes: ${same}`);
		assert.ok(ids.every((id) => audienceSliceBucket(id, "Onda") === audienceSliceBucket(id, " onda ")));
	});
});
