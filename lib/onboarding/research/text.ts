/** Sem acento e em minúsculas, para comparar nomes. */
export function normalizeText(value: string) {
	return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
