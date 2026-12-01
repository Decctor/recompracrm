import assert from "node:assert/strict";
import test from "node:test";
import { maskPhoneForDisplay, resolveRewardProgress, summarizeExpiringBalance } from "./club-profile";

test("telefone mascarado: DDD e quatro finais, com ou sem 55", () => {
	assert.equal(maskPhoneForDisplay("(64) 99666-3830"), "(64) •••••-3830");
	assert.equal(maskPhoneForDisplay("5564996663830"), "(64) •••••-3830");
	assert.equal(maskPhoneForDisplay("6436663830"), "(64) ••••-3830");
	assert.equal(maskPhoneForDisplay(""), "");
	assert.equal(maskPhoneForDisplay(null), "");
});

test("saldo a vencer: soma só o que vence dentro da janela, a partir de agora", () => {
	const now = new Date("2026-12-01T12:00:00Z");
	const summary = summarizeExpiringBalance({
		now,
		accumulations: [
			{ valorRestante: 10, expiracaoData: "2026-12-10T00:00:00Z" },
			{ valorRestante: 5, expiracaoData: "2026-12-05T00:00:00Z" },
			{ valorRestante: 7, expiracaoData: "2027-03-01T00:00:00Z" }, // fora da janela
			{ valorRestante: 3, expiracaoData: "2026-11-30T00:00:00Z" }, // já venceu
			{ valorRestante: 0, expiracaoData: "2026-12-02T00:00:00Z" }, // consumido
			{ valorRestante: 9, expiracaoData: null }, // sem validade
		],
	});
	assert.equal(summary?.valor, 15);
	assert.equal(summary?.primeiraExpiracao.toISOString(), "2026-12-05T00:00:00.000Z");
	assert.equal(summarizeExpiringBalance({ now, accumulations: [] }), null);
});

test("recompensas: o que o saldo paga e quanto falta para a próxima", () => {
	const rewards = [
		{ id: "c", titulo: "Caneca", valor: 200, imagemCapaUrl: null },
		{ id: "a", titulo: "Café", valor: 50, imagemCapaUrl: null },
		{ id: "b", titulo: "Bolo", valor: 120, imagemCapaUrl: null },
	];
	const progress = resolveRewardProgress({ rewards, saldo: 80 });
	assert.deepEqual(
		progress.disponiveis.map((reward) => reward.id),
		["a"],
	);
	assert.equal(progress.proxima?.recompensa.id, "b");
	assert.equal(progress.proxima?.faltam, 40);
	assert.ok(Math.abs((progress.proxima?.progresso ?? 0) - 80 / 120) < 1e-9);

	const all = resolveRewardProgress({ rewards, saldo: 500 });
	assert.equal(all.disponiveis.length, 3);
	assert.equal(all.proxima, null);
	assert.deepEqual(resolveRewardProgress({ rewards: [], saldo: 10 }), { disponiveis: [], proxima: null });
});
