import { normalizeText } from "./text";

type TNamedItem = { nome: string; descricao: string | null; preco: number | null; moeda: string | null };

/** Chave de comparação de nomes: sem acento, sem caixa, espaços simples. */
export const catalogNameKey = (nome: string) => normalizeText(nome).replace(/\s+/g, " ").trim();

const brl = (value: number) => value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Cardápios e tabelas repetem o nome para tamanhos ("Bacalhau à Portuguesa" de 400 g e de 200 g).
 * Cada variante ganha o próprio nome: a primeira frase curta da descrição ("400 gramas") ou, sem
 * ela, o preço. Altera os itens no lugar.
 */
export function distinguishVariants<T extends TNamedItem>(items: T[]) {
	const counts = new Map<string, number>();
	for (const item of items) counts.set(catalogNameKey(item.nome), (counts.get(catalogNameKey(item.nome)) ?? 0) + 1);
	for (const item of items) {
		if ((counts.get(catalogNameKey(item.nome)) ?? 0) < 2) continue;
		const lead = item.descricao?.split(/[.|;]/)[0].trim();
		const suffix = lead && lead.length <= 40 ? lead : item.preco !== null && item.moeda === "BRL" ? `R$ ${brl(item.preco)}` : null;
		if (suffix) item.nome = `${item.nome} (${suffix})`.slice(0, 200);
	}
	return items;
}
