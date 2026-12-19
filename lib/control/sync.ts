import { createHash } from "node:crypto";
import { SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS, hasAccessBeyondTrial, resolveOrganizationSubscriptionAccess } from "@/config";

import { resolveActivation } from "@/lib/onboarding/activation";
import { composeActivationFacts } from "@/lib/onboarding/activation-status";
import { loadOrganizationActivity } from "@/lib/onboarding/activity";
import { getOnboardingReadiness } from "@/lib/onboarding/readiness";
import {
	ControlApiError,
	createControlOpportunity,
	getControlOpportunity,
	isControlLifecycleSyncEnabled,
	listControlBoards,
	listControlLossReasons,
	listControlOpportunityCustomFieldKeys,
	logControlInteraction,
	moveControlOpportunityStage,
	registerControlOpportunityLoss,
	sendControlEvent,
	type TControlBoard,
	updateControlOpportunity,
} from "@/services/control";
import { db } from "@/services/drizzle";
import { campaigns, controlLifecycleSyncs } from "@/services/drizzle/schema";
import { count, eq, sql } from "drizzle-orm";

import {
	buildControlCustomFields,
	COMMERCIAL_STANDING_KEY_PREFIX,
	commercialStandingKey,
	CONTROL_COMMERCIAL_BOARD_NAME,
	CONTROL_COMMERCIAL_TRIAL_STAGE_NAME,
	CONTROL_DELETED_ORGANIZATION_LOSS_REASON,
	CONTROL_SUCCESS_BOARD_NAME,
	controlOrganizationReference,
	isAccountLive,
	firstMonthNpsKey,
	isMilestoneEventDue,
	normalizeStageName,
	planControlLifecycleSync,
	previousCommercialStanding,
	resolveClosedStandingNotice,
	resolveCommercialStageMove,
	resolveCommercialStanding,
	resolveEpisodeNotices,
	resolvePeriodicNpsNotice,
	resolveStuckNotices,
	resolveSubscriptionNotices,
	resolveTrialEndingNotice,
	shouldBackfillSilently,
	shouldMoveSuccessStage,
	type TControlCustomFieldValues,
	type TControlLifecycleSnapshot,
} from "./lifecycle";

/**
 * Leva o ciclo de vida de uma organização ao Syncroniza Control (análise de ativação §9).
 *
 * 1. Garante a oportunidade da organização no Control — criada uma vez, no "Funil Comercial
 *    RecompraCRM" em "Teste grátis", e encontrada depois por `ref:recompracrm:org_<id>`.
 * 2. Avança o cartão no "SUCESSO DO CLIENTE" até o marco mais adiantado (só para frente).
 * 3. Para cada marco novo, envia um evento (gatilho "Evento de sistema integrado") e uma interação.
 * 4. Atualiza os campos personalizados que existirem no Control, só quando mudarem.
 *
 * Idempotente de ponta a ponta: os eventos deduplicam por `eventId` e as interações por chave de
 * idempotência, então uma retentativa depois de uma falha no meio não duplica nada lá.
 */

const CATALOG_TTL_MS = 10 * 60 * 1000;
let boardsCache: { at: number; boards: TControlBoard[] } | null = null;
let customFieldKeysCache: { at: number; keys: string[] } | null = null;

async function getBoards() {
	if (boardsCache && Date.now() - boardsCache.at < CATALOG_TTL_MS) return boardsCache.boards;
	boardsCache = { at: Date.now(), boards: await listControlBoards() };
	return boardsCache.boards;
}

async function getCustomFieldKeys() {
	if (customFieldKeysCache && Date.now() - customFieldKeysCache.at < CATALOG_TTL_MS) return customFieldKeysCache.keys;
	customFieldKeysCache = { at: Date.now(), keys: await listControlOpportunityCustomFieldKeys() };
	return customFieldKeysCache.keys;
}

