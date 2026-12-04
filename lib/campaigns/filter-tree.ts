import type {
	TCampaignFilterCondition,
	TCampaignFilterLogicOperatorEnum,
	TCampaignFilters,
	TCampaignFilterTreeNode,
	TCampaignFiltersTree,
} from "@/schemas/campaigns";

/**
 * Operações puras sobre a árvore de filtros de campanha/público, usadas pelos dois state hooks e
 * pela prévia. Toda função devolve uma árvore nova; a raiz é sempre um GRUPO.
 *
 * O schema exige que um grupo NÃO tenha exatamente um item. Em vez de desabilitar botões (o que a
 * tela só explicava num tooltip, invisível no tablet), as operações mantêm a regra sozinhas:
 * - virar NÃO um grupo com vários itens embrulha os itens num subgrupo com o operador anterior;
 * - adicionar a um NÃO que já tem item coloca o novo item dentro do subgrupo (ou cria um QUALQUER
 *   com os dois), porque "exceto quem atende a qualquer um destes" é o que se quer ao excluir mais
 *   de um critério;
 * - sair do NÃO desembrulha o subgrupo criado acima.
 */

/** Lista de índices a partir da raiz. [] = raiz; [0, 2] = raiz.itens[0].itens[2]. */
export type TFilterTreePath = number[];

type TGroupNode = TCampaignFiltersTree | Extract<TCampaignFilterTreeNode, { tipo: "GRUPO" }>;
type TAnyNode = TCampaignFiltersTree | TCampaignFilterTreeNode;

export function createEmptyFiltersTree(): TCampaignFiltersTree {
	return { tipo: "GRUPO", operador: "AND", itens: [] };
}

/** Substitui o nó em `path` pelo retorno de `updater` (null remove). A raiz nunca deixa de ser GRUPO. */
export function mapFilterTreeAt(
	root: TCampaignFiltersTree,
	path: TFilterTreePath,
	updater: (node: TAnyNode) => TAnyNode | null,
): TCampaignFiltersTree {
	if (path.length === 0) {
		const updated = updater(root);
		if (!updated || updated.tipo !== "GRUPO") return root;
		return updated as TCampaignFiltersTree;
	}

	const [head, ...rest] = path;
	const child = root.itens[head];
	if (child === undefined) return root;

	const nextItens = [...root.itens];
	if (rest.length === 0) {
		const replaced = updater(child);
		if (replaced === null) nextItens.splice(head, 1);
		else nextItens[head] = replaced as TCampaignFilterTreeNode;
		return { ...root, itens: nextItens };
	}

	if (child.tipo !== "GRUPO") return root;
	nextItens[head] = mapFilterTreeAt(child as TCampaignFiltersTree, rest, updater) as TCampaignFilterTreeNode;
	return { ...root, itens: nextItens };
}

function appendToGroup(group: TGroupNode, node: TCampaignFilterTreeNode): TGroupNode {
	if (group.operador !== "NOT" || group.itens.length === 0) return { ...group, itens: [...group.itens, node] };

	const [only] = group.itens;
	if (only.tipo === "GRUPO" && only.operador !== "NOT") {
		return { ...group, itens: [{ ...only, itens: [...only.itens, node] }] };
	}
	return { ...group, itens: [{ tipo: "GRUPO", operador: "OR", itens: [only, node] }] };
}

export function addConditionToFilterTree(root: TCampaignFiltersTree, path: TFilterTreePath, condicao: TCampaignFilterCondition) {
	return mapFilterTreeAt(root, path, (node) => (node.tipo === "GRUPO" ? appendToGroup(node, { tipo: "CONDICAO", condicao }) : node));
}

export function addGroupToFilterTree(root: TCampaignFiltersTree, path: TFilterTreePath, operador: TCampaignFilterLogicOperatorEnum) {
	return mapFilterTreeAt(root, path, (node) => (node.tipo === "GRUPO" ? appendToGroup(node, { tipo: "GRUPO", operador, itens: [] }) : node));
}

export function setFilterGroupOperator(root: TCampaignFiltersTree, path: TFilterTreePath, operador: TCampaignFilterLogicOperatorEnum) {
	return mapFilterTreeAt(root, path, (node) => {
		if (node.tipo !== "GRUPO" || node.operador === operador) return node;

		if (operador === "NOT") {
			if (node.itens.length <= 1) return { ...node, operador };
			return { ...node, operador, itens: [{ tipo: "GRUPO", operador: node.operador, itens: node.itens }] };
		}

		// Saindo do NÃO: um subgrupo único (o que o embrulho criou) volta a ser o próprio grupo.
		const [only] = node.itens;
		if (node.operador === "NOT" && node.itens.length === 1 && only.tipo === "GRUPO" && only.operador !== "NOT") {
			return { ...node, operador, itens: only.itens };
		}
		return { ...node, operador };
	});
}

/** Um grupo que o servidor recusaria: E/OU vazio (fora da raiz) ou NÃO sem exatamente um item. */
function isIncompleteGroup(group: TGroupNode, isRoot: boolean) {
	if (group.operador === "NOT") return group.itens.length !== 1;
	return group.itens.length === 0 && !isRoot;
}

/**
 * Árvore para a prévia: tira os grupos incompletos (o recém-criado, ainda vazio) em vez de mandar
 * ao servidor uma árvore que ele recusa com 400. Um grupo que fica incompleto por causa da poda
 * também sai. Devolve null quando não sobra filtro.
 */
export function pruneIncompleteFilterGroups(root: TCampaignFiltersTree): { filters: TCampaignFilters | null; prunedGroups: number } {
	let prunedGroups = 0;

	function prune(group: TGroupNode, isRoot: boolean): TGroupNode | null {
		const itens: TCampaignFilterTreeNode[] = [];
		for (const item of group.itens) {
			if (item.tipo !== "GRUPO") {
				itens.push(item);
				continue;
			}
			const pruned = prune(item, false);
			if (pruned) itens.push(pruned as TCampaignFilterTreeNode);
		}
		const next = { ...group, itens };
		if (isIncompleteGroup(next, isRoot)) {
			if (!isRoot || next.itens.length > 0) prunedGroups += 1;
			return null;
		}
		return next;
	}

	const pruned = prune(root, true);
	if (!pruned || pruned.itens.length === 0) return { filters: null, prunedGroups };
	return { filters: pruned as unknown as TCampaignFilters, prunedGroups };
}

export type TFilterTreeIssue = { path: TFilterTreePath; message: string };

/** Problemas que impedem salvar, com o caminho do grupo para a tela destacá-lo. */
export function listFilterTreeIssues(root: TCampaignFiltersTree): TFilterTreeIssue[] {
	const issues: TFilterTreeIssue[] = [];
	function walk(group: TGroupNode, path: TFilterTreePath) {
		const isRoot = path.length === 0;
		if (group.operador === "NOT" && group.itens.length === 0 && !isRoot) {
			issues.push({ path, message: "Um grupo EXCETO está vazio. Adicione o filtro a excluir ou remova o grupo." });
		} else if (group.operador !== "NOT" && group.itens.length === 0 && !isRoot) {
			issues.push({ path, message: "Um grupo está vazio. Adicione um filtro a ele ou remova o grupo." });
		}
		group.itens.forEach((item, index) => {
			if (item.tipo === "GRUPO") walk(item, [...path, index]);
		});
	}
	walk(root, []);
	return issues;
}
