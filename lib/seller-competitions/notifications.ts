import { resolveOrganizationSubscriptionAccess, SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS } from "@/config";
import { getAppBaseUrl } from "@/lib/organizations/poi-qr-codes";
import { sendTemplateWhatsappMessage, uploadMediaToWhatsapp } from "@/lib/whatsapp";
import { getPlatformWhatsappSender, type TPlatformWhatsappSender } from "@/lib/whatsapp/platform-sender";
import { formatPhoneForInternalGateway, sanitizeTemplateParameter } from "@/lib/whatsapp/utils";
import { db } from "@/services/drizzle";
import { organizations, sellerCompetitionNotifications, type TSellerCompetitionEntity, type TSellerCompetitionPeriodEntity } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import { loadCompetitionParticipants, type TCompetitionParticipant } from "./metrics-query";
import { formatPeriodLabel } from "./periods";
import { renderSellerRankingHeaderPng } from "./ranking-header";
import { getSellerRankingLink } from "./seller-link";
import { computeLiveStandings, loadSettledStandings } from "./standings";
import { buildStandingsView, type TStandingRow } from "./visibility";
import {
	buildRankingHighlight,
	formatRankingPosition,
	SELLER_RANKING_PARAM_NAMES,
	SELLER_RANKING_TEMPLATE_LANGUAGE,
	SELLER_RANKING_TEMPLATE_NAME,
	type TSellerRankingMessageKind,
} from "./whatsapp-template";

/** 10–11 dígitos locais, ou 12–13 já com o 55. Abaixo disso não é um celular discável. */
function isDialablePhone(phone: string | null): phone is string {
	if (!phone) return false;
	const digits = phone.replace(/\D/g, "");
	return digits.length >= 10 && digits.length <= 13;
}

function firstName(name: string) {
	return name.trim().split(/\s+/)[0] || name.trim();
}

const POINTS_FORMATTER = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

export type TSendRankingMessagesSummary = {
	enviadas: number;
	falharam: number;
	puladas: number;
	/** Motivo quando nada foi tentado (envio desligado, assinatura inativa, remetente não configurado...). */
	motivo: string | null;
};

const EMPTY_SUMMARY = (motivo: string): TSendRankingMessagesSummary => ({ enviadas: 0, falharam: 0, puladas: 0, motivo });

type TSendContext = {
	competition: TSellerCompetitionEntity;
	period: TSellerCompetitionPeriodEntity;
	kind: TSellerRankingMessageKind;
	/** "RESULTADO" ou "PARCIAL:<dia local>": a chave de idempotência por vendedor. */
	reference: string;
	rows: TStandingRow[];
};

/**
 * Reivindica o envio antes de tentar: a linha única (período, vendedor, referência) é o que impede a
 * mesma mensagem de sair duas vezes quando a rotina e o "apurar agora" se cruzam. Nasce como falha
 * e só vira ENVIADA com o id da Meta — um processo que morre no meio deixa o registro honesto.
 */
async function claimNotification({ context, participant }: { context: TSendContext; participant: TCompetitionParticipant }) {
	const [claimed] = await db
		.insert(sellerCompetitionNotifications)
		.values({
			organizacaoId: context.competition.organizacaoId,
			periodoId: context.period.id,
			vendedorId: participant.vendedorId,
			referencia: context.reference,
			telefone: participant.telefone,
			status: "FALHOU",
			erro: "Envio interrompido antes da confirmação da Meta.",
		})
		.onConflictDoNothing()
		.returning({ id: sellerCompetitionNotifications.id });
	return claimed?.id ?? null;
}

async function recordSkipped({ context, participant, reason }: { context: TSendContext; participant: TCompetitionParticipant; reason: string }) {
	await db
		.insert(sellerCompetitionNotifications)
		.values({
			organizacaoId: context.competition.organizacaoId,
			periodoId: context.period.id,
			vendedorId: participant.vendedorId,
			referencia: context.reference,
			telefone: participant.telefone,
			status: "PULADA",
			erro: reason,
		})
		.onConflictDoNothing();
}

