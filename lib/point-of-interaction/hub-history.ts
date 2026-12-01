import { OPERATION_TIMEZONE } from "@/lib/operation-timezone";
import type { TPoiHubEventKindEnum } from "@/schemas/enums";

/**
 * Histórico "compactado" do hub do ponto de interação. Puro: recebe as linhas que a rota leu e
 * devolve eventos agrupados por dia.
 *
 * Uma venda do ponto de interação deixa rastro em até quatro tabelas — a venda, o ACÚMULO, os
 * RESGATEs e o resgate de cupom —, todas ligadas por `vendaId`. Para quem está no balcão, isso é uma
 * coisa só ("vendeu R$ 186,40 e ganhou R$ 9,32"), então vira um evento só. Sem venda, o evento é a
 * própria linha: a recompensa avulsa (um RESGATE sem venda), a solicitação rejeitada e o cadastro.
 *
 * Depois, as vendas que só pontuaram do mesmo cliente no mesmo dia viram um grupo — "3 vendas de
 * Pedro Lima" em vez de três linhas iguais.
 */

export type TPoiHubPerson = { id: string; nome: string };

export type TPoiHubSaleSource = {
	id: string;
	data: Date;
	/** Valor final pago (`sales.valorTotal`). */
	valorTotal: number;
	/** Saldo usado + desconto de cupom (`sales.descontosTotal`). */
	descontosTotal: number;
	cliente: TPoiHubPerson | null;
	operador: TPoiHubPerson | null;
};

export type TPoiHubCashbackSource = {
	id: string;
	vendaId: string | null;
	tipo: string;
	/** Positivo no ACÚMULO, negativo no RESGATE (como gravado). */
	valor: number;
	data: Date;
	cliente: TPoiHubPerson | null;
	operador: TPoiHubPerson | null;
	recompensa: { titulo: string; quantidade: number } | null;
	recompensaAvulsaDescricao: string | null;
};

export type TPoiHubCouponSource = {
	id: string;
	vendaId: string | null;
	cupomCodigo: string;
	valorDesconto: number;
};

export type TPoiHubRejectedRequestSource = {
	id: string;
	data: Date;
	cliente: TPoiHubPerson | null;
	operador: TPoiHubPerson | null;
	valorBruto: number | null;
	motivo: string | null;
};

export type TPoiHubSignupSource = {
	data: Date;
	cliente: TPoiHubPerson;
};

export type TPoiHubEvent = {
	id: string;
	tipo: TPoiHubEventKindEnum;
	data: Date;
	cliente: TPoiHubPerson | null;
	/** Nulo num grupo com mais de um operador: cada venda agrupada traz o seu. */
	operador: TPoiHubPerson | null;
	vendaId: string | null;
	valorBruto: number | null;
	valorFinal: number | null;
	cashbackGerado: number;
	saldoUsado: number;
	cupomCodigo: string | null;
	cupomDesconto: number;
	recompensas: { titulo: string; quantidade: number }[];
	recompensaAvulsaDescricao: string | null;
	motivoRejeicao: string | null;
	/** Vendas reunidas neste evento, da mais recente para a mais antiga. Vazio quando não é grupo. */
	agrupados: TPoiHubEvent[];
};

export type TPoiHubDaySummary = {
	vendas: number;
	valorVendido: number;
	cashbackGerado: number;
	resgates: number;
};

export type TPoiHubDay = {
	/** "YYYY-MM-DD" no fuso da operação. */
	dia: string;
	resumo: TPoiHubDaySummary;
	eventos: TPoiHubEvent[];
};

export type TPoiHubHistoryFilters = {
	tipos?: TPoiHubEventKindEnum[];
	operadorIds?: string[];
};

type TBuildPoiHubHistoryParams = {
	sales: TPoiHubSaleSource[];
	cashbackTransactions: TPoiHubCashbackSource[];
	couponRedemptions: TPoiHubCouponSource[];
	rejectedRequests: TPoiHubRejectedRequestSource[];
	signups: TPoiHubSignupSource[];
	filters?: TPoiHubHistoryFilters;
	timeZone?: string;
};

const SALE_KINDS: TPoiHubEventKindEnum[] = ["PONTUACAO", "DESCONTO", "CUPOM", "RECOMPENSA"];
const REDEMPTION_KINDS: TPoiHubEventKindEnum[] = ["RECOMPENSA", "RECOMPENSA_AVULSA"];

function round2(value: number) {
	return Math.round(value * 100) / 100;
}