/** Recusas do Control a um movimento de estágio: já ganha ou perdida (409), critérios ou estágio final (412). */
const MOVE_REFUSED_STATUSES = new Set([409, 412]);

function findBoard(boards: TControlBoard[], name: string) {
	return boards.find((board) => normalizeStageName(board.nome) === normalizeStageName(name)) ?? null;
}

async function loadOrganization(organizationId: string) {
	return db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, organizationId),
		columns: {
			id: true,
			nome: true,
			email: true,
			telefone: true,
			cnpj: true,
			slug: true,
			atuacaoNicho: true,
			stripeSubscriptionId: true,
			assinaturaPlano: true,
			...SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS,
			dataInsercao: true,
			dataOnboardingConclusao: true,
			aquisicao: true,
		},
		with: { autor: { columns: { nome: true, email: true, telefone: true } } },
	});
}
type TSyncOrganization = NonNullable<Awaited<ReturnType<typeof loadOrganization>>>;

async function loadSnapshot(organization: TSyncOrganization, now: Date) {
	const organizationId = organization.id;
	// Vendas, entregas e resgates vêm do mesmo leitor que a ativação do hub usa: os dois contam igual.
	const [readiness, activity, [campaignCounts]] = await Promise.all([
		getOnboardingReadiness({ executor: db, organizationId }),
		loadOrganizationActivity({ executor: db, organizationId, criadaEm: organization.dataInsercao, now }),
		db
			.select({ total: count(), ativas: sql<number>`count(*) filter (where ${campaigns.ativo})::integer` })
			.from(campaigns)
			.where(eq(campaigns.organizacaoId, organizationId)),
	]);

	// As organizações anteriores ao onboarding novo não têm campanhas de preset; o que conta é ter
	// campanhas, de qualquer origem.
	const campanhasPreparadas = Math.max(campaignCounts?.total ?? 0, readiness.campanhas.length);

	// A mesma leitura de ativação do hub ("Primeiros passos"), sem consulta a mais: segmento,
	// regressão e a próxima ação vão nos eventos para o Control conversar com o que a loja vê.
	const activation = resolveActivation(composeActivationFacts({ readiness, activity, organization, now }));

	const snapshot: TControlLifecycleSnapshot = {
		organizacaoCriadaEm: organization.dataInsercao,
		onboardingConcluidoEm: organization.dataOnboardingConclusao,
		cashbackConfigurado: readiness.cashback.estado !== "NAO_CONFIGURADO",
		campanhasPreparadas,
		fonteDadosDefinida: readiness.fonteDados.definida,
		whatsappOficialConectado: readiness.whatsapp.oficialConectadoEm !== null,
		whatsappOficialConectadoEm: readiness.whatsapp.oficialConectadoEm,
		primeiraVendaEm: activity.primeiraVendaEm,
		primeiroEnvioCampanhaEm: activity.envios.primeiraEntregaEm,
		primeiroResgateEm: activity.primeiroResgateEm,
		enviosCampanhaUltimos14Dias: activity.envios.entregas14Dias,
		ativacao: {
			segmento: activation.segmento,
			ativado: activation.ativado,
			regressao: activation.regressao,
			proximaAcao: activation.proximaAcao?.rotulo ?? null,
		},
		now,
	};

	const customFields: TControlCustomFieldValues = {
		organizacao_id: organization.id,
		plano: organization.assinaturaPlano,
		segmento: organization.atuacaoNicho,
		// Cobrança manual não tem status no Stripe (ou tem o de uma assinatura antiga, que engana).
		assinatura_status: organization.assinaturaCobranca === "MANUAL" ? "cobranca_manual" : organization.stripeSubscriptionStatus,
		fim_do_teste: organization.periodoTesteFim ? organization.periodoTesteFim.toISOString().slice(0, 10) : null,
		fonte_de_dados: readiness.fonteDados.modo,
		whatsapp: readiness.whatsapp.numero,
		campanhas_ativas: campaignCounts?.ativas ?? 0,
		envios_campanha_14d: activity.envios.entregas14Dias,
		// Primeiro toque de quem criou a conta (organizations.aquisicao). Nulo nas criadas antes
		// da captura e nas criadas pelo admin.
		aquisicao_canal: organization.aquisicao?.canal ?? null,
		aquisicao_origem: organization.aquisicao?.origem ?? null,
		aquisicao_midia: organization.aquisicao?.midia ?? null,
		aquisicao_campanha: organization.aquisicao?.campanha ?? null,
		aquisicao_referenciador: organization.aquisicao?.referenciador ?? null,
		aquisicao_pagina_entrada: organization.aquisicao?.paginaEntrada ?? null,
	};

	return { snapshot, customFields };
}

