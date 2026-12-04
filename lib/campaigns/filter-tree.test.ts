import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CampaignFiltersSchema, type TCampaignFilterCondition, type TCampaignFilterTreeNode, type TCampaignFiltersTree } from "@/schemas/campaigns";
import {
	addConditionToFilterTree,
	addGroupToFilterTree,
	listFilterTreeIssues,
	pruneIncompleteFilterGroups,
	setFilterGroupOperator,
} from "./filter-tree";

const tag = (id: string): TCampaignFilterCondition => ({ tipo: "TAG", configuracao: { tagIds: [id] } });
const leaf = (id: string): TCampaignFilterTreeNode => ({ tipo: "CONDICAO", condicao: tag(id) });
const root = (operador: "AND" | "OR" | "NOT", itens: TCampaignFilterTreeNode[]): TCampaignFiltersTree => ({ tipo: "GRUPO", operador, itens });

describe("setFilterGroupOperator", () => {
	it("virar EXCETO um grupo com vários itens embrulha os itens com o operador anterior", () => {
		const tree = root("AND", [{ tipo: "GRUPO", operador: "OR", itens: [leaf("a"), leaf("b")] }]);
		const next = setFilterGroupOperator(tree, [0], "NOT");
		assert.deepEqual(next.itens[0], { tipo: "GRUPO", operador: "NOT", itens: [{ tipo: "GRUPO", operador: "OR", itens: [leaf("a"), leaf("b")] }] });
		assert.equal(CampaignFiltersSchema.safeParse(next).success, true);
	});

	it("sair do EXCETO desembrulha o subgrupo único", () => {
		const tree = root("AND", [{ tipo: "GRUPO", operador: "NOT", itens: [{ tipo: "GRUPO", operador: "OR", itens: [leaf("a"), leaf("b")] }] }]);
		const next = setFilterGroupOperator(tree, [0], "AND");
		assert.deepEqual(next.itens[0], { tipo: "GRUPO", operador: "AND", itens: [leaf("a"), leaf("b")] });
	});

	it("funciona na raiz", () => {
		const next = setFilterGroupOperator(root("AND", [leaf("a"), leaf("b")]), [], "NOT");
		assert.equal(next.operador, "NOT");
		assert.equal(next.itens.length, 1);
	});
});

describe("adicionar a um grupo EXCETO", () => {
	it("o segundo filtro forma um QUALQUER com o primeiro", () => {
		const tree = root("AND", [{ tipo: "GRUPO", operador: "NOT", itens: [leaf("a")] }]);
		const next = addConditionToFilterTree(tree, [0], tag("b"));
		assert.deepEqual(next.itens[0], { tipo: "GRUPO", operador: "NOT", itens: [{ tipo: "GRUPO", operador: "OR", itens: [leaf("a"), leaf("b")] }] });
		assert.equal(CampaignFiltersSchema.safeParse(next).success, true);
	});

	it("o terceiro entra no subgrupo existente", () => {
		const tree = root("AND", [{ tipo: "GRUPO", operador: "NOT", itens: [{ tipo: "GRUPO", operador: "AND", itens: [leaf("a"), leaf("b")] }] }]);
		const next = addConditionToFilterTree(tree, [0], tag("c"));
		assert.deepEqual(next.itens[0], {
			tipo: "GRUPO",
			operador: "NOT",
			itens: [{ tipo: "GRUPO", operador: "AND", itens: [leaf("a"), leaf("b"), leaf("c")] }],
		});
	});

	it("subgrupo em EXCETO vazio vira o item único", () => {
		const next = addGroupToFilterTree(root("NOT", []), [], "AND");
		assert.deepEqual(next.itens, [{ tipo: "GRUPO", operador: "AND", itens: [] }]);
	});
});

describe("pruneIncompleteFilterGroups", () => {
	it("tira o grupo vazio da prévia e conta quantos saíram", () => {
		const { filters, prunedGroups } = pruneIncompleteFilterGroups(root("AND", [leaf("a"), { tipo: "GRUPO", operador: "AND", itens: [] }]));
		assert.deepEqual(filters, root("AND", [leaf("a")]));
		assert.equal(prunedGroups, 1);
		assert.equal(CampaignFiltersSchema.safeParse(filters).success, true);
	});

	it("um EXCETO que fica vazio pela poda também sai", () => {
		const tree = root("AND", [leaf("a"), { tipo: "GRUPO", operador: "NOT", itens: [{ tipo: "GRUPO", operador: "OR", itens: [] }] }]);
		const { filters, prunedGroups } = pruneIncompleteFilterGroups(tree);
		assert.deepEqual(filters, root("AND", [leaf("a")]));
		assert.equal(prunedGroups, 2);
	});

	it("sem filtro restante devolve null", () => {
		assert.equal(pruneIncompleteFilterGroups(root("AND", [{ tipo: "GRUPO", operador: "OR", itens: [] }])).filters, null);
		assert.equal(pruneIncompleteFilterGroups(root("AND", [])).filters, null);
	});
});

describe("listFilterTreeIssues", () => {
	it("aponta o caminho do grupo vazio", () => {
		const issues = listFilterTreeIssues(root("AND", [leaf("a"), { tipo: "GRUPO", operador: "OR", itens: [] }]));
		assert.deepEqual(
			issues.map((issue) => issue.path),
			[[1]],
		);
	});
});
