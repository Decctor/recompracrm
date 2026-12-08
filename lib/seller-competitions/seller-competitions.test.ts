import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { addMonthsToKey, dayKeyToInstant, instantLocalHour, instantToDayKey, mondayOfWeekKey, weekdayOfKey } from "./calendar";
import { formatMetricValue, describeCriterionRule, prorateGoalsToPeriod, resolveMetricValues, type TSellerRawAggregates } from "./metrics";
import {
	buildCompetitionPeriods,
	describeCompetitionBoundsAsDays,
	findPeriodContaining,
	formatPeriodLabel,
	intervalsOverlap,
	resolveCompetitionBounds,
	resolveCompetitionLifecycle,
	resolveSettlementDueAt,
} from "./periods";
import { computeScore, rankSellers, resolvePrizeAward, type TScoredSeller } from "./scoring";
import { buildStandingsView, selectCompactStandingRows, type TStandingRow } from "./visibility";
import { resolvePrizeDeliveryStatus } from "./prize-delivery";
import { isPeriodDueForSettlement, isResultMessageTimely, resolvePartialDispatchDay } from "./schedule";
import {
	SELLER_RANKING_ACCESS_MAX_AGE_DAYS,
	isOperatorPasswordMatch,
	isSellerRankingPasswordUsable,
	isSellerRankingLinkAvailable,
	issueSellerRankingAccessToken,
	resolveSellerRankingLinkAvailableUntil,
	verifySellerRankingAccessToken,
} from "./ranking-access";
import {
	buildSellerCompetitionPayload,
	CASH_PRIZE_DEFAULT_DESCRIPTION,
	findFirstInvalidSellerCompetitionSection,
	mergeSellerCompetitionSection,
	validateSellerCompetitionSection,
} from "./form";
import { buildSampleStandingRows, SAMPLE_VIEWER_ID } from "./preview";
import { buildSellerRankingMessageValues, renderSellerRankingMessageBody, SELLER_RANKING_TEMPLATE_BODY_TEXT } from "./whatsapp-template";

describe("calendar", () => {
	it("converte o dia local de São Paulo para o instante UTC da meia-noite", () => {
		assert.equal(dayKeyToInstant("2026-12-07").toISOString(), "2026-12-07T03:00:00.000Z");
		assert.equal(dayKeyToInstant("2026-12-07", 9).toISOString(), "2026-12-07T12:00:00.000Z");
	});

	it("lê o dia e a hora local de um instante", () => {
		// 01:30 UTC do dia 8 ainda é 22:30 do dia 7 em São Paulo.
		const instant = new Date("2026-12-08T01:30:00.000Z");
		assert.equal(instantToDayKey(instant), "2026-12-07");
		assert.equal(instantLocalHour(instant), 22);
	});

	it("soma meses sem passar do último dia do mês", () => {
		assert.equal(addMonthsToKey("2026-01-31", 1), "2026-02-28");
		assert.equal(addMonthsToKey("2026-12-15", 1), "2027-01-15");
	});

	it("acha a segunda-feira da semana", () => {
		assert.equal(weekdayOfKey("2026-12-07"), 1);
		assert.equal(mondayOfWeekKey("2026-12-13"), "2026-12-07");
		assert.equal(mondayOfWeekKey("2026-12-07"), "2026-12-07");
	});
});

