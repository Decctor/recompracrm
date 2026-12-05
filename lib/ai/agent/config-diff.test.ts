import assert from "node:assert/strict";
import { test } from "node:test";
import { countConfigChanges } from "./config-diff";

test("igual não conta nada", () => {
	assert.equal(countConfigChanges({ a: { b: [1, 2] } }, { a: { b: [1, 2] } }), 0);
});

test("cada folha alterada é uma mudança, por mais funda que esteja", () => {
	const before = { ferramentas: { catalogo: { habilitada: false } }, comercial: { estoque: { visibilidade: "OCULTO" } } };
	const after = { ferramentas: { catalogo: { habilitada: true } }, comercial: { estoque: { visibilidade: "QUANTIDADE" } } };
	assert.equal(countConfigChanges(before, after), 2);
});

test("tirar o primeiro de três ids é uma mudança, não três", () => {
	assert.equal(countConfigChanges(["a", "b", "c"], ["b", "c"]), 1);
	assert.equal(countConfigChanges(["a"], ["b"]), 2);
});

test("assunto novo conta um; editar o título de outro conta mais um", () => {
	const before = [{ titulo: "Horário", ativo: true }];
	const after = [
		{ titulo: "Horário de funcionamento", ativo: true },
		{ titulo: "", ativo: true },
	];
	assert.equal(countConfigChanges(before, after), 2);
});

test("marcar para remover conta como uma mudança", () => {
	assert.equal(countConfigChanges([{ id: "1", titulo: "x" }], [{ id: "1", titulo: "x", deletar: true }]), 1);
});
