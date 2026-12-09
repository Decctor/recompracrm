import assert from "node:assert/strict";
import test from "node:test";
import { OrganizationResearchInputSchema } from "@/schemas/organization-research";
import {
	businessResearchFreshness,
	businessResearchKey,
	latestResearchResult,
	RESEARCH_ANALYSIS_RETRY_MS,
	RESEARCH_ANALYSIS_TTL_MS,
	RESEARCH_COLLECT_TTL_MS,
} from "./research-cache";
import { RESEARCH_PIPELINE_VERSION } from "./research-organization";

const parse = (overrides: Record<string, unknown>) =>
	OrganizationResearchInputSchema.parse({ nome: "Lojas Eduardo", localizacao: { cidade: "Ituiutaba", pais: "Brasil" }, ...overrides });

test("cache keys use the strongest identity: Google place, then @, then site, then name + city", () => {
	assert.equal(
		businessResearchKey(parse({ googlePlaceId: "ChIJcyvqJeExopQRApYoFtr506g", instagram: "lojaseduardo" })),
		"google:ChIJcyvqJeExopQRApYoFtr506g",
	);
	assert.equal(businessResearchKey(parse({ instagram: "@LojasEduardo" })), "instagram:lojaseduardo");
	assert.equal(businessResearchKey(parse({ site: "https://www.lojaseduardo.com.br/contato" })), "site:lojaseduardo.com.br");
	// The CNPJ comes before the name: two spellings of the same store share one row.
	assert.equal(businessResearchKey(parse({ cnpj: "55210882000101", nome: "Farteza" })), "cnpj:55210882000101");
	assert.equal(businessResearchKey(parse({ cnpj: "55210882000101", instagram: "farteza" })), "instagram:farteza", "a link the person chose wins");
	// Accents, case and punctuation do not create a second row for the same business.
	assert.equal(businessResearchKey(parse({ nome: "  Lójas  EDUARDO! " })), "nome:lojas eduardo|ituiutaba|brasil");
});

test("freshness: running lease blocks, stale collect or missing analysis asks for a run", () => {
	const now = new Date("2026-11-12T12:00:00Z");
	const ago = (ms: number) => new Date(now.getTime() - ms);
	const withModel = { analysis: true };
	const base = {
		status: "ANALISADO" as const,
		coletadoEm: ago(1000),
		analisadoEm: ago(1000),
		bloqueadoAte: null,
		dataAtualizacao: ago(1000),
		versaoPipeline: RESEARCH_PIPELINE_VERSION,
	};
	assert.equal(businessResearchFreshness(base, now, withModel).needsRun, false);
	assert.equal(businessResearchFreshness({ ...base, coletadoEm: ago(RESEARCH_COLLECT_TTL_MS + 1) }, now, withModel).needsRun, true);
	const staleAnalysis = { ...base, analisadoEm: ago(RESEARCH_ANALYSIS_TTL_MS + 1), dataAtualizacao: ago(RESEARCH_ANALYSIS_RETRY_MS) };
	assert.equal(businessResearchFreshness(staleAnalysis, now, withModel).needsRun, true);
	const running = businessResearchFreshness({ ...staleAnalysis, bloqueadoAte: new Date(now.getTime() + 60_000) }, now, withModel);
	assert.equal(running.running, true);
	assert.equal(running.needsRun, false);
	// An expired lease (a run that died) no longer blocks.
	assert.equal(businessResearchFreshness({ ...staleAnalysis, bloqueadoAte: ago(1) }, now, withModel).needsRun, true);
	// A fresh research made by an older pipeline lacks the new sources: it runs again.
	const old = businessResearchFreshness({ ...base, versaoPipeline: RESEARCH_PIPELINE_VERSION - 1 }, now, withModel);
	assert.deepEqual([old.outdated, old.needsRun], [true, true]);
});

test("freshness: without a model a fresh collect is enough; a failed analysis is retried at most hourly", () => {
	const now = new Date("2026-11-12T12:00:00Z");
	const ago = (ms: number) => new Date(now.getTime() - ms);
	const collected = {
		status: "COLETADO" as const,
		coletadoEm: ago(60_000),
		analisadoEm: null,
		bloqueadoAte: null,
		dataAtualizacao: ago(60_000),
		versaoPipeline: RESEARCH_PIPELINE_VERSION,
	};
	assert.equal(businessResearchFreshness(collected, now, { analysis: false }).needsRun, false);
	assert.equal(businessResearchFreshness(collected, now, { analysis: true }).needsRun, false);
	assert.equal(businessResearchFreshness({ ...collected, dataAtualizacao: ago(RESEARCH_ANALYSIS_RETRY_MS) }, now, { analysis: true }).needsRun, true);
});

test("the newest result wins: a fresh collect beats an older analysis", () => {
	const coleta = { tipo: "coleta" } as never;
	const analise = { tipo: "analise" } as never;
	const t = (iso: string) => new Date(iso);
	// The result comes back in the current shape (fields missing from old rows filled in).
	assert.deepEqual(latestResearchResult({ coleta, coletadoEm: t("2026-11-01"), analise, analisadoEm: t("2026-11-01") }), {
		tipo: "analise",
		perguntasClientes: [],
	});
	assert.deepEqual(latestResearchResult({ coleta, coletadoEm: t("2026-11-10"), analise, analisadoEm: t("2026-11-01") }), {
		tipo: "coleta",
		perguntasClientes: [],
	});
	assert.equal(latestResearchResult({ coleta: null, coletadoEm: null, analise: null, analisadoEm: null }), null);
});

test("own link: @handle, instagram URL or site; anything else is ignored", async () => {
	const { parseOwnLink } = await import("./own-link");
	assert.deepEqual(parseOwnLink("@Naruanna.Store"), { instagram: "naruanna.store" });
	assert.deepEqual(parseOwnLink("https://www.instagram.com/ummaisumhomem?igsh=x"), { instagram: "ummaisumhomem" });
	assert.deepEqual(parseOwnLink("ummaisumhomem"), { instagram: "ummaisumhomem" });
	assert.deepEqual(parseOwnLink("lojaseduardo.com.br"), { site: "https://lojaseduardo.com.br/" });
	assert.deepEqual(parseOwnLink("http://pizzariafavorita.com/cardapio"), { site: "https://pizzariafavorita.com/cardapio" });
	assert.equal(parseOwnLink("instagram.com/"), null);
	assert.equal(parseOwnLink("minha loja"), null);
	assert.equal(parseOwnLink(""), null);
});
