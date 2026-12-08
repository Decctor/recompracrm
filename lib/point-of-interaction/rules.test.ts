import assert from "node:assert/strict";
import test from "node:test";
import type { TPoiRegistrationSurfaceConfig } from "@/schemas/organizations";
import {
	addRegistrationField,
	arePoiRulesEqual,
	buildPoiConfigurationPayload,
	buildPoiRulesUpdate,
	describePoiRules,
	moveRegistrationField,
	removeRegistrationField,
	resolvePoiRules,
	setRegistrationFieldRequired,
} from "./rules";

test("sem configuração: registra venda só sem fonte de dados, cadastro rápido, telefone", () => {
	const withoutSource = resolvePoiRules({ poiConfiguracao: null, poiConfirmacaoValorObrigatoria: false, hasActiveDataSource: false });
	assert.equal(withoutSource.vendas.registroAtivo, true);
	assert.equal(withoutSource.vendas.coletaVendedor, false);
	assert.equal(withoutSource.identificacao.chave, "TELEFONE");
	assert.deepEqual(withoutSource.cadastro.mobile, { fluxo: "RAPIDO", campos: [] });
	assert.deepEqual(withoutSource.cadastro.kiosk, { fluxo: "RAPIDO", campos: [] });

	assert.equal(
		resolvePoiRules({ poiConfiguracao: null, poiConfirmacaoValorObrigatoria: false, hasActiveDataSource: true }).vendas.registroAtivo,
		false,
	);
});

test("a configuração gravada vence o padrão", () => {
	const rules = resolvePoiRules({
		poiConfiguracao: { vendas: { registroAtivo: true, coletaVendedor: true }, identificacao: { chave: "CPF_CNPJ" } },
		poiConfirmacaoValorObrigatoria: false,
		hasActiveDataSource: true,
	});
	assert.equal(rules.vendas.registroAtivo, true);
	assert.equal(rules.vendas.coletaVendedor, true);
	assert.equal(rules.identificacao.chave, "CPF_CNPJ");
});

test("o payload grava o jsonb inteiro e não perde chave desconhecida", () => {
	const stored = { vendas: { registroAtivo: false }, outraChave: { x: 1 } } as unknown as Parameters<typeof buildPoiConfigurationPayload>[0]["stored"];
	const rules = resolvePoiRules({ poiConfiguracao: stored, poiConfirmacaoValorObrigatoria: false, hasActiveDataSource: false });
	const payload = buildPoiConfigurationPayload({
		stored,
		rules: { ...rules, vendas: { registroAtivo: true, coletaVendedor: true }, identificacao: { chave: "CPF_CNPJ" } },
	});
	assert.deepEqual(payload.vendas, { registroAtivo: true, coletaVendedor: true });
	assert.deepEqual(payload.identificacao, { chave: "CPF_CNPJ" });
	assert.deepEqual(payload.cadastro, rules.cadastro);
	assert.deepEqual((payload as unknown as { outraChave: unknown }).outraChave, { x: 1 });
});

test("campos do cadastro: adicionar não duplica, mover troca vizinhos, limites não mudam nada", () => {
	let surface: TPoiRegistrationSurfaceConfig = { fluxo: "COMPLETO", campos: [] };
	surface = addRegistrationField(surface, "a");
	surface = addRegistrationField(surface, "b");
	surface = addRegistrationField(surface, "a");
	assert.deepEqual(
		surface.campos.map((campo) => campo.campoId),
		["a", "b"],
	);

	surface = moveRegistrationField(surface, 1, -1);
	assert.deepEqual(
		surface.campos.map((campo) => campo.campoId),
		["b", "a"],
	);
	assert.equal(moveRegistrationField(surface, 0, -1), surface);
	assert.equal(moveRegistrationField(surface, 1, 1), surface);

	surface = setRegistrationFieldRequired(surface, "a", true);
	assert.equal(surface.campos.find((campo) => campo.campoId === "a")?.obrigatorio, true);

	surface = removeRegistrationField(surface, "b");
	assert.deepEqual(surface.campos, [{ campoId: "a", obrigatorio: true }]);
});

test("o salvar grava o jsonb e a coluna da conferência juntos", () => {
	const rules = resolvePoiRules({ poiConfiguracao: null, poiConfirmacaoValorObrigatoria: false, hasActiveDataSource: false });
	const update = buildPoiRulesUpdate({ stored: null, rules: { ...rules, poiConfirmacaoValorObrigatoria: true } });
	assert.equal(update.poiConfirmacaoValorObrigatoria, true);
	assert.equal(update.poiConfiguracao.vendas.registroAtivo, true);
	// A coluna não vaza para dentro do jsonb.
	assert.equal("poiConfirmacaoValorObrigatoria" in update.poiConfiguracao, false);
});

test("rascunho igual ao gravado não pede para salvar", () => {
	const rules = resolvePoiRules({ poiConfiguracao: null, poiConfirmacaoValorObrigatoria: false, hasActiveDataSource: false });
	assert.equal(
		arePoiRulesEqual(rules, resolvePoiRules({ poiConfiguracao: null, poiConfirmacaoValorObrigatoria: false, hasActiveDataSource: false })),
		true,
	);
	assert.equal(arePoiRulesEqual(rules, { ...rules, identificacao: { chave: "CPF_CNPJ" } }), false);
});

test("resumo do atalho: vendedor só aparece com venda registrada", () => {
	const rules = resolvePoiRules({
		poiConfiguracao: { vendas: { registroAtivo: false, coletaVendedor: true } },
		poiConfirmacaoValorObrigatoria: false,
		hasActiveDataSource: false,
	});
	assert.equal(describePoiRules({ rules }), "Só cashback · identifica por telefone");
	assert.equal(
		describePoiRules({ rules: { ...rules, vendas: { registroAtivo: true, coletaVendedor: true }, poiConfirmacaoValorObrigatoria: true } }),
		"Registra a venda · valor conferido com senha · pede vendedor · identifica por telefone",
	);
});