describe("periods", () => {
	it("grava o último dia como fim exclusivo e devolve os mesmos dias", () => {
		const bounds = resolveCompetitionBounds({ recorrencia: "NENHUMA", startDay: "2026-12-01", lastDay: "2026-12-31" });
		assert.ok(bounds.ok);
		if (!bounds.ok) return;
		assert.equal(bounds.dataInicio.toISOString(), "2026-12-01T03:00:00.000Z");
		assert.equal(bounds.dataFim?.toISOString(), "2027-01-01T03:00:00.000Z");
		assert.deepEqual(describeCompetitionBoundsAsDays(bounds), { startDay: "2026-12-01", lastDay: "2026-12-31" });
	});

	it("recusa competição única sem fim e fim antes do início", () => {
		assert.equal(resolveCompetitionBounds({ recorrencia: "NENHUMA", startDay: "2026-12-01", lastDay: null }).ok, false);
		assert.equal(resolveCompetitionBounds({ recorrencia: "SEMANAL", startDay: "2026-12-10", lastDay: "2026-12-01" }).ok, false);
		assert.equal(resolveCompetitionBounds({ recorrencia: "SEMANAL", startDay: "2026-12-07", lastDay: null }).ok, true);
	});

	it("gera semanas a partir do início até agora", () => {
		const periods = buildCompetitionPeriods({
			recorrencia: "SEMANAL",
			dataInicio: dayKeyToInstant("2026-11-23"),
			dataFim: null,
			until: dayKeyToInstant("2026-12-08", 10),
		});
		assert.deepEqual(
			periods.map(formatPeriodLabel),
			["23/11 a 29/11", "30/11 a 06/12", "07/12 a 13/12"],
		);
	});

	it("corta o último período no fim da competição", () => {
		const periods = buildCompetitionPeriods({
			recorrencia: "SEMANAL",
			dataInicio: dayKeyToInstant("2026-12-01"),
			dataFim: dayKeyToInstant("2026-12-11"),
			until: dayKeyToInstant("2027-01-01"),
		});
		assert.deepEqual(periods.map(formatPeriodLabel), ["01/12 a 07/12", "08/12 a 10/12"]);
	});

	it("gera meses do mesmo dia ao mesmo dia", () => {
		const periods = buildCompetitionPeriods({
			recorrencia: "MENSAL",
			dataInicio: dayKeyToInstant("2026-10-01"),
			dataFim: null,
			until: dayKeyToInstant("2026-12-08"),
		});
		assert.deepEqual(periods.map(formatPeriodLabel), ["01/10 a 31/10", "01/11 a 30/11", "01/12 a 31/12"]);
	});

	it("não gera período para competição que ainda não começou", () => {
		assert.deepEqual(
			buildCompetitionPeriods({ recorrencia: "NENHUMA", dataInicio: dayKeyToInstant("2027-01-01"), dataFim: dayKeyToInstant("2027-02-01"), until: dayKeyToInstant("2026-12-08") }),
			[],
		);
	});

	it("acha o período aberto e nenhum depois do fim", () => {
		const base = { recorrencia: "SEMANAL" as const, dataInicio: dayKeyToInstant("2026-12-07"), dataFim: dayKeyToInstant("2026-12-21") };
		assert.equal(formatPeriodLabel(findPeriodContaining({ ...base, at: dayKeyToInstant("2026-12-15", 12) })!), "14/12 a 20/12");
		assert.equal(findPeriodContaining({ ...base, at: dayKeyToInstant("2026-12-21", 1) }), null);
	});

	it("apura na hora configurada do dia seguinte ao último dia", () => {
		const due = resolveSettlementDueAt({ fim: dayKeyToInstant("2026-12-14"), hora: 9 });
		assert.equal(due.toISOString(), "2026-12-14T12:00:00.000Z");
	});

	it("deriva o estado da competição", () => {
		const base = { dataPublicacao: new Date("2026-11-01"), dataCancelamento: null, dataInicio: dayKeyToInstant("2026-12-01"), dataFim: dayKeyToInstant("2027-01-01") };
		assert.equal(resolveCompetitionLifecycle({ ...base, dataPublicacao: null }, new Date("2026-12-08")), "RASCUNHO");
		assert.equal(resolveCompetitionLifecycle(base, new Date("2026-11-20")), "AGENDADA");
		assert.equal(resolveCompetitionLifecycle(base, new Date("2026-12-08")), "EM_ANDAMENTO");
		assert.equal(resolveCompetitionLifecycle(base, new Date("2027-01-02")), "ENCERRADA");
		assert.equal(resolveCompetitionLifecycle({ ...base, dataCancelamento: new Date() }, new Date("2026-12-08")), "CANCELADA");
	});

	it("detecta sobreposição como a restrição do banco ([a, b), sem fim = infinito)", () => {
		const december = { dataInicio: dayKeyToInstant("2026-12-01"), dataFim: dayKeyToInstant("2027-01-01") };
		assert.equal(intervalsOverlap(december, { dataInicio: dayKeyToInstant("2027-01-01"), dataFim: null }), false);
		assert.equal(intervalsOverlap(december, { dataInicio: dayKeyToInstant("2026-12-31"), dataFim: null }), true);
		assert.equal(intervalsOverlap({ dataInicio: dayKeyToInstant("2026-01-01"), dataFim: null }, december), true);
	});
});