/** O que uma sincronização faz (ou faria, na simulação) no Control, na ordem em que acontece. */
export type TControlPlannedAction =
	| { tipo: "CRIAR_OPORTUNIDADE"; quadro: string | null; estagio: string | null }
	| { tipo: "MOVER_ESTAGIO"; quadro: string; de: string | null; para: string }
	| { tipo: "ESTAGIO_RECUSADO"; quadro: string; para: string; motivo: string }
	| { tipo: "REGISTRAR_ENTREGUE_SEM_EVENTO"; chaves: string[] }
	| { tipo: "EVENTO"; evento: string; chave: string; propriedades: Record<string, unknown> }
	| { tipo: "INTERACAO"; titulo: string; chave: string }
	| { tipo: "REGISTRAR_SITUACAO_COMERCIAL"; situacao: string }
	| { tipo: "ATUALIZAR_CAMPOS"; campos: Record<string, string | number | boolean | null> };

export type TControlLifecycleSyncResult =
	| { status: "DESLIGADO" | "SEM_ORGANIZACAO" }
	| {
			status: "SINCRONIZADO" | "SIMULADO";
			/** Null só na simulação de uma organização que ainda não tem oportunidade no Control. */
			oportunidadeId: string | null;
			marcosNovos: string[];
			backfillSilencioso: boolean;
			estagioMovidoPara: string | null;
			estagioComercialMovidoPara: string | null;
			camposAtualizados: boolean;
			acoes: TControlPlannedAction[];
	  };

/**
 * `dryRun`: simula. Lê a organização, o estado salvo e o Control (quadros, estágio atual do cartão,
 * campos disponíveis) como a sincronização de verdade, mas não cria, move, envia nem grava nada —
 * nem lá, nem em `control_lifecycle_syncs`. Devolve em `acoes` o que seria feito. Serve para
 * conferir, antes de um deploy que muda as regras, quais eventos e movimentos a primeira rodada do
 * cron vai disparar (`scripts/control-lifecycle-dry-run.ts`).
 */
