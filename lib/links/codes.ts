/**
 * Código público de um link: 10 caracteres de um alfabeto de 31, sem os que se confundem lidos ou
 * ditados (0/o, 1/l/i). Minúsculo para a busca não depender de caixa. 31^10 ≈ 8·10^14 (~49 bits):
 * não dá para adivinhar e ainda cabe num QR pequeno e numa mensagem.
 */
export const LINK_CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const LINK_CODE_LENGTH = 10;

const LINK_CODE_PATTERN = new RegExp(`^[${LINK_CODE_ALPHABET}]{${LINK_CODE_LENGTH}}$`);

/** Sorteio sem viés de módulo: descarta os bytes acima do maior múltiplo do alfabeto. */
export function generateLinkCode(randomBytes: (size: number) => Uint8Array = defaultRandomBytes): string {
	const alphabetSize = LINK_CODE_ALPHABET.length;
	const limit = Math.floor(256 / alphabetSize) * alphabetSize;
	let code = "";
	while (code.length < LINK_CODE_LENGTH) {
		for (const byte of randomBytes(LINK_CODE_LENGTH * 2)) {
			if (byte >= limit) continue;
			code += LINK_CODE_ALPHABET[byte % alphabetSize];
			if (code.length === LINK_CODE_LENGTH) break;
		}
	}
	return code;
}

/** Normaliza o que veio na URL (espaços, maiúsculas de quem digitou) e diz se pode ser um código. */
export function normalizeLinkCode(value: string | null | undefined): string | null {
	const normalized = (value ?? "").trim().toLowerCase();
	return LINK_CODE_PATTERN.test(normalized) ? normalized : null;
}

function defaultRandomBytes(size: number): Uint8Array {
	const bytes = new Uint8Array(size);
	crypto.getRandomValues(bytes);
	return bytes;
}