describe("metrics", () => {
	const aggregates: TSellerRawAggregates = {
		valorVendido: 4000,
		quantidadeVendas: 10,
		quantidadeVendasAcimaMinimo: 8,
		vendasIdentificadas: 6,
		novosClientes: 2,
		metaValor: 5000,
	};

	it("calcula só as métricas dos critérios", () => {
		const values = resolveMetricValues({
			criteria: [{ metrica: "VALOR_VENDIDO" }, { metrica: "QUANTIDADE_VENDAS" }, { metrica: "ATINGIMENTO_META" }],
			aggregates,
		});
		assert.deepEqual(values, { VALOR_VENDIDO: 4000, QUANTIDADE_VENDAS: 8, ATINGIMENTO_META: 80 });
	});

	it("não dá ticket médio abaixo do mínimo de vendas", () => {
		assert.equal(resolveMetricValues({ criteria: [{ metrica: "TICKET_MEDIO", parametros: { minimoVendas: 11 } }], aggregates }).TICKET_MEDIO, null);
		assert.equal(resolveMetricValues({ criteria: [{ metrica: "TICKET_MEDIO", parametros: { minimoVendas: 10 } }], aggregates }).TICKET_MEDIO, 400);
	});

	it("sem meta, atingimento é nulo (e não zero)", () => {
		assert.equal(resolveMetricValues({ criteria: [{ metrica: "ATINGIMENTO_META" }], aggregates: { ...aggregates, metaValor: null } }).ATINGIMENTO_META, null);
	});

	it("rateia a meta mensal pelos dias da semana", () => {
		const targets = prorateGoalsToPeriod({
			goals: [{ vendedorId: "ana", objetivoValor: 31000, dataInicio: dayKeyToInstant("2026-12-01"), dataFim: new Date(dayKeyToInstant("2027-01-01").getTime() - 1) }],
			period: { inicio: dayKeyToInstant("2026-12-07"), fim: dayKeyToInstant("2026-12-14") },
		});
		assert.equal(Math.round(targets.get("ana") ?? 0), 7000);
	});

	it("descreve a regra como o vendedor entende", () => {
		assert.equal(describeCriterionRule({ metrica: "VALOR_VENDIDO", pontosPorUnidade: 0.1 }), "1 pt a cada R$ 10");
		assert.equal(describeCriterionRule({ metrica: "NOVOS_CLIENTES", pontosPorUnidade: 20 }), "20 pts por cliente novo");
		assert.equal(formatMetricValue("ATINGIMENTO_META", null), "—");
	});
});