export async function syncControlLifecycle({
	organizationId,
	now = new Date(),
	dryRun = false,
}: {
	organizationId: string;
	now?: Date;
	dryRun?: boolean;
}): Promise<TControlLifecycleSyncResult> {
	if (!isControlLifecycleSyncEnabled()) return { status: "DESLIGADO" };

	const organization = await loadOrganization(organizationId);
	if (!organization) return { status: "SEM_ORGANIZACAO" };

	const [state, { snapshot, customFields }, boards] = await Promise.all([
		db.query.controlLifecycleSyncs.findFirst({ where: (fields, { eq }) => eq(fields.organizacaoId, organizationId) }),
		loadSnapshot(organization, now),
		getBoards(),
	]);
	const reference = controlOrganizationReference(organizationId);
	const commercialBoard = findBoard(boards, CONTROL_COMMERCIAL_BOARD_NAME);
	const successBoard = findBoard(boards, CONTROL_SUCCESS_BOARD_NAME);
	const sent = new Set(state?.marcosEnviados ?? []);
	// Vão em todo evento: o workflow escolhe a conversa pelo segmento e pela próxima ação da loja.
	const baseProperties = {
		organizacaoId: organizationId,
		segmento: snapshot.ativacao?.segmento ?? null,
		ativado: snapshot.ativacao?.ativado ?? false,
		proximaAcao: snapshot.ativacao?.proximaAcao ?? null,
		// E pelo canal que trouxe a loja (boas-vindas de quem veio de anúncio ≠ de quem veio de parceiro).
		canalAquisicao: organization.aquisicao?.canal ?? null,
	};

	const actions: TControlPlannedAction[] = [];
	const persist = async (values: Partial<typeof controlLifecycleSyncs.$inferInsert>) => {
		if (dryRun) return;
		await db
			.insert(controlLifecycleSyncs)
			.values({ organizacaoId: organizationId, ...values })
			.onConflictDoUpdate({ target: controlLifecycleSyncs.organizacaoId, set: values });
	};

	// 1. Oportunidade. A criação usa a referência como chave de idempotência do lado do Control:
	// se a resposta se perdeu, repetir devolve a mesma oportunidade.
	const trialStage =
		commercialBoard?.estagios.find((stage) => normalizeStageName(stage.nome) === normalizeStageName(CONTROL_COMMERCIAL_TRIAL_STAGE_NAME)) ?? null;
	let opportunityId = state?.controlOportunidadeId ?? null;
	let justCreated = false;
	if (!opportunityId) {
		actions.push({
			tipo: "CRIAR_OPORTUNIDADE",
			quadro: commercialBoard && trialStage ? commercialBoard.nome : null,
			estagio: commercialBoard && trialStage ? trialStage.nome : null,
		});
		justCreated = true;
	}
	if (!opportunityId && !dryRun) {
		const owner = organization.autor;
		// O contato da loja vem primeiro: quando o time cria a conta para o cliente, o "responsável" é
		// alguém da Syncroniza, e o Control casaria todas essas lojas com o mesmo cliente.
		const email = organization.email || owner?.email || undefined;
		const telefone = organization.telefone || owner?.telefone || undefined;
		// O cliente no Control é a loja (o CRM da Syncroniza é B2B), com o contato da loja quando houver.
		const created = await createControlOpportunity({
			referenciaExterna: reference,
			reaproveitarAberta: false,
			cliente: { nome: organization.nome, email, telefone, cpfCnpj: organization.cnpj || undefined },
			oportunidade: {
				nome: organization.nome,
				observacoes: `Organização ${organization.nome} no RecompraCRM (id ${organization.id}). Responsável: ${owner?.nome ?? "não informado"}.`,
				...(commercialBoard && trialStage ? { quadroKanbanId: commercialBoard.id, estagioKanbanId: trialStage.id } : {}),
			},
		});
		opportunityId = created.oportunidadeId;
		await persist({ controlOportunidadeId: opportunityId, marcosEnviados: [...sent] });
	}

	// Os efeitos no Control passam por aqui: cada um vira uma ação na lista e, fora da simulação, a
	// chamada. Na simulação de uma organização sem oportunidade, as leituras do cartão usam o que a
	// criação faria (só o "Teste grátis" no funil comercial).
	const sendEvent = async (evento: string, chave: string, propriedades: Record<string, unknown>, dataOcorrencia: string) => {
		actions.push({ tipo: "EVENTO", evento, chave, propriedades });
		if (dryRun || !opportunityId) return;
		await sendControlEvent({ evento, eventId: `${reference}:${chave}`, oportunidadeId: opportunityId, propriedades, dataOcorrencia });
	};
	const readStage = async (boardId: string) => {
		if (opportunityId) {
			const current = await getControlOpportunity(opportunityId);
			return current.estagiosKanban.find((connection) => connection.quadroKanbanId === boardId)?.estagio ?? null;
		}
		return boardId === commercialBoard?.id && trialStage ? trialStage.nome : null;
	};
	// Um movimento recusado pelo Control (estágio final, critérios de entrada) fica registrado como
	// ação e não derruba a sincronização: sem isso, a recusa interrompia os passos seguintes (campos,
	// situação comercial) e se repetia a cada hora para sempre.
	const moveStage = async (board: TControlBoard, de: string | null, para: string, idempotencyKey: string) => {
		const target = board.estagios.find((stage) => normalizeStageName(stage.nome) === normalizeStageName(para));
		if (target?.final) {
			actions.push({ tipo: "ESTAGIO_RECUSADO", quadro: board.nome, para, motivo: "Estágio final: o Control só fecha pelo fluxo de nova venda." });
			return null;
		}
		actions.push({ tipo: "MOVER_ESTAGIO", quadro: board.nome, de, para });
		if (dryRun || !opportunityId) return para;
		try {
			const moved = await moveControlOpportunityStage(opportunityId, { quadroKanbanId: board.id, estagio: para }, idempotencyKey);
			return moved.alterado ? moved.estagio : null;
		} catch (error) {
			if (!(error instanceof ControlApiError) || !MOVE_REFUSED_STATUSES.has(error.status)) throw error;
			actions.push({ tipo: "ESTAGIO_RECUSADO", quadro: board.nome, para, motivo: error.message });
			console.warn("[CONTROL_LIFECYCLE] Movimento recusado pelo Control", organizationId, para, error.message);
			return null;
		}
	};

	// 2. Estágio no quadro de sucesso. Só consulta o Control quando há algo novo a decidir.
	const plan = planControlLifecycleSync({
		snapshot,
		marcosEnviados: [...sent],
		estagiosDoQuadro: successBoard?.estagios.map((stage) => stage.nome) ?? [],
	});
	let movedTo: string | null = null;
	if (successBoard && plan.estagioAlvo && (justCreated || plan.novosMarcos.length > 0)) {
		const currentStage = await readStage(successBoard.id);
		if (shouldMoveSuccessStage({ estagioAtual: currentStage, estagioAlvo: plan.estagioAlvo })) {
			movedTo = await moveStage(successBoard, currentStage, plan.estagioAlvo, `${reference}:estagio:${normalizeStageName(plan.estagioAlvo)}`);
		}
	}

	// 3. Marcos novos: evento + interação, e o marco só é dado como entregue depois dos dois.
	//
	// Backfill silencioso: na primeira sincronização de uma organização que já existia, os marcos que
	// ela alcançou meses atrás não viram eventos — um workflow de parabéns pela primeira campanha
	// dispararia com meses de atraso. Eles são só registrados como entregues; o cartão vai direto ao
	// estágio certo (passo 2).
	const isBackfill = shouldBackfillSilently({ marcosEnviados: state?.marcosEnviados ?? [], organizacaoCriadaEm: organization.dataInsercao, now });
	const newMilestones: string[] = [];
	if (isBackfill) {
		if (plan.novosMarcos.length > 0)
			actions.push({ tipo: "REGISTRAR_ENTREGUE_SEM_EVENTO", chaves: plan.novosMarcos.map((milestone) => milestone.chave) });
		for (const milestone of plan.novosMarcos) sent.add(milestone.chave);
		await persist({ marcosEnviados: [...sent] });
	}
	for (const milestone of isBackfill ? [] : plan.novosMarcos) {
		const occurredAt = (milestone.quando(snapshot) ?? now).toISOString();
		// Marco descoberto tarde (ver `eventoAteDias`): fica na linha do tempo com a data real, mas sem
		// evento, para nenhum workflow comemorar algo de meses atrás.
		if (isMilestoneEventDue({ milestone, snapshot })) {
			await sendEvent(milestone.evento, milestone.chave, { ...baseProperties, marco: milestone.chave }, occurredAt);
			// O workflow 9 do Control responde a este evento com o NPS do primeiro mês; a data conta o
			// intervalo do NPS periódico.
			if (milestone.chave === "primeiro_mes") sent.add(firstMonthNpsKey(now));
		}
		actions.push({ tipo: "INTERACAO", titulo: milestone.titulo, chave: `interacao:${milestone.chave}` });
		if (!dryRun && opportunityId) {
			await logControlInteraction(
				{ oportunidadeId: opportunityId, titulo: milestone.titulo, canal: "SITE", dataInteracao: occurredAt },
				`${reference}:interacao:${milestone.chave}`,
			);
		}
		sent.add(milestone.chave);
		newMilestones.push(milestone.chave);
		await persist({ marcosEnviados: [...sent] });
	}

	// 3b. Aviso de fim do teste: evento de serviço, não marco (não move o cartão). Vale também no
	// backfill, porque é sobre o teste que termina agora, não sobre o passado.
	// Cobrança manual paga, isenção e cortesia não aparecem no status do Stripe: vêm da decisão de acesso.
	const access = resolveOrganizationSubscriptionAccess(organization, now);
	const accessBeyondTrial = hasAccessBeyondTrial(access);
	const trialNotice = resolveTrialEndingNotice({
		periodoTesteFim: organization.periodoTesteFim,
		stripeSubscriptionStatus: organization.stripeSubscriptionStatus,
		accessBeyondTrial,
		now,
	});
	if (trialNotice && !sent.has(trialNotice.chave)) {
		await sendEvent(trialNotice.evento, trialNotice.chave, { ...baseProperties, fimDoTeste: trialNotice.fimDoTeste }, now.toISOString());
		sent.add(trialNotice.chave);
		newMilestones.push(trialNotice.chave);
		await persist({ marcosEnviados: [...sent] });
	}

	// 3c. Avisos de "parado", pelo estado de agora (o cartão pode nunca entrar no estágio do
	// empurrão). Uma vez cada; valem também no backfill, porque são sobre a situação atual.
	for (const notice of resolveStuckNotices({
		snapshot,
		periodoTesteFim: organization.periodoTesteFim,
		stripeSubscriptionStatus: organization.stripeSubscriptionStatus,
		accessBeyondTrial,
		accessActive: access.active,
	})) {
		if (sent.has(notice.chave)) continue;
		await sendEvent(notice.evento, notice.chave, { ...baseProperties, aviso: notice.evento }, now.toISOString());
		sent.add(notice.chave);
		newMilestones.push(notice.chave);
		await persist({ marcosEnviados: [...sent] });
	}

	// 3d. Avisos por episódio: onboarding parado, regressão (a mesma do hub) e pagante sem uso.
	const situacaoComercial = resolveCommercialStanding({
		accessActive: access.active,
		accessReason: access.reason,
		cobrancaManual: organization.assinaturaCobranca === "MANUAL",
	});
	const accountLive = isAccountLive({
		periodoTesteFim: organization.periodoTesteFim,
		stripeSubscriptionStatus: organization.stripeSubscriptionStatus,
		accessBeyondTrial,
		accessActive: access.active,
		now,
	});
	for (const notice of resolveEpisodeNotices({ snapshot, accountLive, situacaoComercial, isento: access.reason === "ISENTO" })) {
		if (sent.has(notice.chave)) continue;
		await sendEvent(
			notice.evento,
			notice.chave,
			{ ...baseProperties, aviso: notice.evento, desde: notice.desde ? notice.desde.toISOString().slice(0, 10) : null },
			now.toISOString(),
		);
		sent.add(notice.chave);
		newMilestones.push(notice.chave);
		await persist({ marcosEnviados: [...sent] });
	}

	// 3e. Retenção: pagamento falhando (por episódio de carência) e assinatura cancelada (pagante que
	// deixou de ser). Lê a situação comercial anterior antes do passo 3f trocá-la.
	for (const notice of resolveSubscriptionNotices({
		accessReason: access.reason,
		situacaoAnterior: previousCommercialStanding(sent),
		situacaoComercial,
		stripeSubscriptionStatusUltimaAlteracao: organization.stripeSubscriptionStatusUltimaAlteracao,
		assinaturaManualPagoFim: organization.assinaturaManualPagoFim,
		now,
	})) {
		if (sent.has(notice.chave)) continue;
		await sendEvent(
			notice.evento,
			notice.chave,
			{
				...baseProperties,
				aviso: notice.evento,
				desde: notice.desde ? notice.desde.toISOString().slice(0, 10) : null,
				situacaoComercial,
				motivoAcesso: access.reason,
				diasRestantes: access.daysRemaining,
				stripeStatus: organization.stripeSubscriptionStatus,
				cobranca: organization.assinaturaCobranca,
				plano: organization.assinaturaPlano,
			},
			now.toISOString(),
		);
		sent.add(notice.chave);
		newMilestones.push(notice.chave);
		await persist({ marcosEnviados: [...sent] });
	}

	// 3e'. NPS periódico: a cada 90 dias para quem passou do primeiro mês, já na primeira vez para
	// quem nunca recebeu um (primeiro mês registrado pelo backfill silencioso).
	const npsNotice = resolvePeriodicNpsNotice({ marcosEnviados: [...sent], accountLive, now });
	if (npsNotice && !sent.has(npsNotice.chave)) {
		await sendEvent(
			npsNotice.evento,
			npsNotice.chave,
			{ ...baseProperties, aviso: npsNotice.evento, ultimoNps: npsNotice.ultimoNps ? npsNotice.ultimoNps.toISOString().slice(0, 10) : null },
			now.toISOString(),
		);
		sent.add(npsNotice.chave);
		newMilestones.push(npsNotice.chave);
		await persist({ marcosEnviados: [...sent] });
	}

	// 3f. Funil comercial: só consulta o Control quando a situação mudou desde a última vez. A
	// situação fica registrada mesmo sem movimento (cartão em "Negociação", fora do quadro), para o
	// time poder arrastar o cartão sem a automação brigar com ele toda hora.
	let commercialMovedTo: string | null = null;
	const standingKey = commercialStandingKey(situacaoComercial);
	if (commercialBoard && !sent.has(standingKey)) {
		const currentStage = await readStage(commercialBoard.id);
		// Pagou: o cartão não vai sozinho para "Fechado" (estágio final, só pela venda). O evento é
		// para o time registrar a venda, que marca o ganho e move o cartão no Control.
		const closedNotice = resolveClosedStandingNotice({ situacaoComercial, accessReason: access.reason, estagioAtual: currentStage, now });
		if (closedNotice && !sent.has(closedNotice.chave)) {
			await sendEvent(
				closedNotice.evento,
				closedNotice.chave,
				{
					...baseProperties,
					aviso: closedNotice.evento,
					motivoAcesso: access.reason,
					estagioAtual: currentStage,
					stripeStatus: organization.stripeSubscriptionStatus,
					cobranca: organization.assinaturaCobranca,
					plano: organization.assinaturaPlano,
				},
				now.toISOString(),
			);
			sent.add(closedNotice.chave);
			newMilestones.push(closedNotice.chave);
		}
		const target = resolveCommercialStageMove({ situacao: situacaoComercial, estagioAtual: currentStage });
		const targetExists = target && commercialBoard.estagios.some((stage) => normalizeStageName(stage.nome) === normalizeStageName(target));
		if (target && targetExists) {
			commercialMovedTo = await moveStage(
				commercialBoard,
				currentStage,
				target,
				`${reference}:comercial:${situacaoComercial}:${now.toISOString().slice(0, 10)}`,
			);
		}
		actions.push({ tipo: "REGISTRAR_SITUACAO_COMERCIAL", situacao: situacaoComercial });
		for (const key of sent) if (key.startsWith(COMMERCIAL_STANDING_KEY_PREFIX)) sent.delete(key);
		sent.add(standingKey);
		await persist({ marcosEnviados: [...sent] });
	}

	// 4. Campos personalizados, só quando mudaram desde o último envio.
	const fieldsHash = createHash("sha256").update(JSON.stringify(customFields)).digest("hex");
	let fieldsUpdated = false;
	if (fieldsHash !== state?.camposHash) {
		const values = buildControlCustomFields({ valores: customFields, chavesDisponiveis: await getCustomFieldKeys() });
		if (Object.keys(values).length > 0) {
			actions.push({ tipo: "ATUALIZAR_CAMPOS", campos: values });
			if (!dryRun && opportunityId) await updateControlOpportunity(opportunityId, { camposPersonalizados: values });
			fieldsUpdated = true;
		}
	}

	await persist({ camposHash: fieldsHash, dataUltimaSincronizacao: now, ultimoErro: null });
	return {
		status: dryRun ? "SIMULADO" : "SINCRONIZADO",
		oportunidadeId: opportunityId,
		marcosNovos: newMilestones,
		backfillSilencioso: isBackfill,
		estagioMovidoPara: movedTo,
		estagioComercialMovidoPara: commercialMovedTo,
		camposAtualizados: fieldsUpdated,
		acoes: actions,
	};
}

