import assert from "node:assert/strict";
import test from "node:test";
import { classifyBlingSaleSituacao } from "./mappers";

test("stress: Atendido by valor wins over the Em aberto default id; Em aberto never counts", () => {
	const atendido = classifyBlingSaleSituacao({ id: 9, valor: 1, nome: null });
	assert.deepEqual(classifyBlingSaleSituacao({ id: 6, valor: 1, nome: null }), atendido);
	const emAberto = classifyBlingSaleSituacao({ id: 6, valor: 0, nome: "Em aberto" });
	assert.notDeepEqual(emAberto, atendido);
	assert.deepEqual(classifyBlingSaleSituacao({ id: 12345, valor: 0, nome: "Em aberto" }), emAberto);
	assert.deepEqual(classifyBlingSaleSituacao({ id: null, valor: 0, nome: null }), emAberto);
});