describe("scoring", () => {
	const seller = (vendedorId: string, nome: string, pontuacao: number): TScoredSeller => ({ vendedorId, nome, avatarUrl: null, pontuacao, metricas: {} });

	it("soma pontos por unidade", () => {
		assert.equal(
			computeScore({
				criteria: [
					{ metrica: "VALOR_VENDIDO", pontosPorUnidade: 0.1 },
					{ metrica: "NOVOS_CLIENTES", pontosPorUnidade: 20 },
					{ metrica: "TICKET_MEDIO", pontosPorUnidade: 1 },
				],
				values: { VALOR_VENDIDO: 1234.5, NOVOS_CLIENTES: 3, TICKET_MEDIO: null },
			}),
			183.45,
		);
	});

	it("empate divide a posição e a seguinte pula", () => {
		const ranked = rankSellers([seller("c", "Carla", 80), seller("a", "Ana", 120), seller("b", "Bruno", 120), seller("d", "Davi", 0)]);
		assert.deepEqual(
			ranked.map((row) => [row.nome, row.posicao, row.pontosParaProxima]),
			[
				["Ana", 1, null],
				["Bruno", 1, null],
				["Carla", 3, 40],
				["Davi", 4, 80],
			],
		);
	});

	it("dá prêmio de posição aos empatados e soma pontuação mínima", () => {
		const prizes = [
			{ tipo: "POSICAO" as const, posicao: 1, descricao: "R$ 300", valor: 300 },
			{ tipo: "PONTUACAO_MINIMA" as const, pontos: 100, descricao: "Folga no sábado", valor: null },
		];
		assert.deepEqual(resolvePrizeAward({ posicao: 1, pontuacao: 120, prizes }), { descricao: "R$ 300 + Folga no sábado", valor: 300 });
		assert.deepEqual(resolvePrizeAward({ posicao: 3, pontuacao: 100, prizes }), { descricao: "Folga no sábado", valor: null });
		assert.equal(resolvePrizeAward({ posicao: 3, pontuacao: 80, prizes }), null);
	});

	it("ninguém vence com zero ponto", () => {
		assert.equal(resolvePrizeAward({ posicao: 1, pontuacao: 0, prizes: [{ tipo: "POSICAO", posicao: 1, descricao: "Troféu", valor: null }] }), null);
	});
});

describe("visibility", () => {
	const rows: TStandingRow[] = [
		{ vendedorId: "a", nome: "Ana", avatarUrl: "a.png", posicao: 1, pontuacao: 120, pontosParaProxima: null, metricas: { VALOR_VENDIDO: 9000 }, premiacaoDescricao: "R$ 300", premiacaoValor: 300 },
		{ vendedorId: "b", nome: "Bruno", avatarUrl: null, posicao: 2, pontuacao: 80, pontosParaProxima: 40, metricas: { VALOR_VENDIDO: 5000 } },
	];

	it("anônima: o vendedor vê a si mesmo e nenhum nome dos outros", () => {
		const view = buildStandingsView({ rows, viewer: { tipo: "VENDEDOR", vendedorId: "b" }, exibicaoIdentidade: "ANONIMA", exibicaoValores: "VALORES" });
		assert.equal(view[0]!.nome, null);
		assert.equal(view[0]!.vendedorId, null);
		assert.equal(view[0]!.avatarUrl, null);
		assert.deepEqual(view[0]!.metricas, { VALOR_VENDIDO: 9000 });
		assert.equal(view[1]!.nome, "Bruno");
		assert.equal(view[1]!.ehVoce, true);
	});

	it("só pontos: esconde valores e o prêmio em dinheiro dos outros", () => {
		const view = buildStandingsView({ rows, viewer: { tipo: "VENDEDOR", vendedorId: "b" }, exibicaoIdentidade: "NOMINAL", exibicaoValores: "SO_PONTOS" });
		assert.equal(view[0]!.nome, "Ana");
		assert.equal(view[0]!.metricas, null);
		assert.equal(view[0]!.premiacaoValor, null);
		assert.equal(view[0]!.pontuacao, 120);
		assert.deepEqual(view[1]!.metricas, { VALOR_VENDIDO: 5000 });
	});

	it("gestor vê tudo", () => {
		const view = buildStandingsView({ rows, viewer: { tipo: "GESTOR" }, exibicaoIdentidade: "ANONIMA", exibicaoValores: "SO_PONTOS" });
		assert.equal(view[0]!.nome, "Ana");
		assert.equal(view[0]!.premiacaoValor, 300);
	});
});

