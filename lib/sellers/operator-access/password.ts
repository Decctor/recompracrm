import { OPERATOR_ACCESS_PASSWORD_PATTERN } from "./template";

/**
 * A senha de operador é, ao mesmo tempo, o identificador do operador (o caixa, o ponto de interação
 * e a aprovação por PIN procuram o vendedor por ela na organização) e o que prova que é ele na
 * página do ranking. Por isso continua com 5 dígitos e única na loja; o que muda é que ela não pode
 * ser adivinhável.
 *
 * Puro e seguro para o cliente: o modal usa a mesma regra para avisar "senha fraca".
 */
export const OPERATOR_PASSWORD_LENGTH = 5;

/**
 * Abaixo disso a senha parece a sequência dos convites (`00001`, `00002`…), que dava a cada vendedor
 * a posição dele na equipe. O sorteio nunca gera esses valores.
 */
export const OPERATOR_PASSWORD_MIN_VALUE = 1000;

export type TOperatorPasswordWeakness = "FORMATO" | "SEQUENCIA_CADASTRO" | "REPETIDA" | "ESCADA";

function isStepRun(digits: number[], step: 1 | -1) {
	return digits.every((digit, index) => index === 0 || digit - digits[index - 1] === step);
}

/** Por que a senha é fraca, ou null. A ordem importa só para a mensagem. */
export function resolveOperatorPasswordWeakness(password: string): TOperatorPasswordWeakness | null {
	const value = password.trim();
	if (!OPERATOR_ACCESS_PASSWORD_PATTERN.test(value)) return "FORMATO";
	if (Number(value) < OPERATOR_PASSWORD_MIN_VALUE) return "SEQUENCIA_CADASTRO";
	const digits = value.split("").map(Number);
	if (digits.every((digit) => digit === digits[0])) return "REPETIDA";
	if (isStepRun(digits, 1) || isStepRun(digits, -1)) return "ESCADA";
	return null;
}

export function isWeakOperatorPassword(password: string) {
	return resolveOperatorPasswordWeakness(password) !== null;
}

export const OPERATOR_PASSWORD_WEAKNESS_MESSAGES: Record<TOperatorPasswordWeakness, string> = {
	FORMATO: "A senha do operador precisa ter 5 dígitos.",
	SEQUENCIA_CADASTRO: "Senha fraca: começa com 00 e parece a ordem de cadastro.",
	REPETIDA: "Senha fraca: todos os dígitos são iguais.",
	ESCADA: "Senha fraca: os dígitos estão em sequência.",
};

/**
 * Sorteia uma senha forte que não esteja em `taken`. `randomInt` recebe a fonte de aleatoriedade de
 * fora para o teste e para o servidor usar `crypto.randomInt` (Math.random é previsível).
 */
export function drawOperatorPassword({
	taken,
	randomInt,
	maxAttempts = 200,
}: {
	taken: ReadonlySet<string>;
	/** Inteiro em [min, max). */
	randomInt: (min: number, max: number) => number;
	maxAttempts?: number;
}): string {
	const max = 10 ** OPERATOR_PASSWORD_LENGTH;
	for (let attempt = 0; attempt < maxAttempts; attempt++) {
		const candidate = String(randomInt(OPERATOR_PASSWORD_MIN_VALUE, max)).padStart(OPERATOR_PASSWORD_LENGTH, "0");
		if (isWeakOperatorPassword(candidate) || taken.has(candidate)) continue;
		return candidate;
	}
	throw new Error("Não foi possível sortear uma senha de operador livre nesta organização.");
}