async function sendToParticipant({
	context,
	participant,
	organization,
	sender,
	origin,
}: {
	context: TSendContext;
	participant: TCompetitionParticipant & { telefone: string };
	organization: { nome: string; logoUrl: string | null; corPrimaria: string | null; corSecundaria: string | null; corSecundariaForeground: string | null };
	sender: TPlatformWhatsappSender;
	origin: string;
}) {
	const { competition, period, kind, rows } = context;
	// A imagem e o texto saem da visão do próprio vendedor: o anonimato vale aqui como vale na tela.
	const view = buildStandingsView({
		rows,
		viewer: { tipo: "VENDEDOR", vendedorId: participant.vendedorId },
		exibicaoIdentidade: competition.exibicaoIdentidade,
		exibicaoValores: competition.exibicaoValores,
	});
	const own = view.find((row) => row.ehVoce);
	if (!own) return;
	const periodLabel = formatPeriodLabel(period);

	const notificationId = await claimNotification({ context, participant });
	if (!notificationId) return "JA_ENVIADA" as const;

	try {
		const headerPng = await renderSellerRankingHeaderPng({
			organizationName: organization.nome,
			organizationLogoUrl: organization.logoUrl,
			organizationPrimaryColor: organization.corPrimaria,
			organizationSecondaryColor: organization.corSecundaria,
			organizationSecondaryForeground: organization.corSecundariaForeground,
			competitionTitle: competition.titulo,
			periodLabel,
			kind,
			rows: view,
		});
		const { mediaId } = await uploadMediaToWhatsapp({
			fromPhoneNumberId: sender.fromPhoneNumberId,
			fileBuffer: headerPng,
			mimeType: "image/png",
			filename: `ranking-${period.id}-${participant.vendedorId}.png`,
			whatsappToken: sender.whatsappToken,
			graphApiBaseUrl: sender.graphApiBaseUrl,
		});
		const link = await getSellerRankingLink({
			organizacaoId: competition.organizacaoId,
			competicaoId: competition.id,
			vendedorId: participant.vendedorId,
			origin,
		});

		const text = (name: string, value: string) => ({ type: "text" as const, parameter_name: name, text: sanitizeTemplateParameter(value) });
		const result = await sendTemplateWhatsappMessage({
			fromPhoneNumberId: sender.fromPhoneNumberId,
			whatsappToken: sender.whatsappToken,
			graphApiBaseUrl: sender.graphApiBaseUrl,
			templatePayload: {
				messaging_product: "whatsapp",
				to: formatPhoneForInternalGateway(participant.telefone),
				type: "template",
				template: {
					name: SELLER_RANKING_TEMPLATE_NAME,
					language: { code: SELLER_RANKING_TEMPLATE_LANGUAGE },
					components: [
						{ type: "header", parameters: [{ type: "image", image: { id: mediaId } }] },
						{
							type: "body",
							parameters: [
								text(SELLER_RANKING_PARAM_NAMES.vendedorNome, firstName(participant.nome)),
								text(SELLER_RANKING_PARAM_NAMES.tipoRanking, kind === "RESULTADO" ? "resultado final" : "parcial"),
								text(SELLER_RANKING_PARAM_NAMES.competicaoTitulo, competition.titulo),
								text(SELLER_RANKING_PARAM_NAMES.organizacaoNome, organization.nome),
								text(SELLER_RANKING_PARAM_NAMES.periodo, periodLabel),
								text(SELLER_RANKING_PARAM_NAMES.posicao, formatRankingPosition({ posicao: own.posicao, participantes: view.length })),
								text(SELLER_RANKING_PARAM_NAMES.pontos, `${POINTS_FORMATTER.format(own.pontuacao)} pts`),
								text(
									SELLER_RANKING_PARAM_NAMES.destaque,
									buildRankingHighlight({ kind, posicao: own.posicao, pontosParaProxima: own.pontosParaProxima, premiacaoDescricao: own.premiacaoDescricao }),
								),
							],
						},
						{ type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: link.codigo }] },
					],
				},
			},
		});
		await db
			.update(sellerCompetitionNotifications)
			.set({ status: "ENVIADA", erro: null, whatsappMessageId: result.whatsappMessageId, dataEnvio: new Date() })
			.where(eq(sellerCompetitionNotifications.id, notificationId));
		return "ENVIADA" as const;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		console.error("[ERROR] [SELLER_COMPETITIONS] Falha ao enviar o ranking.", { periodId: period.id, sellerId: participant.vendedorId, message });
		await db
			.update(sellerCompetitionNotifications)
			.set({ status: "FALHOU", erro: message.slice(0, 500), dataEnvio: new Date() })
			.where(eq(sellerCompetitionNotifications.id, notificationId));
		return "FALHOU" as const;
	}
}

/**
 * Manda o ranking de um período a cada vendedor participante, pelo WhatsApp da plataforma.
 *
 * Pula (e registra por quê) quem não tem celular discável e quem desligou o recebimento. Não manda
 * nada quando ninguém pontuou: um ranking de zeros só ensina o vendedor a ignorar a mensagem.
 */