describe("prize delivery", () => {
	const base = { premiacaoDescricao: "R$ 300", lancamentoContabilId: null, dataEntregaPremio: null, transacao: null };

	it("sem prêmio não tem entrega", () => {
		assert.equal(resolvePrizeDeliveryStatus({ ...base, premiacaoDescricao: null }).status, "SEM_PREMIO");
	});

	it("sem lançamento, vale a marcação do gestor", () => {
		assert.equal(resolvePrizeDeliveryStatus(base).status, "PENDENTE");
		assert.equal(resolvePrizeDeliveryStatus({ ...base, dataEntregaPremio: new Date() }).status, "ENTREGUE");
	});

	it("com lançamento, vale a transação — e a marcação manual é ignorada", () => {
		const withEntry = { ...base, lancamentoContabilId: "l1", dataEntregaPremio: new Date() };
		assert.equal(resolvePrizeDeliveryStatus({ ...withEntry, transacao: { dataEfetivacao: null, dataCancelamento: null } }).status, "PENDENTE");
		assert.equal(resolvePrizeDeliveryStatus({ ...withEntry, transacao: { dataEfetivacao: new Date(), dataCancelamento: null } }).status, "ENTREGUE");
		assert.equal(resolvePrizeDeliveryStatus({ ...withEntry, transacao: { dataEfetivacao: null, dataCancelamento: new Date() } }).status, "CANCELADO");
	});
});

describe("schedule", () => {
	// Dezembro de 2026, mensal: 01/12 (terça) até 31/12.
	const month = { inicio: dayKeyToInstant("2026-12-01"), fim: dayKeyToInstant("2027-01-01"), dataApuracao: null };
	const delivery = { ativo: true, diaSemana: 1, hora: 9 };

	it("apura na hora escolhida do dia em que o período termina, não antes", () => {
		const week = { inicio: dayKeyToInstant("2026-11-30"), fim: dayKeyToInstant("2026-12-07"), dataApuracao: null };
		assert.equal(isPeriodDueForSettlement({ period: week, hora: 9, now: dayKeyToInstant("2026-12-07", 8) }), false);
		assert.equal(isPeriodDueForSettlement({ period: week, hora: 9, now: dayKeyToInstant("2026-12-07", 9) }), true);
		assert.equal(isPeriodDueForSettlement({ period: { ...week, dataApuracao: new Date() }, hora: 9, now: dayKeyToInstant("2026-12-08") }), false);
	});

	it("não manda resultado de uma apuração muito atrasada", () => {
		const week = { inicio: dayKeyToInstant("2026-11-30"), fim: dayKeyToInstant("2026-12-07") };
		assert.equal(isResultMessageTimely({ period: week, hora: 9, now: dayKeyToInstant("2026-12-08", 9) }), true);
		assert.equal(isResultMessageTimely({ period: week, hora: 9, now: dayKeyToInstant("2026-12-10", 9) }), false);
	});

	it("manda a parcial no dia e hora escolhidos, só em períodos longos", () => {
		assert.equal(resolvePartialDispatchDay({ period: month, envioRanking: delivery, now: dayKeyToInstant("2026-12-07", 10) }), "2026-12-07");
		assert.equal(resolvePartialDispatchDay({ period: month, envioRanking: delivery, now: dayKeyToInstant("2026-12-07", 8) }), null);
		assert.equal(resolvePartialDispatchDay({ period: month, envioRanking: delivery, now: dayKeyToInstant("2026-12-08", 10) }), null);
		assert.equal(resolvePartialDispatchDay({ period: month, envioRanking: { ...delivery, ativo: false }, now: dayKeyToInstant("2026-12-07", 10) }), null);
		const week = { inicio: dayKeyToInstant("2026-12-07"), fim: dayKeyToInstant("2026-12-14"), dataApuracao: null };
		assert.equal(resolvePartialDispatchDay({ period: week, envioRanking: delivery, now: dayKeyToInstant("2026-12-07", 10) }), null);
	});

	it("não manda parcial no primeiro nem no último dia do período", () => {
		const startsMonday = { inicio: dayKeyToInstant("2026-12-07"), fim: dayKeyToInstant("2027-01-05"), dataApuracao: null };
		assert.equal(resolvePartialDispatchDay({ period: startsMonday, envioRanking: delivery, now: dayKeyToInstant("2026-12-07", 10) }), null);
		assert.equal(resolvePartialDispatchDay({ period: startsMonday, envioRanking: delivery, now: dayKeyToInstant("2027-01-04", 10) }), null);
		assert.equal(resolvePartialDispatchDay({ period: startsMonday, envioRanking: delivery, now: dayKeyToInstant("2026-12-14", 10) }), "2026-12-14");
	});
});

