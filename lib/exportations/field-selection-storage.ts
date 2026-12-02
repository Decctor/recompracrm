/**
 * Última escolha de campos de uma exportação, guardada no navegador por tela. É conveniência de
 * quem exporta: pode voltar vazia (janela anônima, dados limpos) e a tela cai no padrão. Nunca
 * confie nela para permissão — quem lê normaliza contra os campos permitidos.
 */
const STORAGE_PREFIX = "ampmais:export-fields:v1";

export function readStoredExportFields(scope: string): string[] | null {
	try {
		const raw = window.localStorage.getItem(`${STORAGE_PREFIX}:${scope}`);
		if (!raw) return null;
		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return null;
		return parsed.filter((item): item is string => typeof item === "string");
	} catch {
		return null;
	}
}

export function writeStoredExportFields(scope: string, keys: string[]) {
	try {
		window.localStorage.setItem(`${STORAGE_PREFIX}:${scope}`, JSON.stringify(keys));
	} catch {
		// Armazenamento bloqueado: a escolha só não sobrevive ao fechamento do modal.
	}
}

export function clearStoredExportFields(scope: string) {
	try {
		window.localStorage.removeItem(`${STORAGE_PREFIX}:${scope}`);
	} catch {
		// idem
	}
}
