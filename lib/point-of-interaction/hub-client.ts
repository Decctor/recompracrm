/**
 * Leituras puras do card de cliente do hub do ponto de interação: as últimas movimentações de
 * saldo (acúmulo e resgate da mesma venda numa linha só) e as recompensas ao alcance do saldo.
 */

export type TPoiHubClientMovementSource = {
	id: string;
	vendaId: string | null;
	tipo: string;
	/** Positivo no ACÚMULO, negativo no RESGATE (como gravado). */
	valor: number;
	data: Date;
	/** Valor final da venda ligada, quando há venda. */
	vendaValorTotal: number | null;
	recompensa: { titulo: string; quantidade: number } | null;
	recompensaAvulsaDescricao: string | null;
};

export type TPoiHubClientMovement = {
	id: string;
	data: Date;
	vendaId: string | null;
	vendaValorTotal: number | null;
	cashbackGerado: number;
	saldoUsado: number;
	/** O que saiu pelo saldo: títulos das recompensas ou a descrição da avulsa. */
	recompensaDescricao: string | null;
};

function round2(value: number) {
	return Math.round(value * 100) / 100;
}

export function mergePoiHubClientMovements(rows: TPoiHubClientMovementSource[], limit: number): TPoiHubClientMovement[] {
	const byKey = new Map<string, TPoiHubClientMovement & { prizes: string[] }>();
	for (const row of rows) {
		if (row.tipo !== "ACÚMULO" && row.tipo !== "RESGATE") continue;
		const key = row.vendaId ? `venda:${row.vendaId}` : `transacao:${row.id}`;
		const current = byKey.get(key) ?? {
			id: key,
			data: row.data,
			vendaId: row.vendaId,
			vendaValorTotal: row.vendaValorTotal,
			cashbackGerado: 0,
			saldoUsado: 0,
			recompensaDescricao: null,
			prizes: [],
		};
		if (row.data.getTime() > current.data.getTime()) current.data = row.data;
		if (row.tipo === "ACÚMULO") current.cashbackGerado = round2(current.cashbackGerado + row.valor);
		else current.saldoUsado = round2(current.saldoUsado + Math.abs(row.valor));
		if (row.recompensa) current.prizes.push(row.recompensa.quantidade > 1 ? `${row.recompensa.titulo} ×${row.recompensa.quantidade}` : row.recompensa.titulo);
		if (row.recompensaAvulsaDescricao) current.prizes.push(row.recompensaAvulsaDescricao);
		byKey.set(key, current);
	}

	return [...byKey.values()]
		.sort((a, b) => b.data.getTime() - a.data.getTime())
		.slice(0, limit)
		.map(({ prizes, ...movement }) => ({ ...movement, recompensaDescricao: prizes.length > 0 ? prizes.join(", ") : null }));
}

export type TPoiHubPrizeSource = { id: string; titulo: string; valor: number; imagemCapaUrl: string | null };
export type TPoiHubPrizeReach = TPoiHubPrizeSource & { disponivel: boolean; valorFaltante: number };

/**
 * As recompensas que o saldo já paga vêm primeiro (da mais barata para a mais cara); depois as que
 * estão mais perto, pelo que falta. Assim o card mostra o que dá para resgatar agora e a próxima meta.
 */
export function resolvePoiHubPrizeReach(prizes: TPoiHubPrizeSource[], saldoDisponivel: number, limit: number): TPoiHubPrizeReach[] {
	const withReach = prizes.map((prize) => ({
		...prize,
		disponivel: saldoDisponivel >= prize.valor,
		valorFaltante: round2(Math.max(0, prize.valor - saldoDisponivel)),
	}));
	const available = withReach.filter((prize) => prize.disponivel).sort((a, b) => a.valor - b.valor);
	const pending = withReach.filter((prize) => !prize.disponivel).sort((a, b) => a.valorFaltante - b.valorFaltante);
	return [...available, ...pending].slice(0, limit);
}