async function sendRankingMessages({ competition, period, kind, reference, rows }: TSendContext): Promise<TSendRankingMessagesSummary> {
	if (!competition.envioRanking.ativo) return EMPTY_SUMMARY("Envio do ranking desligado na competição.");
	if (!competition.dataPublicacao) return EMPTY_SUMMARY("Competição não publicada.");
	// Cancelada só manda o resultado de uma rodada apurada até o cancelamento (o cancelamento apura a
	// rodada encerrada antes de cancelar); parcial ou rodada posterior, nunca.
	const settledBeforeCancel = kind === "RESULTADO" && !!period.dataApuracao && !!competition.dataCancelamento && period.dataApuracao <= competition.dataCancelamento;
	if (competition.dataCancelamento && !settledBeforeCancel) return EMPTY_SUMMARY("Competição cancelada.");

	const organization = await db.query.organizations.findFirst({
		where: eq(organizations.id, competition.organizacaoId),
		columns: { nome: true, logoUrl: true, corPrimaria: true, corSecundaria: true, corSecundariaForeground: true, ...SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS },
	});
	if (!organization) return EMPTY_SUMMARY("Organização não encontrada.");
	// A mensagem sai pelo número da plataforma, por conta dela: só para quem tem acesso.
	if (!resolveOrganizationSubscriptionAccess(organization).active) return EMPTY_SUMMARY("Organização sem assinatura ativa.");
	if (rows.every((row) => row.pontuacao <= 0)) return EMPTY_SUMMARY("Ninguém pontuou no período.");

	const sender = getPlatformWhatsappSender();
	if (!sender) return EMPTY_SUMMARY("O envio por WhatsApp da plataforma não está configurado.");

	const participants = await loadCompetitionParticipants({
		organizacaoId: competition.organizacaoId,
		competicaoId: competition.id,
		escopoParticipantes: competition.escopoParticipantes,
	});
	const rankedIds = new Set(rows.map((row) => row.vendedorId));
	const context: TSendContext = { competition, period, kind, reference, rows };
	const origin = getAppBaseUrl();
	const summary: TSendRankingMessagesSummary = { enviadas: 0, falharam: 0, puladas: 0, motivo: null };

	// Sequencial: cada envio renderiza uma imagem, e uma equipe raramente passa de algumas dezenas.
	for (const participant of participants) {
		// Quem entrou na equipe depois da apuração não está no resultado congelado.
		if (!rankedIds.has(participant.vendedorId)) continue;
		if (!participant.recebeRankingWhatsapp) {
			await recordSkipped({ context, participant, reason: "O vendedor desligou o recebimento do ranking." });
			summary.puladas += 1;
			continue;
		}
		if (!isDialablePhone(participant.telefone)) {
			await recordSkipped({ context, participant, reason: "Vendedor sem celular válido cadastrado." });
			summary.puladas += 1;
			continue;
		}
		const outcome = await sendToParticipant({ context, participant: { ...participant, telefone: participant.telefone }, organization, sender, origin });
		if (outcome === "ENVIADA") summary.enviadas += 1;
		if (outcome === "FALHOU") summary.falharam += 1;
	}
	return summary;
}

async function loadCompetitionAndPeriod({ organizacaoId, periodId }: { organizacaoId: string; periodId: string }) {
	const period = await db.query.sellerCompetitionPeriods.findFirst({
		where: (fields, { and: andFilter, eq: eqFilter }) => andFilter(eqFilter(fields.id, periodId), eqFilter(fields.organizacaoId, organizacaoId)),
	});
	if (!period) return null;
	const competition = await db.query.sellerCompetitions.findFirst({
		where: (fields, { and: andFilter, eq: eqFilter }) => andFilter(eqFilter(fields.id, period.competicaoId), eqFilter(fields.organizacaoId, organizacaoId)),
	});
	if (!competition) return null;
	return { competition, period };
}

/** O resultado congelado de um período apurado. Chamado logo depois da apuração (rotina ou "apurar agora"). */
export async function sendCompetitionResultMessages({ organizacaoId, periodId }: { organizacaoId: string; periodId: string }) {
	const loaded = await loadCompetitionAndPeriod({ organizacaoId, periodId });
	if (!loaded) return EMPTY_SUMMARY("Período não encontrado.");
	if (!loaded.period.dataApuracao) return EMPTY_SUMMARY("Período ainda não apurado.");
	const rows = await loadSettledStandings({ periodId });
	return sendRankingMessages({ ...loaded, kind: "RESULTADO", reference: "RESULTADO", rows });
}

/**
 * A parcial semanal de um período em andamento (competições mensais ou de período único). Uma por
 * dia local no máximo — a referência carrega o dia.
 */
export async function sendCompetitionPartialMessages({ organizacaoId, periodId, dayKey }: { organizacaoId: string; periodId: string; dayKey: string }) {
	const loaded = await loadCompetitionAndPeriod({ organizacaoId, periodId });
	if (!loaded) return EMPTY_SUMMARY("Período não encontrado.");
	if (loaded.period.dataApuracao) return EMPTY_SUMMARY("Período já apurado: vale o resultado.");
	const rows = await computeLiveStandings({ competition: loaded.competition, period: loaded.period });
	return sendRankingMessages({ ...loaded, kind: "PARCIAL", reference: `PARCIAL:${dayKey}`, rows });
}

/** Já houve parcial deste período neste dia? Evita recalcular o ranking à toa a cada hora. */
export async function hasPartialBeenSent({ periodId, dayKey }: { periodId: string; dayKey: string }) {
	const existing = await db.query.sellerCompetitionNotifications.findFirst({
		where: and(eq(sellerCompetitionNotifications.periodoId, periodId), eq(sellerCompetitionNotifications.referencia, `PARCIAL:${dayKey}`)),
		columns: { id: true },
	});
	return !!existing;
}