/**
 * Versão para os pontos do produto (criação da organização, onboarding): nunca lança. Uma falha no
 * Control não pode travar o onboarding — ela fica registrada e o cron horário reconcilia.
 */
export async function syncControlLifecycleSafely(organizationId: string) {
	if (!isControlLifecycleSyncEnabled()) return null;
	try {
		return await syncControlLifecycle({ organizationId });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.error("[CONTROL_LIFECYCLE] Falha ao sincronizar organização", organizationId, message);
		try {
			await db
				.insert(controlLifecycleSyncs)
				.values({ organizacaoId: organizationId, ultimoErro: message.slice(0, 2000) })
				.onConflictDoUpdate({ target: controlLifecycleSyncs.organizacaoId, set: { ultimoErro: message.slice(0, 2000) } });
		} catch {
			// O registro do erro é auxiliar; a falha original já foi logada.
		}
		return null;
	}
}

/**
 * Organização excluída: a oportunidade dela no Control vira perdida, com o motivo
 * `CONTROL_DELETED_ORGANIZATION_LOSS_REASON`, para o cartão não ficar órfão no funil nem receber
 * workflows de uma conta que não existe mais. Chamada depois do commit da exclusão.
 *
 * Acha a oportunidade pela referência (`ref:recompracrm:org_<id>`): a linha de
 * `control_lifecycle_syncs` some junto com a organização. Nunca lança — oportunidade inexistente
 * (404) ou já ganha/perdida (409) são resultados normais, e a exclusão não pode falhar por isso.
 */
