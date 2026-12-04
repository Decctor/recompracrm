import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PgDialect } from "drizzle-orm/pg-core";
import { buildCampaignFilterCondition, collectCustomFieldIds } from "./audience-sql";
import {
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
