import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HELP_GUIDES, type THelpGuide } from "@/app/_content/help-guides";
import {
	describeHelpGuideMaterial,
	formatHelpGuideDuration,
	helpGuideDownloadUrl,
	resolveHelpGuideMaterials,
	resolveHelpGuides,
	versionHelpGuideUrl,
} from "./guides";

const mixed: THelpGuide = {
	modulo: "PONTO_DE_INTERACAO",
	titulo: "Guia",
	descricao: "",
	atualizadoEm: "2026-12-01",
	materiais: [
		{ tipo: "PDF", terminologia: "DINHEIRO", url: "https://x/reais.pdf", paginas: 3 },
		{ tipo: "PDF", terminologia: "PONTOS", url: "https://x/pontos.pdf", paginas: 3 },
		{ tipo: "VIDEO", fonte: { provedor: "MUX", playbackId: "abc" }, duracaoSegundos: 150 },
	],
};

describe("resolveHelpGuideMaterials", () => {
	it("keeps the materials for every program plus the ones for the organization's terminology", () => {
		const pontos = resolveHelpGuideMaterials(mixed, "PONTOS");
		assert.deepEqual(
			pontos.map((m) => (m.tipo === "PDF" ? m.url : m.tipo)),
			["https://x/pontos.pdf", "VIDEO"],
		);
	});

	it("falls back to the edition in reais when the program is unknown", () => {
		const unknown = resolveHelpGuideMaterials(mixed, null);
		assert.deepEqual(
			unknown.map((m) => (m.tipo === "PDF" ? m.url : m.tipo)),
			["https://x/reais.pdf", "VIDEO"],
		);
	});
});

describe("resolveHelpGuides", () => {
	it("drops a guide that has no material for the organization", () => {
		const ids = ["poi-consultar-cliente", "poi-venda-desconto"] as const;
		assert.deepEqual(
			resolveHelpGuides(ids, "PONTOS").map((g) => g.id),
			["poi-consultar-cliente"],
		);
		assert.deepEqual(
			resolveHelpGuides(ids, "DINHEIRO").map((g) => g.id),
			["poi-consultar-cliente", "poi-venda-desconto"],
		);
	});

	it("keeps the order the screen asked for", () => {
		const ids = ["estoque-recontagem", "estoque-acompanhar"] as const;
		assert.deepEqual(
			resolveHelpGuides(ids).map((g) => g.id),
			["estoque-recontagem", "estoque-acompanhar"],
		);
	});
});

describe("catalog", () => {
	it("gives every guide at least one material and a valid date", () => {
		for (const [id, guide] of Object.entries(HELP_GUIDES) as [string, THelpGuide][]) {
			assert.ok(guide.materiais.length > 0, `${id} has no material`);
			assert.match(guide.atualizadoEm, /^\d{4}-\d{2}-\d{2}$/, `${id} atualizadoEm`);
		}
	});

	it("never offers two materials of the same kind to the same program", () => {
		for (const [id, guide] of Object.entries(HELP_GUIDES) as [string, THelpGuide][])
			for (const terminologia of ["DINHEIRO", "PONTOS"] as const) {
				const kinds = resolveHelpGuideMaterials(guide, terminologia).map((m) => m.tipo);
				assert.equal(new Set(kinds).size, kinds.length, `${id} (${terminologia}) repeats a kind`);
			}
	});
});

describe("urls", () => {
	it("versions the url and builds a named download", () => {
		assert.equal(versionHelpGuideUrl("https://x/a.pdf", "2026-12-02"), "https://x/a.pdf?v=2026-12-02");
		assert.equal(
			helpGuideDownloadUrl("https://x/a.pdf", "Recontar o estoque", "2026-12-02"),
			"https://x/a.pdf?v=2026-12-02&download=Recontar%20o%20estoque.pdf",
		);
	});
});

describe("describeHelpGuideMaterial", () => {
	it("says the format and the size", () => {
		assert.equal(describeHelpGuideMaterial({ tipo: "PDF", url: "", paginas: 1 }), "PDF · 1 página");
		assert.equal(describeHelpGuideMaterial({ tipo: "PDF", url: "", paginas: 3 }), "PDF · 3 páginas");
		assert.equal(describeHelpGuideMaterial({ tipo: "VIDEO", fonte: { provedor: "ARQUIVO", url: "" }, duracaoSegundos: 150 }), "Vídeo · 3 min");
		assert.equal(describeHelpGuideMaterial({ tipo: "PAGINA", href: "/help/x", tempoLeitura: "2 min" }), "Tutorial · 2 min de leitura");
		assert.equal(formatHelpGuideDuration(40), "40 s");
	});
});
