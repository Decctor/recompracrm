import assert from "node:assert/strict";
import { test } from "node:test";
import { isOrphanFiscalDraft, resolveOrphanDraftAutoRetryWindow } from "./orphan-draft";

const NOW = new Date("2026-12-11T19:30:00.000Z");
const minutesAgo = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

test("rascunho órfão: só RASCUNHO e só depois de 15 minutos", () => {
	assert.equal(isOrphanFiscalDraft({ statusInterno: "RASCUNHO", dataInsercao: minutesAgo(14) }, NOW), false);
	assert.equal(isOrphanFiscalDraft({ statusInterno: "RASCUNHO", dataInsercao: minutesAgo(15) }, NOW), true);
	assert.equal(isOrphanFiscalDraft({ statusInterno: "RASCUNHO", dataInsercao: minutesAgo(60 * 24 * 90) }, NOW), true);
	for (const statusInterno of ["PRONTO_PARA_ENVIO", "EM_PROCESSAMENTO", "ERRO", "AUTORIZADO"]) {
		assert.equal(isOrphanFiscalDraft({ statusInterno, dataInsercao: minutesAgo(60) }, NOW), false);
	}
});

test("reenvio automático: de 7 dias atrás até 15 minutos atrás", () => {
	const window = resolveOrphanDraftAutoRetryWindow(NOW);
	assert.equal(window.newest.toISOString(), "2026-12-11T19:15:00.000Z");
	assert.equal(window.oldest.toISOString(), "2026-12-04T19:30:00.000Z");
});
