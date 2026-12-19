import assert from "node:assert/strict";
import test from "node:test";

import {
	buildControlCustomFields,
	CONTROL_SUCCESS_MILESTONES,
	controlOrganizationReference,
	firstMonthNpsKey,
	isMilestoneEventDue,
	lastNpsSentAt,
	planControlLifecycleSync,
	resolvePeriodicNpsNotice,
	shouldBackfillSilently,
	shouldMoveSuccessStage,
	type TControlLifecycleSnapshot,
} from "./lifecycle";

const NOW = new Date("2026-11-21T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const ALL_STAGES = [...CONTROL_SUCCESS_MILESTONES.map((milestone) => milestone.estagio), "Coleta de NPS", "Acompanhamento de sucesso do cliente"];

function snapshot(overrides: Partial<TControlLifecycleSnapshot> = {}): TControlLifecycleSnapshot {
	return {
		organizacaoCriadaEm: new Date(NOW.getTime() - 2 * DAY),
		onboardingConcluidoEm: null,
		cashbackConfigurado: false,
		campanhasPreparadas: 0,
		fonteDadosDefinida: false,
		whatsappOficialConectado: false,
		whatsappOficialConectadoEm: null,
		primeiraVendaEm: null,
		primeiroEnvioCampanhaEm: null,
		primeiroResgateEm: null,
		enviosCampanhaUltimos14Dias: 0,
		ativacao: null,
		now: NOW,
		...overrides,
	};
}

test("a referência da organização no Control é prefixada", () => {
	assert.equal(controlOrganizationReference("abc"), "recompracrm:org_abc");
});

test("organização recém-criada: só boas-vindas", () => {
	const plan = planControlLifecycleSync({ snapshot: snapshot(), marcosEnviados: [], estagiosDoQuadro: ALL_STAGES });
	assert.deepEqual(
		plan.novosMarcos.map((milestone) => milestone.chave),
		["boas_vindas"],
	);
	assert.equal(plan.estagioAlvo, "Boas vindas");
});

test("o alvo é o marco mais adiantado, mesmo fora de ordem", () => {
	// Vendeu antes de configurar cashback: o cartão vai para "Primeira venda".
	const plan = planControlLifecycleSync({
		snapshot: snapshot({ onboardingConcluidoEm: NOW, fonteDadosDefinida: true, primeiraVendaEm: NOW }),
		marcosEnviados: ["boas_vindas"],
		estagiosDoQuadro: ALL_STAGES,
	});
	assert.equal(plan.estagioAlvo, "Primeira venda");
	assert.deepEqual(
		plan.novosMarcos.map((milestone) => milestone.chave),
		["onboarding_concluido", "fonte_dados_definida", "primeira_venda"],
	);
});

test("marcos já entregues não voltam", () => {
	const plan = planControlLifecycleSync({
		snapshot: snapshot({ onboardingConcluidoEm: NOW }),
		marcosEnviados: ["boas_vindas", "onboarding_concluido"],
		estagiosDoQuadro: ALL_STAGES,
	});
	assert.equal(plan.novosMarcos.length, 0);
});

test("marco sem estágio no quadro não vira alvo — cai no anterior que existe", () => {
	const withoutWhatsappStage = ALL_STAGES.filter((stage) => stage !== "WhatsApp oficial conectado");
	const plan = planControlLifecycleSync({
		snapshot: snapshot({ onboardingConcluidoEm: NOW, fonteDadosDefinida: true, whatsappOficialConectado: true }),
		marcosEnviados: [],
		estagiosDoQuadro: withoutWhatsappStage,
	});
	assert.equal(plan.estagioAlvo, "Onboarding: Integração ERP ou Tablet/QRcode/PDV");
	// O evento do marco continua indo: o workflow pode reagir a ele mesmo sem estágio.
	assert.ok(plan.novosMarcos.some((milestone) => milestone.chave === "whatsapp_conectado"));
});

test("estágios comparados sem diferenciar caixa e espaços (o quadro real tem 'Primeira venda ')", () => {
	const plan = planControlLifecycleSync({
		snapshot: snapshot({ primeiraVendaEm: NOW }),
		marcosEnviados: [],
		estagiosDoQuadro: ["Boas vindas", "Primeira venda "],
	});
	assert.equal(plan.estagioAlvo, "Primeira venda");
});

test("primeiro mês exige 30 dias e campanha enviando nas duas últimas semanas", () => {
	const old = new Date(NOW.getTime() - 31 * DAY);
	const reached = (s: TControlLifecycleSnapshot) =>
		planControlLifecycleSync({ snapshot: s, marcosEnviados: [], estagiosDoQuadro: ALL_STAGES }).novosMarcos.some((m) => m.chave === "primeiro_mes");
	assert.equal(reached(snapshot({ organizacaoCriadaEm: old, enviosCampanhaUltimos14Dias: 3 })), true);
	assert.equal(reached(snapshot({ organizacaoCriadaEm: old, enviosCampanhaUltimos14Dias: 0 })), false);
	assert.equal(reached(snapshot({ enviosCampanhaUltimos14Dias: 3 })), false);
});

test("o cartão só avança", () => {
	assert.equal(shouldMoveSuccessStage({ estagioAtual: null, estagioAlvo: "Boas vindas" }), true);
	assert.equal(shouldMoveSuccessStage({ estagioAtual: "Boas vindas", estagioAlvo: "Primeira venda" }), true);
	assert.equal(shouldMoveSuccessStage({ estagioAtual: "Primeira venda", estagioAlvo: "Boas vindas" }), false);
	assert.equal(shouldMoveSuccessStage({ estagioAtual: "Primeira venda", estagioAlvo: "Primeira venda" }), false);
	assert.equal(shouldMoveSuccessStage({ estagioAtual: "primeira venda ", estagioAlvo: "Primeira Campanha realizada" }), true);
});

test("estágios manuais e desconhecidos não são tocados", () => {
	assert.equal(shouldMoveSuccessStage({ estagioAtual: "Coleta de NPS", estagioAlvo: "Primeiro mês de Uso" }), false);
	assert.equal(shouldMoveSuccessStage({ estagioAtual: "Algo que o time criou", estagioAlvo: "Primeira venda" }), false);
	assert.equal(shouldMoveSuccessStage({ estagioAtual: null, estagioAlvo: null }), false);
});

test("campos personalizados: só as chaves que existem no Control, sem nulos nem textos vazios", () => {
	assert.deepEqual(
		buildControlCustomFields({
			valores: { plano: "ESCALA", segmento: null, assinatura_status: "  ", fonte_de_dados: "", campanhas_ativas: 3, inexistente: "x" },
			chavesDisponiveis: ["plano", "segmento", "assinatura_status", "fonte_de_dados", "campanhas_ativas"],
		}),
		{ plano: "ESCALA", campanhas_ativas: 3 },
	);
});

test("aviso de fim do teste: só nos últimos 3 dias, sem assinatura paga, uma chave por data", async () => {
	const { resolveTrialEndingNotice } = await import("./lifecycle");
	const end = new Date(NOW.getTime() + 2 * DAY);
	assert.deepEqual(resolveTrialEndingNotice({ periodoTesteFim: end, stripeSubscriptionStatus: null, now: NOW }), {
		chave: `teste_terminando:${end.toISOString().slice(0, 10)}`,
		evento: "teste_terminando",
		fimDoTeste: end.toISOString().slice(0, 10),
	});
	assert.equal(resolveTrialEndingNotice({ periodoTesteFim: new Date(NOW.getTime() + 4 * DAY), stripeSubscriptionStatus: null, now: NOW }), null);
	assert.equal(resolveTrialEndingNotice({ periodoTesteFim: new Date(NOW.getTime() - DAY), stripeSubscriptionStatus: null, now: NOW }), null);
	assert.equal(resolveTrialEndingNotice({ periodoTesteFim: end, stripeSubscriptionStatus: "active", now: NOW }), null);
	assert.notEqual(resolveTrialEndingNotice({ periodoTesteFim: end, stripeSubscriptionStatus: "canceled", now: NOW }), null);
	assert.equal(resolveTrialEndingNotice({ periodoTesteFim: null, stripeSubscriptionStatus: null, now: NOW }), null);
});

test("backfill silencioso: só antes do primeiro marco registrado, mesmo com uma tentativa que falhou", () => {
	const old = new Date(NOW.getTime() - 10 * DAY);
	// Primeira tentativa falhou: a linha existe, mas nenhum marco foi registrado.
	assert.equal(shouldBackfillSilently({ marcosEnviados: [], organizacaoCriadaEm: old, now: NOW }), true);
	// O aviso de fim do teste não é marco: não encerra o backfill.
	assert.equal(shouldBackfillSilently({ marcosEnviados: ["teste_terminando:2026-11-23"], organizacaoCriadaEm: old, now: NOW }), true);
	assert.equal(shouldBackfillSilently({ marcosEnviados: ["boas_vindas"], organizacaoCriadaEm: old, now: NOW }), false);
	// Organização nova: os marcos viram eventos desde o começo.
	assert.equal(shouldBackfillSilently({ marcosEnviados: [], organizacaoCriadaEm: new Date(NOW.getTime() - DAY), now: NOW }), false);
});

test("avisos de parado: pelo estado atual, só para conta viva, sem campanha antes do WhatsApp", async () => {
	const { resolveStuckNotices } = await import("./lifecycle");
	const trial = new Date(NOW.getTime() + 10 * DAY);
	const keys = (overrides: Partial<TControlLifecycleSnapshot>, periodoTesteFim: Date | null = trial, stripeSubscriptionStatus: string | null = null) =>
		resolveStuckNotices({ snapshot: snapshot(overrides), periodoTesteFim, stripeSubscriptionStatus }).map((n) => n.evento);

	// O caso da trezz: onboarding feito há 5 dias, vendendo, sem WhatsApp oficial.
	const trezz = {
		onboardingConcluidoEm: new Date(NOW.getTime() - 5 * DAY),
		primeiraVendaEm: new Date(NOW.getTime() - 4 * DAY),
		campanhasPreparadas: 3,
	};
	assert.deepEqual(keys(trezz), ["whatsapp_pendente"]);
	// Já entrega campanhas por outra conexão (não oficial): tem canal, nada de aviso.
	assert.deepEqual(keys({ ...trezz, primeiroEnvioCampanhaEm: new Date(NOW.getTime() - 30 * DAY) }, null, "active"), []);
	// Sem campanha preparada, a mensagem ("só falta o WhatsApp") não se aplica.
	assert.deepEqual(keys({ ...trezz, campanhasPreparadas: 0 }), []);
	// Onboarding de hoje: ainda não é "parado".
	assert.deepEqual(keys({ onboardingConcluidoEm: NOW }), []);
	// Com WhatsApp, vendendo há 5 dias sem campanha entregue.
	assert.deepEqual(keys({ ...trezz, primeiraVendaEm: new Date(NOW.getTime() - 5 * DAY), whatsappOficialConectado: true }), ["vendendo_sem_campanha"]);
	assert.deepEqual(keys({ ...trezz, whatsappOficialConectado: true, primeiroEnvioCampanhaEm: NOW }), []);
	// Teste vencido e sem assinatura: nenhum empurrão. Pagante: sim.
	assert.deepEqual(keys(trezz, new Date(NOW.getTime() - DAY)), []);
	assert.deepEqual(keys(trezz, new Date(NOW.getTime() - DAY), "active"), ["whatsapp_pendente"]);
});

test("WhatsApp conectado descoberto tarde: registrado sem evento; conexão recente ainda gera evento", () => {
	const milestone = CONTROL_SUCCESS_MILESTONES.find((item) => item.chave === "whatsapp_conectado");
	assert.ok(milestone);
	const connected = (daysAgo: number | null) =>
		snapshot({ whatsappOficialConectado: true, whatsappOficialConectadoEm: daysAgo === null ? null : new Date(NOW.getTime() - daysAgo * DAY) });
	assert.equal(isMilestoneEventDue({ milestone, snapshot: connected(1) }), true);
	assert.equal(isMilestoneEventDue({ milestone, snapshot: connected(7) }), true);
	assert.equal(isMilestoneEventDue({ milestone, snapshot: connected(90) }), false);
	assert.equal(isMilestoneEventDue({ milestone, snapshot: connected(null) }), true);
	// Marcos sem `eventoAteDias` seguem como antes, mesmo antigos.
	const firstSale = CONTROL_SUCCESS_MILESTONES.find((item) => item.chave === "primeira_venda");
	assert.ok(firstSale);
	assert.equal(isMilestoneEventDue({ milestone: firstSale, snapshot: snapshot({ primeiraVendaEm: new Date(NOW.getTime() - 90 * DAY) }) }), true);
});

test("cobrança manual, isenção e cortesia contam como conta paga: sem aviso de fim do teste e com empurrões", async () => {
	const { resolveTrialEndingNotice, isAccountLive } = await import("./lifecycle");
	const end = new Date(NOW.getTime() + 2 * DAY);
	assert.equal(resolveTrialEndingNotice({ periodoTesteFim: end, stripeSubscriptionStatus: null, accessBeyondTrial: true, now: NOW }), null);
	assert.notEqual(resolveTrialEndingNotice({ periodoTesteFim: end, stripeSubscriptionStatus: null, accessBeyondTrial: false, now: NOW }), null);
	const expired = new Date(NOW.getTime() - 30 * DAY);
	assert.equal(isAccountLive({ periodoTesteFim: expired, stripeSubscriptionStatus: "canceled", accessBeyondTrial: true, now: NOW }), true);
	assert.equal(isAccountLive({ periodoTesteFim: expired, stripeSubscriptionStatus: "canceled", now: NOW }), false);
});

test("conta viva inclui a carência do teste: quem ainda entra ainda recebe empurrão", async () => {
	const { isAccountLive, resolveStuckNotices } = await import("./lifecycle");
	const endedYesterday = new Date(NOW.getTime() - DAY);
	assert.equal(isAccountLive({ periodoTesteFim: endedYesterday, stripeSubscriptionStatus: null, accessActive: true, now: NOW }), true);
	assert.equal(isAccountLive({ periodoTesteFim: endedYesterday, stripeSubscriptionStatus: null, accessActive: false, now: NOW }), false);
	const stuck = snapshot({ onboardingConcluidoEm: new Date(NOW.getTime() - 5 * DAY), campanhasPreparadas: 2 });
	assert.deepEqual(
		resolveStuckNotices({ snapshot: stuck, periodoTesteFim: endedYesterday, stripeSubscriptionStatus: null, accessActive: true }).map((n) => n.evento),
		["whatsapp_pendente"],
	);
});

test("situação comercial pela decisão de acesso", async () => {
	const { resolveCommercialStanding } = await import("./lifecycle");
	assert.equal(resolveCommercialStanding({ accessActive: true, accessReason: "PAGO", cobrancaManual: false }), "FECHADO");
	assert.equal(resolveCommercialStanding({ accessActive: true, accessReason: "ISENTO", cobrancaManual: false }), "FECHADO");
	assert.equal(resolveCommercialStanding({ accessActive: true, accessReason: "GRACE_PAST_DUE", cobrancaManual: false }), "FECHADO");
	// Boleto combinado com o time é negócio fechado, mesmo durante uma cortesia.
	assert.equal(resolveCommercialStanding({ accessActive: true, accessReason: "CORTESIA", cobrancaManual: true }), "FECHADO");
	assert.equal(resolveCommercialStanding({ accessActive: true, accessReason: "CORTESIA", cobrancaManual: false }), "EM_TESTE");
	assert.equal(resolveCommercialStanding({ accessActive: true, accessReason: "TRIAL_GRACE", cobrancaManual: false }), "EM_TESTE");
	assert.equal(resolveCommercialStanding({ accessActive: true, accessReason: "PROVISORIO", cobrancaManual: false }), "EM_TESTE");
	assert.equal(resolveCommercialStanding({ accessActive: false, accessReason: "BLOQUEADO", cobrancaManual: false }), "EXPIRADO");
	assert.equal(resolveCommercialStanding({ accessActive: false, accessReason: "BLOQUEADO", cobrancaManual: true }), "EXPIRADO");
});

test("funil comercial: pagou não move (Fechado é só pela venda), vencido vai para Nutrição, Negociação e Fechado são do time", async () => {
	const { resolveCommercialStageMove } = await import("./lifecycle");
	const move = (situacao: "FECHADO" | "EM_TESTE" | "EXPIRADO", estagioAtual: string | null) => resolveCommercialStageMove({ situacao, estagioAtual });
	// "Fechado" é o estágio final: o Control recusa o movimento pela API sem a venda registrada.
	assert.equal(move("FECHADO", "Teste grátis"), null);
	assert.equal(move("FECHADO", "Negociação"), null);
	assert.equal(move("FECHADO", "Nutrição"), null);
	assert.equal(move("FECHADO", "Fechado"), null);
	assert.equal(move("FECHADO", null), null);
	assert.equal(move("EXPIRADO", " teste  GRÁTIS "), "Nutrição");
	assert.equal(move("EXPIRADO", "Negociação"), null);
	assert.equal(move("EXPIRADO", "Fechado"), null);
	assert.equal(move("EM_TESTE", "Nutrição"), "Teste grátis");
	assert.equal(move("EM_TESTE", "Teste grátis"), null);
	assert.equal(move("EM_TESTE", "Qualificação"), null);
});

test("negócio fechado: assinatura_ativa uma vez por dia de entrada, nunca para isento nem cartão já em Fechado", async () => {
	const { resolveClosedStandingNotice } = await import("./lifecycle");
	const notice = (
		situacaoComercial: "FECHADO" | "EM_TESTE" | "EXPIRADO",
		accessReason: "PAGO" | "ISENTO" | "GRACE_COBRANCA_MANUAL" | "TRIAL",
		estagioAtual: string | null,
	) => resolveClosedStandingNotice({ situacaoComercial, accessReason, estagioAtual, now: NOW });
	assert.deepEqual(notice("FECHADO", "PAGO", "Teste grátis"), { chave: "aviso:assinatura_ativa:2026-11-21", evento: "assinatura_ativa" });
	assert.equal(notice("FECHADO", "GRACE_COBRANCA_MANUAL", "Nutrição")?.evento, "assinatura_ativa");
	// Fora do quadro comercial também avisa: o time decide onde a venda entra.
	assert.equal(notice("FECHADO", "PAGO", null)?.evento, "assinatura_ativa");
	assert.equal(notice("FECHADO", "PAGO", " fechado "), null);
	assert.equal(notice("FECHADO", "ISENTO", "Teste grátis"), null);
	assert.equal(notice("EM_TESTE", "TRIAL", "Teste grátis"), null);
	assert.equal(notice("EXPIRADO", "TRIAL", "Nutrição"), null);
});

test("avisos por episódio: onboarding parado, regressão por episódio e pagante sem uso", async () => {
	const { resolveEpisodeNotices } = await import("./lifecycle");
	const events = (
		overrides: Partial<TControlLifecycleSnapshot>,
		options: { accountLive?: boolean; situacaoComercial?: "FECHADO" | "EM_TESTE" | "EXPIRADO"; isento?: boolean } = {},
	) =>
		resolveEpisodeNotices({
			snapshot: snapshot(overrides),
			accountLive: options.accountLive ?? true,
			situacaoComercial: options.situacaoComercial ?? "EM_TESTE",
			isento: options.isento ?? false,
		});

	// Criou há 2 dias e não concluiu o onboarding.
	assert.deepEqual(
		events({}).map((n) => n.chave),
		["aviso:onboarding_parado"],
	);
	// Criou há poucas horas: ainda não está parado.
	assert.deepEqual(events({ organizacaoCriadaEm: new Date(NOW.getTime() - 3 * 60 * 60 * 1000) }), []);
	// Conta bloqueada: nada.
	assert.deepEqual(events({}, { accountLive: false }), []);

	const done = { onboardingConcluidoEm: new Date(NOW.getTime() - DAY) };
	const lastDelivery = new Date("2026-10-30T15:00:00Z");
	const regression = (motivo: "CANAL_PERDIDO" | "SEM_ENVIO" | "SEM_VENDA", desde: Date | null) =>
		events({ ...done, ativacao: { segmento: "CRM_BALCAO", ativado: true, regressao: { motivo, desde }, proximaAcao: "Revisar campanhas" } });
	assert.deepEqual(
		regression("SEM_ENVIO", lastDelivery).map((n) => [n.chave, n.evento]),
		[["aviso:campanhas_pararam:2026-10-30", "campanhas_pararam"]],
	);
	// Voltou a entregar e parou de novo: outro episódio, outra chave.
	assert.notEqual(regression("SEM_ENVIO", new Date("2026-11-05T15:00:00Z"))[0]?.chave, "aviso:campanhas_pararam:2026-10-30");
	assert.equal(regression("CANAL_PERDIDO", null)[0]?.chave, "aviso:canal_whatsapp_perdido:sem-data");
	assert.equal(regression("SEM_VENDA", lastDelivery)[0]?.evento, "erp_sem_venda");

	// Pagante há 20 dias sem ativar: avisa o time. Isento (conta interna) não.
	const paying = {
		...done,
		organizacaoCriadaEm: new Date(NOW.getTime() - 20 * DAY),
		ativacao: { segmento: "SEM_FONTE" as const, ativado: false, regressao: null, proximaAcao: "Definir a fonte de vendas" },
	};
	assert.deepEqual(
		events(paying, { situacaoComercial: "FECHADO" }).map((n) => n.evento),
		["pagante_sem_uso"],
	);
	assert.deepEqual(events(paying, { situacaoComercial: "FECHADO", isento: true }), []);
	assert.deepEqual(events(paying, { situacaoComercial: "EM_TESTE" }), []);
	assert.deepEqual(events({ ...paying, organizacaoCriadaEm: new Date(NOW.getTime() - 5 * DAY) }, { situacaoComercial: "FECHADO" }), []);
	assert.deepEqual(events({ ...paying, ativacao: { ...paying.ativacao, ativado: true } }, { situacaoComercial: "FECHADO" }), []);
});

test("avisos de retenção: pagamento falhando por episódio e cancelamento só de quem pagava", async () => {
	const { previousCommercialStanding, resolveSubscriptionNotices } = await import("./lifecycle");
	const base = {
		situacaoAnterior: null,
		situacaoComercial: "FECHADO" as const,
		stripeSubscriptionStatusUltimaAlteracao: null,
		assinaturaManualPagoFim: null,
		now: NOW,
	};

	const failedAt = new Date("2026-11-18T10:00:00Z");
	assert.deepEqual(
		resolveSubscriptionNotices({ ...base, accessReason: "GRACE_PAST_DUE", stripeSubscriptionStatusUltimaAlteracao: failedAt }).map((n) => n.chave),
		["aviso:pagamento_falhando:2026-11-18"],
	);
	const manualEnd = new Date("2026-11-10T03:00:00Z");
	assert.deepEqual(
		resolveSubscriptionNotices({ ...base, accessReason: "GRACE_COBRANCA_MANUAL", assinaturaManualPagoFim: manualEnd }).map((n) => n.chave),
		["aviso:pagamento_falhando:2026-11-10"],
	);
	assert.deepEqual(resolveSubscriptionNotices({ ...base, accessReason: "PAGO" }), []);

	// Era pagante e deixou de ser: cancelou (com ou sem cortesia) ou a carência acabou.
	const cancelled = resolveSubscriptionNotices({ ...base, accessReason: "BLOQUEADO", situacaoAnterior: "FECHADO", situacaoComercial: "EXPIRADO" });
	assert.deepEqual(
		cancelled.map((n) => [n.chave, n.evento]),
		[["aviso:assinatura_cancelada:2026-11-21", "assinatura_cancelada"]],
	);
	assert.equal(
		resolveSubscriptionNotices({ ...base, accessReason: "CORTESIA", situacaoAnterior: "FECHADO", situacaoComercial: "EM_TESTE" })[0]?.evento,
		"assinatura_cancelada",
	);
	// Teste que venceu não é cancelamento; primeira sincronização também não.
	assert.deepEqual(
		resolveSubscriptionNotices({ ...base, accessReason: "BLOQUEADO", situacaoAnterior: "EM_TESTE", situacaoComercial: "EXPIRADO" }),
		[],
	);
	assert.deepEqual(resolveSubscriptionNotices({ ...base, accessReason: "BLOQUEADO", situacaoComercial: "EXPIRADO" }), []);

	assert.equal(previousCommercialStanding(["primeira_venda", "comercial:FECHADO"]), "FECHADO");
	assert.equal(previousCommercialStanding(["primeira_venda"]), null);
});

test("NPS periódico: quem nunca recebeu recebe já; depois a cada 90 dias do último", () => {
	const base = ["boas_vindas", "primeira_campanha", "primeiro_mes"];
	// Primeiro mês registrado pelo backfill (sem chave de NPS): nunca recebeu, sai agora.
	assert.deepEqual(resolvePeriodicNpsNotice({ marcosEnviados: base, accountLive: true, now: NOW }), {
		chave: "aviso:nps_periodico:2026-11-21",
		evento: "nps_periodico",
		ultimoNps: null,
	});
	// Recebeu o NPS do primeiro mês há 89 dias: ainda não; com 90, sai.
	const firstMonth = firstMonthNpsKey(new Date(NOW.getTime() - 89 * DAY));
	assert.equal(resolvePeriodicNpsNotice({ marcosEnviados: [...base, firstMonth], accountLive: true, now: NOW }), null);
	const later = new Date(NOW.getTime() + DAY);
	assert.equal(
		resolvePeriodicNpsNotice({ marcosEnviados: [...base, firstMonth], accountLive: true, now: later })?.chave,
		"aviso:nps_periodico:2026-11-22",
	);
	// O periódico conta a partir do mais recente, qualquer que seja o tipo.
	const keys = [...base, firstMonthNpsKey(new Date("2026-01-10T12:00:00Z")), "aviso:nps_periodico:2026-10-01"];
	assert.equal(lastNpsSentAt(keys)?.toISOString().slice(0, 10), "2026-10-01");
	assert.equal(resolvePeriodicNpsNotice({ marcosEnviados: keys, accountLive: true, now: NOW }), null);
});

test("NPS periódico: só para conta viva que passou do primeiro mês", () => {
	assert.equal(resolvePeriodicNpsNotice({ marcosEnviados: ["boas_vindas", "primeira_campanha"], accountLive: true, now: NOW }), null);
	assert.equal(resolvePeriodicNpsNotice({ marcosEnviados: ["primeiro_mes"], accountLive: false, now: NOW }), null);
});
