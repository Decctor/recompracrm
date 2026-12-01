/**
 * Regras de apresentação do extrato do clube (perfil público do cliente). Puras e testadas: a
 * página só junta os dados e desenha.
 */

/**
 * Telefone mascarado: "(64) •••••-3830". O perfil é aberto por link pessoal, que pode ser
 * repassado; o DDD e os quatro finais bastam para o cliente reconhecer o próprio número.
 */
export function maskPhoneForDisplay(phone: string | null | undefined): string {
	const digits = (phone ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
	if (digits.length < 10) return "";
	const ddd = digits.slice(0, 2);
	const last = digits.slice(-4);
	const hidden = "•".repeat(digits.length - 6);
	return `(${ddd}) ${hidden}-${last}`;
}

export type TClubAccumulation = {
	valorRestante: number;
	expiracaoData: Date | string | null;
};

/**
 * Quanto do saldo vence na janela, e quando vence a primeira parte. É a pergunta que mais faz o
 * cliente voltar: "tenho X para usar até dia tal".
 */
export function summarizeExpiringBalance({
	accumulations,
	now = new Date(),
	windowDays = 30,
}: {
	accumulations: TClubAccumulation[];
	now?: Date;
	windowDays?: number;
}): { valor: number; primeiraExpiracao: Date } | null {
	const windowEnd = new Date(now.getTime() + windowDays * 24 * 60 * 60 * 1000);
	let valor = 0;
	let primeiraExpiracao: Date | null = null;
	for (const accumulation of accumulations) {
		if (!accumulation.expiracaoData || accumulation.valorRestante <= 0) continue;
		const expiration = new Date(accumulation.expiracaoData);
		if (Number.isNaN(expiration.getTime()) || expiration <= now || expiration > windowEnd) continue;
		valor += accumulation.valorRestante;
		if (!primeiraExpiracao || expiration < primeiraExpiracao) primeiraExpiracao = expiration;
	}
	return primeiraExpiracao && valor > 0 ? { valor, primeiraExpiracao } : null;
}

export type TClubReward = { id: string; titulo: string; valor: number; imagemCapaUrl: string | null };

/**
 * O que o saldo já paga e quanto falta para a próxima recompensa — o lugar do antigo "ranking",
 * que dizia ao cliente em que posição ele estava e não o que fazer com o saldo.
 */
export function resolveRewardProgress({ rewards, saldo }: { rewards: TClubReward[]; saldo: number }) {
	const sorted = [...rewards].sort((a, b) => a.valor - b.valor);
	const available = sorted.filter((reward) => reward.valor <= saldo);
	const next = sorted.find((reward) => reward.valor > saldo) ?? null;
	return {
		disponiveis: available,
		proxima: next
			? { recompensa: next, faltam: next.valor - saldo, progresso: next.valor > 0 ? Math.max(0, Math.min(1, saldo / next.valor)) : 0 }
			: null,
	};
}