function emptyEvent(partial: Pick<TPoiHubEvent, "id" | "tipo" | "data" | "cliente" | "operador">): TPoiHubEvent {
	return {
		vendaId: null,
		valorBruto: null,
		valorFinal: null,
		cashbackGerado: 0,
		saldoUsado: 0,
		cupomCodigo: null,
		cupomDesconto: 0,
		recompensas: [],
		recompensaAvulsaDescricao: null,
		motivoRejeicao: null,
		agrupados: [],
		...partial,
	};
}

/** O que aconteceu com o saldo na venda decide o tipo: recompensa > desconto > cupom > só pontuou. */
export function resolvePoiHubSaleKind({
	hasPrizeRedemption,
	hasBalanceRedemption,
	hasCoupon,
}: {
	hasPrizeRedemption: boolean;
	hasBalanceRedemption: boolean;
	hasCoupon: boolean;
}): TPoiHubEventKindEnum {
	if (hasPrizeRedemption) return "RECOMPENSA";
	if (hasBalanceRedemption) return "DESCONTO";
	if (hasCoupon) return "CUPOM";
	return "PONTUACAO";
}

export function buildPoiHubSaleEvents({
	sales,
	cashbackTransactions,
	couponRedemptions,
}: Pick<TBuildPoiHubHistoryParams, "sales" | "cashbackTransactions" | "couponRedemptions">): TPoiHubEvent[] {
	const cashbackBySale = new Map<string, TPoiHubCashbackSource[]>();
	for (const transaction of cashbackTransactions) {
		if (!transaction.vendaId) continue;
		const list = cashbackBySale.get(transaction.vendaId) ?? [];
		list.push(transaction);
		cashbackBySale.set(transaction.vendaId, list);
	}
	const couponsBySale = new Map<string, TPoiHubCouponSource[]>();
	for (const redemption of couponRedemptions) {
		if (!redemption.vendaId) continue;
		const list = couponsBySale.get(redemption.vendaId) ?? [];
		list.push(redemption);
		couponsBySale.set(redemption.vendaId, list);
	}

	return sales.map((sale) => {
		const transactions = cashbackBySale.get(sale.id) ?? [];
		const coupons = couponsBySale.get(sale.id) ?? [];
		const accumulations = transactions.filter((transaction) => transaction.tipo === "ACÚMULO");
		const redemptions = transactions.filter((transaction) => transaction.tipo === "RESGATE");
		const prizeRedemptions = redemptions.filter((transaction) => transaction.recompensa);

		const cupomDesconto = round2(coupons.reduce((sum, coupon) => sum + coupon.valorDesconto, 0));
		const kind = resolvePoiHubSaleKind({
			hasPrizeRedemption: prizeRedemptions.length > 0,
			hasBalanceRedemption: redemptions.length > 0,
			hasCoupon: coupons.length > 0,
		});

		return {
			...emptyEvent({ id: `venda:${sale.id}`, tipo: kind, data: sale.data, cliente: sale.cliente, operador: sale.operador }),
			vendaId: sale.id,
			valorBruto: round2(sale.valorTotal + sale.descontosTotal),
			valorFinal: round2(sale.valorTotal),
			cashbackGerado: round2(accumulations.reduce((sum, transaction) => sum + transaction.valor, 0)),
			saldoUsado: round2(redemptions.reduce((sum, transaction) => sum + Math.abs(transaction.valor), 0)),
			cupomCodigo: coupons[0]?.cupomCodigo ?? null,
			cupomDesconto,
			recompensas: prizeRedemptions.map((transaction) => transaction.recompensa as { titulo: string; quantidade: number }),
		};
	});
}

function buildStandaloneEvents({
	cashbackTransactions,
	rejectedRequests,
	signups,
}: Pick<TBuildPoiHubHistoryParams, "cashbackTransactions" | "rejectedRequests" | "signups">): TPoiHubEvent[] {
	const freeForm = cashbackTransactions
		.filter((transaction) => !transaction.vendaId && transaction.tipo === "RESGATE" && !!transaction.recompensaAvulsaDescricao)
		.map((transaction) => ({
			...emptyEvent({
				id: `resgate:${transaction.id}`,
				tipo: "RECOMPENSA_AVULSA" as const,
				data: transaction.data,
				cliente: transaction.cliente,
				operador: transaction.operador,
			}),
			saldoUsado: round2(Math.abs(transaction.valor)),
			recompensaAvulsaDescricao: transaction.recompensaAvulsaDescricao,
		}));

	const rejected = rejectedRequests.map((request) => ({
		...emptyEvent({ id: `solicitacao:${request.id}`, tipo: "REJEITADA" as const, data: request.data, cliente: request.cliente, operador: request.operador }),
		valorBruto: request.valorBruto,
		motivoRejeicao: request.motivo,
	}));

	const signupEvents = signups.map((signup) =>
		emptyEvent({ id: `cadastro:${signup.cliente.id}`, tipo: "CADASTRO", data: signup.data, cliente: signup.cliente, operador: null }),
	);

	return [...freeForm, ...rejected, ...signupEvents];
}