describe("ranking header rows", () => {
	const row = (posicao: number, ehVoce = false) => ({
		vendedorId: null,
		nome: null,
		avatarUrl: null,
		posicao,
		pontuacao: 100 - posicao,
		pontosParaProxima: null,
		metricas: null,
		premiacaoDescricao: null,
		premiacaoValor: null,
		ehVoce,
	});

	it("mostra os cinco primeiros quando quem recebe está entre eles", () => {
		const rows = [1, 2, 3, 4, 5, 6, 7].map((p) => row(p, p === 4));
		assert.deepEqual(
			selectCompactStandingRows(rows).map((r) => (r === "GAP" ? "GAP" : r.posicao)),
			[1, 2, 3, 4, 5],
		);
	});

	it("mostra o pódio, uma reticência e a linha de quem recebe quando ele está abaixo", () => {
		const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((p) => row(p, p === 8));
		assert.deepEqual(
			selectCompactStandingRows(rows).map((r) => (r === "GAP" ? "GAP" : r.posicao)),
			[1, 2, 3, "GAP", 8],
		);
	});
});

describe("seller ranking access", () => {
	const key = Buffer.alloc(32, 7);
	const subject = { linkId: "link-1", vendedorId: "vendedor-1", senhaOperador: "12345" };
	const now = dayKeyToInstant("2026-12-08", 10);

	it("keeps the link open until 30 local days after the end, forever without an end", () => {
		const dataFim = dayKeyToInstant("2026-12-14");
		assert.equal(instantToDayKey(resolveSellerRankingLinkAvailableUntil({ dataFim }) as Date), "2027-01-13");
		const published = { dataPublicacao: now, dataCancelamento: null };
		assert.equal(isSellerRankingLinkAvailable({ competition: { ...published, dataFim }, now: dayKeyToInstant("2027-01-12", 23) }), true);
		assert.equal(isSellerRankingLinkAvailable({ competition: { ...published, dataFim }, now: dayKeyToInstant("2027-01-13") }), false);
		assert.equal(isSellerRankingLinkAvailable({ competition: { ...published, dataFim: null }, now: dayKeyToInstant("2030-01-01") }), true);
	});

	it("closes the link for drafts and cancelled competitions", () => {
		assert.equal(isSellerRankingLinkAvailable({ competition: { dataPublicacao: null, dataCancelamento: null, dataFim: null }, now }), false);
		assert.equal(isSellerRankingLinkAvailable({ competition: { dataPublicacao: now, dataCancelamento: now, dataFim: null }, now }), false);
	});

	it("accepts its own token and nothing else", () => {
		const { token } = issueSellerRankingAccessToken({ key, now, availableUntil: null, ...subject });
		assert.equal(verifySellerRankingAccessToken({ key, token, now, ...subject }), true);
		assert.equal(verifySellerRankingAccessToken({ key, token, now, ...subject, linkId: "link-2" }), false);
		assert.equal(verifySellerRankingAccessToken({ key, token, now, ...subject, vendedorId: "vendedor-2" }), false);
		assert.equal(verifySellerRankingAccessToken({ key: Buffer.alloc(32, 8), token, now, ...subject }), false);
		assert.equal(verifySellerRankingAccessToken({ key, token: `${token}x`, now, ...subject }), false);
		assert.equal(verifySellerRankingAccessToken({ key, token: null, now, ...subject }), false);
	});

	it("drops every device when the operator password changes", () => {
		const { token } = issueSellerRankingAccessToken({ key, now, availableUntil: null, ...subject });
		assert.equal(verifySellerRankingAccessToken({ key, token, now, ...subject, senhaOperador: "54321" }), false);
	});

	it("expires at the max age or when the link stops opening, whichever comes first", () => {
		const unbounded = issueSellerRankingAccessToken({ key, now, availableUntil: null, ...subject });
		assert.equal(unbounded.expiresAt.getTime() - now.getTime(), SELLER_RANKING_ACCESS_MAX_AGE_DAYS * 86_400_000);
		const availableUntil = dayKeyToInstant("2026-12-20");
		const bounded = issueSellerRankingAccessToken({ key, now, availableUntil, ...subject });
		assert.equal(bounded.expiresAt.getTime(), availableUntil.getTime());
		assert.equal(verifySellerRankingAccessToken({ key, token: bounded.token, now: dayKeyToInstant("2026-12-19"), ...subject }), true);
		assert.equal(verifySellerRankingAccessToken({ key, token: bounded.token, now: availableUntil, ...subject }), false);
	});

	it("compares operator passwords ignoring surrounding spaces only", () => {
		assert.equal(isOperatorPasswordMatch({ stored: "12345", presented: " 12345 " }), true);
		assert.equal(isOperatorPasswordMatch({ stored: "12345", presented: "1234" }), false);
		assert.equal(isOperatorPasswordMatch({ stored: "01234", presented: "1234" }), false);
	});

	it("only protects the page with a strong operator password", () => {
		assert.equal(isSellerRankingPasswordUsable("48213"), true);
		assert.equal(isSellerRankingPasswordUsable(" 48213 "), true);
		// Sequência dos convites, dígitos repetidos e escadas se adivinham.
		assert.equal(isSellerRankingPasswordUsable("00007"), false);
		assert.equal(isSellerRankingPasswordUsable("11111"), false);
		assert.equal(isSellerRankingPasswordUsable("12345"), false);
		// O padrão do cadastro e senhas curtas ou vazias deixariam o link encaminhado abrir de primeira.
		assert.equal(isSellerRankingPasswordUsable("0000"), false);
		assert.equal(isSellerRankingPasswordUsable("123"), false);
		assert.equal(isSellerRankingPasswordUsable(""), false);
		assert.equal(isSellerRankingPasswordUsable("12a45"), false);
	});
});

