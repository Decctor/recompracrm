/**
 * Quantas mudanças separam a configuração salva da que está no menu, para o rodapé dizer "2
 * alterações não salvas". Conta folhas que mudaram, não objetos inteiros: ligar uma ferramenta e
 * mudar o estoque são duas mudanças, mesmo que o estoque more dentro de `comercial`.
 *
 * Listas de valores simples (ids de clientes, de pessoas fora da lista) contam por item que entrou
 * ou saiu, para tirar o primeiro de três não contar como três mudanças de posição. Listas de objetos
 * (assuntos, regras) contam por posição, e cada item a mais ou a menos é uma mudança.
 */
export function countConfigChanges(before: unknown, after: unknown): number {
	if (Object.is(before, after)) return 0;

	if (Array.isArray(before) && Array.isArray(after)) {
		const primitive = (value: unknown) => value === null || typeof value !== "object";
		if (before.every(primitive) && after.every(primitive)) {
			const previous = new Set(before);
			const next = new Set(after);
			let changes = 0;
			for (const value of next) if (!previous.has(value)) changes++;
			for (const value of previous) if (!next.has(value)) changes++;
			return changes;
		}
		let changes = Math.abs(before.length - after.length);
		for (let index = 0; index < Math.min(before.length, after.length); index++) changes += countConfigChanges(before[index], after[index]);
		return changes;
	}

	if (isPlainObject(before) && isPlainObject(after)) {
		let changes = 0;
		for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) changes += countConfigChanges(before[key], after[key]);
		return changes;
	}

	// `undefined` e ausente são a mesma coisa para o PUT.
	if (before === undefined || after === undefined) return before === after ? 0 : isEmptyLeaf(before ?? after) ? 0 : 1;
	return 1;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isEmptyLeaf(value: unknown) {
	return value === undefined || value === false;
}