export function getPoiHubDayKey(date: Date, timeZone: string = OPERATION_TIMEZONE) {
	// en-CA formata como YYYY-MM-DD.
	return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function byDateDesc(a: TPoiHubEvent, b: TPoiHubEvent) {
	return b.data.getTime() - a.data.getTime();
}

/**
 * Vendas que só pontuaram, do mesmo cliente, no mesmo dia: duas ou mais viram um grupo. O grupo
 * fica na hora da mais recente e soma valores e cashback; os outros tipos nunca se agrupam, porque
 * cada resgate é uma decisão que o operador quer ver sozinha.
 */
export function groupPoiHubDayEvents(events: TPoiHubEvent[]): TPoiHubEvent[] {
	const groupable = new Map<string, TPoiHubEvent[]>();
	for (const event of events) {
		if (event.tipo !== "PONTUACAO" || !event.cliente) continue;
		const list = groupable.get(event.cliente.id) ?? [];
		list.push(event);
		groupable.set(event.cliente.id, list);
	}

	const grouped = new Set<string>();
	const groups: TPoiHubEvent[] = [];
	for (const [clientId, list] of groupable) {
		if (list.length < 2) continue;
		const children = [...list].sort(byDateDesc);
		for (const child of children) grouped.add(child.id);
		const latest = children[0];
		const operatorIds = new Set(children.map((child) => child.operador?.id ?? null));
		groups.push({
			...emptyEvent({
				id: `grupo:${clientId}:${latest.id}`,
				tipo: "PONTUACAO",
				data: latest.data,
				cliente: latest.cliente,
				operador: operatorIds.size === 1 ? latest.operador : null,
			}),
			valorBruto: round2(children.reduce((sum, child) => sum + (child.valorBruto ?? 0), 0)),
			valorFinal: round2(children.reduce((sum, child) => sum + (child.valorFinal ?? 0), 0)),
			cashbackGerado: round2(children.reduce((sum, child) => sum + child.cashbackGerado, 0)),
			agrupados: children,
		});
	}

	return [...events.filter((event) => !grouped.has(event.id)), ...groups].sort(byDateDesc);
}

export function summarizePoiHubDay(events: TPoiHubEvent[]): TPoiHubDaySummary {
	const sales = events.filter((event) => SALE_KINDS.includes(event.tipo));
	return {
		vendas: sales.length,
		valorVendido: round2(sales.reduce((sum, event) => sum + (event.valorFinal ?? 0), 0)),
		cashbackGerado: round2(sales.reduce((sum, event) => sum + event.cashbackGerado, 0)),
		resgates: events.filter((event) => REDEMPTION_KINDS.includes(event.tipo)).length,
	};
}

function matchesFilters(event: TPoiHubEvent, filters: TPoiHubHistoryFilters | undefined) {
	const tipos = filters?.tipos ?? [];
	const operadorIds = filters?.operadorIds ?? [];
	if (tipos.length > 0 && !tipos.includes(event.tipo)) return false;
	if (operadorIds.length > 0 && !(event.operador && operadorIds.includes(event.operador.id))) return false;
	return true;
}

/**
 * Monta os dias do histórico, do mais recente para o mais antigo. O resumo de cada dia é o do dia
 * inteiro — o filtro escolhe o que aparece na lista, não muda o que aconteceu no dia. Um dia sem
 * evento que passe no filtro não aparece.
 */
export function buildPoiHubHistory({
	sales,
	cashbackTransactions,
	couponRedemptions,
	rejectedRequests,
	signups,
	filters,
	timeZone = OPERATION_TIMEZONE,
}: TBuildPoiHubHistoryParams): TPoiHubDay[] {
	const events = [
		...buildPoiHubSaleEvents({ sales, cashbackTransactions, couponRedemptions }),
		...buildStandaloneEvents({ cashbackTransactions, rejectedRequests, signups }),
	];

	const byDay = new Map<string, TPoiHubEvent[]>();
	for (const event of events) {
		const key = getPoiHubDayKey(event.data, timeZone);
		const list = byDay.get(key) ?? [];
		list.push(event);
		byDay.set(key, list);
	}

	const days: TPoiHubDay[] = [];
	for (const [dia, dayEvents] of byDay) {
		const visible = dayEvents.filter((event) => matchesFilters(event, filters));
		if (visible.length === 0) continue;
		days.push({ dia, resumo: summarizePoiHubDay(dayEvents), eventos: groupPoiHubDayEvents(visible) });
	}
	return days.sort((a, b) => (a.dia < b.dia ? 1 : a.dia > b.dia ? -1 : 0));
}