export async function markControlOrganizationLostSafely({ organizationId, organizationName }: { organizationId: string; organizationName: string }) {
	if (!isControlLifecycleSyncEnabled()) return null;
	try {
		const reasons = await listControlLossReasons();
		const reason = reasons.find((candidate) => normalizeStageName(candidate.titulo) === normalizeStageName(CONTROL_DELETED_ORGANIZATION_LOSS_REASON));
		if (!reason) {
			console.error(
				`[CONTROL_LIFECYCLE] Motivo de perda "${CONTROL_DELETED_ORGANIZATION_LOSS_REASON}" não existe no Control; cartão mantido.`,
				organizationId,
			);
			return null;
		}
		const reference = controlOrganizationReference(organizationId);
		return await registerControlOpportunityLoss(
			`ref:${reference}`,
			{ motivoPerdaId: reason.id, detalhe: `Organização ${organizationName} (id ${organizationId}) excluída no RecompraCRM.` },
			`${reference}:perda:exclusao`,
		);
	} catch (error) {
		if (error instanceof ControlApiError && (error.status === 404 || error.status === 409)) return null;
		console.error(
			"[CONTROL_LIFECYCLE] Falha ao marcar a oportunidade da organização excluída como perdida",
			organizationId,
			error instanceof Error ? error.message : error,
		);
		return null;
	}
}