describe("competition form", () => {
	const base = {
		competition: {
			titulo: "Desafio de dezembro",
			descricao: "  ",
			recorrencia: "SEMANAL" as const,
			escopoParticipantes: "TODOS_ATIVOS" as const,
			exibicaoIdentidade: "NOMINAL" as const,
			exibicaoValores: "SO_PONTOS" as const,
			envioRanking: { ativo: true, diaSemana: 1, hora: 9 },
		},
		criteria: [{ metrica: "VALOR_VENDIDO" as const, pontosPorUnidade: 0.1, parametros: null }],
		prizes: [
			{ tipo: "POSICAO" as const, posicao: 1, descricao: "", valor: 300 },
			{ tipo: "POSICAO" as const, posicao: 2, descricao: " Folga no sábado ", valor: null },
		],
		period: { startDay: "2026-12-07", lastDay: null },
		participantIds: ["a", "b"],
	};

	it("prêmio em dinheiro sem descrição sai com a padrão; recado vazio vira null; sem participantes em TODOS_ATIVOS", () => {
		const payload = buildSellerCompetitionPayload(base);
		assert.equal(payload.competition.premiacoes[0]!.descricao, CASH_PRIZE_DEFAULT_DESCRIPTION);
		assert.equal(payload.competition.premiacoes[1]!.descricao, "Folga no sábado");
		assert.equal(payload.competition.descricao, null);
		assert.deepEqual(payload.participantIds, []);
	});

	it("aponta a primeira seção com erro", () => {
		assert.equal(findFirstInvalidSellerCompetitionSection(base), null);
		assert.equal(findFirstInvalidSellerCompetitionSection({ ...base, competition: { ...base.competition, recorrencia: "NENHUMA" } }), "FORMATO");
		assert.equal(findFirstInvalidSellerCompetitionSection({ ...base, prizes: [{ tipo: "POSICAO", posicao: 1, descricao: "", valor: null }] }), "PREMIOS");
		assert.deepEqual(validateSellerCompetitionSection({ ...base, prizes: [{ tipo: "POSICAO", posicao: 1, descricao: "x", valor: 0 }] }, "PREMIOS"), [
			"O prêmio do 1º lugar precisa de um valor.",
		]);
		assert.equal(
			findFirstInvalidSellerCompetitionSection({ ...base, competition: { ...base.competition, escopoParticipantes: "SELECIONADOS" }, participantIds: [] }),
			"PARTICIPANTES",
		);
	});
});

describe("competition section merge", () => {
	const saved = {
		competition: {
			titulo: "Gravada",
			descricao: null,
			recorrencia: "SEMANAL" as const,
			escopoParticipantes: "TODOS_ATIVOS" as const,
			exibicaoIdentidade: "NOMINAL" as const,
			exibicaoValores: "SO_PONTOS" as const,
			envioRanking: { ativo: true, diaSemana: 1, hora: 9 },
		},
		criteria: [{ metrica: "VALOR_VENDIDO" as const, pontosPorUnidade: 0.1, parametros: null }],
		prizes: [],
		period: { startDay: "2026-12-07", lastDay: null },
		participantIds: [],
	};

	it("envia só a seção aplicada; o resto vem do que está gravado", () => {
		const draft = {
			...saved,
			competition: { ...saved.competition, titulo: "Rascunho", exibicaoIdentidade: "ANONIMA" as const },
			criteria: [{ metrica: "NOVOS_CLIENTES" as const, pontosPorUnidade: 10, parametros: null }],
		};
		const merged = mergeSellerCompetitionSection({ saved, draft, section: "PONTUACAO" });
		assert.equal(merged.competition.titulo, "Gravada");
		assert.equal(merged.competition.exibicaoIdentidade, "NOMINAL");
		assert.equal(merged.criteria[0]!.metrica, "NOVOS_CLIENTES");
		const visibility = mergeSellerCompetitionSection({ saved, draft, section: "VISIBILIDADE" });
		assert.equal(visibility.competition.exibicaoIdentidade, "ANONIMA");
		assert.equal(visibility.criteria[0]!.metrica, "VALOR_VENDIDO");
	});
});

describe("preview standings", () => {
	it("pontua o time de exemplo com as regras do cadastro", () => {
		const rows = buildSampleStandingRows({
			criteria: [{ metrica: "VALOR_VENDIDO", pontosPorUnidade: 0.1, parametros: null }],
			prizes: [{ tipo: "POSICAO", posicao: 1, descricao: "Bônus", valor: 300 }],
		});
		assert.equal(rows.length, 5);
		assert.equal(rows[0]!.pontuacao, 1840);
		assert.equal(rows[0]!.premiacaoValor, 300);
		assert.equal(rows.find((row) => row.vendedorId === SAMPLE_VIEWER_ID)!.posicao, 3);
	});
});

describe("ranking message", () => {
	const base = { vendedorNome: "Carla Dias", competicaoTitulo: "Desafio de Dezembro", organizacaoNome: "Loja Centro", periodo: "14/12 a 20/12", participantes: 5 };

	it("fills every variable of the approved body", () => {
		const values = buildSellerRankingMessageValues({ ...base, kind: "PARCIAL", own: { posicao: 3, pontuacao: 1290, pontosParaProxima: 220, premiacaoDescricao: null } });
		const body = renderSellerRankingMessageBody(values);
		assert.ok(!body.includes("{{"), body);
		assert.equal(Object.keys(values).length, (SELLER_RANKING_TEMPLATE_BODY_TEXT.match(/{{/g) ?? []).length);
		assert.ok(body.startsWith("Olá, Carla! Saiu o ranking (*parcial*) da competição *Desafio de Dezembro* em Loja Centro, referente a 14/12 a 20/12."));
		assert.ok(body.includes("Você está em *3º lugar de 5*, com *1.290 pts*. Faltam 220 pts para subir uma posição."));
	});

	it("names the prize in the final result", () => {
		const values = buildSellerRankingMessageValues({ ...base, kind: "RESULTADO", own: { posicao: 1, pontuacao: 1840, pontosParaProxima: null, premiacaoDescricao: "Folga no sábado" } });
		const body = renderSellerRankingMessageBody(values);
		assert.ok(body.includes("(*resultado final*)"));
		assert.ok(body.includes("Parabéns, você foi premiado: Folga no sábado."));
	});
});
