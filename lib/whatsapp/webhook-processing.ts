import { ensureOrganizationAgent } from "@/lib/ai/agent/provisioning";
import { settleAll, settleAllInSequence } from "@/lib/async/settle-all";
import { handleWhatsappDeliveryConfirmed, handleWhatsappStatusFailure } from "@/lib/campaigns/dispatch/interruption";
import { captureSurveyReplySafely } from "@/lib/campaigns/surveys/capture";
import { resolveAgentInactivityHours, resolveAiResponseDelayMs } from "@/lib/chats/ai-trigger";
import { dispatchAiTurn } from "@/lib/chats/ai-turn-dispatch";
import { processChatMessageMedia } from "@/lib/chats/media-processing";
import { resolveQuotedMessageByWhatsappId } from "@/lib/chats/resolve-quoted-message";
import {
	applyProviderDeliveryStatus,
	mapProviderStatusToDeliveryStatus,
	persistIncomingClientMessage,
	persistOutboundNonHubMessage,
	resolveIncomingChat,
} from "@/lib/chats/incoming-message";
import { mergeMessageTemplatePhoneMetadataSql } from "@/lib/db-utils";
import { persistMessageTemplateSyncForPhone } from "@/lib/message-templates/connected-phones";
import { hasUnsentMessageTemplateChanges } from "@/lib/message-templates/lifecycle";
import { buildMessageTemplateReasonFromWebhook, type TMessageTemplateReason } from "@/lib/message-templates/reasons";
import { fetchWhatsappMedia, storeWhatsappMedia, type TFetchedWhatsappMedia } from "@/lib/files-storage/chat-media";
import { applyProviderStatusUpdate } from "@/lib/interactions/delivery-state";
import {
	buildWhatsappTemplateSyncPatch,
	META_TEMPLATE_READ_FIELDS,
	getMetaWhatsappTemplate,
	META_CATEGORY_TO_MESSAGE_TEMPLATE,
	type TMessageTemplateApprovalStatus,
	type TMessageTemplateCategory,
	type TMessageTemplateQuality,
} from "@/lib/message-templates";
import { handleWhatsappAccountHealthEvents, resolveOrganizationIdByWhatsappBusinessAccountId } from "@/lib/whatsapp/connection-health";
import { parseWhatsappAccountHealthWebhook, WHATSAPP_ACCOUNT_HEALTH_WEBHOOK_FIELDS } from "@/lib/whatsapp/connection-health-policy";
import { parseWhatsappDisplayNameWebhook } from "@/lib/whatsapp/display-name";
import { handleWhatsappDisplayNameEvents } from "@/lib/whatsapp/phone-profile-meta";
import { resolveWhatsappClient } from "@/lib/whatsapp/contact-identity";
import {
	isMessageEchoEvent,
	isMessageEvent,
	isStatusUpdate,
	isTemplateEvent,
	parseTemplateCategoryUpdate,
	parseTemplateQualityUpdate,
	parseTemplateStatusUpdate,
	parseWebhookIncomingMessages,
	parseWebhookMessageEchoes,
	parseWebhookStatusUpdates,
} from "@/lib/whatsapp/parsing";
import {
	parseSmbAppStateSyncWebhook,
	resolveOrganizationIdByWhatsappPhoneNumberId,
	type TSmbAppStateSyncEvent,
	upsertClientsFromSmbAppStateSync,
} from "@/lib/whatsapp/smb-contacts-sync";
import {
	importWhatsappMessageHistoryEvents,
	parseWhatsappMessageHistoryWebhook,
	type TWhatsappMessageHistoryEvent,
} from "@/lib/whatsapp/smb-message-history-sync";
import type { TChatMessageMetadata } from "@/schemas/chats";
import type { TMessageTemplateMetadata } from "@/schemas/message-templates";
import { db } from "@/services/drizzle";
import { chatMessages } from "@/services/drizzle/schema/chats";
import { messageTemplates } from "@/services/drizzle/schema/message-templates";
import { whatsappConnectionPhones } from "@/services/drizzle/schema/whatsapp-connections";
import { and, eq, sql } from "drizzle-orm";

/**
 * Processamento dos webhooks da Meta Cloud API (WhatsApp), extraído do route handler para
 * servir dois adapters no mesmo seam: o route (sob waitUntil, via
 * lib/external-events/archive.ts) e o script de replay do inbox.
 *
 * Contrato de erro: `processMetaWebhookBody` LANÇA em falha — quem registra o desfecho é o
 * adapter (runArchivedEventProcessing). Suprimir erros aqui faria o inbox e o replay
 * reportarem sucesso falso. Os try/catch internos que sobraram são tolerância deliberada a
 * falha parcial (mídia, sync de template), não supressão do desfecho do evento.
 */
export type TMetaWebhookBody = {
	object: string;
	entry: Array<{
		id: string;
		changes: Array<{
			value: {
				messaging_product: string;
				metadata: {
					display_phone_number: string;
					phone_number_id: string;
				};
				contacts?: Array<{
					profile: { name: string };
					wa_id: string;
				}>;
				history?: Array<unknown>;
				messages?: Array<unknown>;
				statuses?: Array<unknown>;
			};
			field: string;
		}>;
	}>;
};

/** Classificação rasa do body para a coluna `tipo` do inbox — consulta, não decisão. */
export function classifyMetaWebhookBody(body: TMetaWebhookBody): string {
	const kinds: string[] = [];
	for (const campo of new Set(parseWhatsappAccountHealthWebhook(body).map((event) => event.campo))) {
		kinds.push(WHATSAPP_ACCOUNT_HEALTH_WEBHOOK_FIELDS[campo]);
	}
	if (parseWhatsappDisplayNameWebhook(body).length > 0) kinds.push("PHONE-NAME");
	if (parseSmbAppStateSyncWebhook(body).length > 0) kinds.push("SMB-APP-STATE");
	if (parseWhatsappMessageHistoryWebhook(body).length > 0) kinds.push("HISTORY");
	if (isTemplateEvent(body)) kinds.push("TEMPLATE");
	if (isStatusUpdate(body)) kinds.push("STATUSES");
	if (isMessageEvent(body) || isMessageEchoEvent(body)) kinds.push("MESSAGES");
	if (kinds.length === 0) return "DESCONHECIDO";
	return kinds.length === 1 ? kinds[0] : "MISTO";
}

/**
 * Ownership best-effort para o backfill de `organizacaoId` no inbox: resolve quando o body
 * inteiro pertence a um único telefone; múltiplos/nenhum ⇒ null (fica para a retenção).
 */
export async function resolveMetaWebhookOrganizationId(body: TMetaWebhookBody): Promise<string | null> {
	const phoneNumberIds = new Set<string>();
	for (const entry of body.entry ?? []) {
		for (const change of entry.changes ?? []) {
			const phoneNumberId = change.value?.metadata?.phone_number_id;
			if (phoneNumberId) phoneNumberIds.add(phoneNumberId);
		}
	}
	if (phoneNumberIds.size === 1) return resolveOrganizationIdByWhatsappPhoneNumberId([...phoneNumberIds][0]);
	if (phoneNumberIds.size > 1) return null;
	// Eventos de conta/número (account_update, phone_number_quality_update, phone_number_name_update) não trazem
	// phone_number_id: o dono sai do WABA (entry.id).
	const accountIds = new Set([
		...parseWhatsappAccountHealthWebhook(body).map((event) => event.whatsappBusinessAccountId),
		...parseWhatsappDisplayNameWebhook(body).map((event) => event.whatsappBusinessAccountId),
	]);
	if (accountIds.size !== 1) return null;
	return resolveOrganizationIdByWhatsappBusinessAccountId([...accountIds][0]);
}

export async function processMetaWebhookBody(body: TMetaWebhookBody): Promise<void> {
	const accountHealthEvents = parseWhatsappAccountHealthWebhook(body);
	if (accountHealthEvents.length > 0) {
		await handleWhatsappAccountHealthEvents(accountHealthEvents);
	}
	const displayNameEvents = parseWhatsappDisplayNameWebhook(body);
	if (displayNameEvents.length > 0) {
		await handleWhatsappDisplayNameEvents(displayNameEvents);
	}
	const contactsSyncEvents = parseSmbAppStateSyncWebhook(body);
	if (contactsSyncEvents.length > 0) {
		await handleSmbAppStateSync(contactsSyncEvents);
		return;
	}
	const messageHistoryEvents = parseWhatsappMessageHistoryWebhook(body);
	if (messageHistoryEvents.length > 0) {
		await handleWhatsappMessageHistory(messageHistoryEvents);
		return;
	}
	// Sem early return entre as categorias: um body "MISTO" (a Meta agrupa statuses e
	// messages numa entrega só) precisa processar todas, não só a primeira reconhecida.
	if (isTemplateEvent(body)) {
		await handleTemplateEvent(body);
	}
	if (isStatusUpdate(body)) {
		await handleStatusUpdates(body);
	}
	if (isMessageEvent(body)) {
		await handleIncomingMessages(body);
	}
	// Message echoes (WhatsApp Coexistence)
	if (isMessageEchoEvent(body)) {
		await handleMessageEchoes(body);
	}
}

async function handleWhatsappMessageHistory(events: TWhatsappMessageHistoryEvent[]): Promise<void> {
	const result = await importWhatsappMessageHistoryEvents(events);
	console.log("[WHATSAPP_WEBHOOK] [MESSAGE_HISTORY] Eventos processados:", result);
}

async function handleSmbAppStateSync(events: TSmbAppStateSyncEvent[]): Promise<void> {
	for (const event of events) {
		const organizationId = await resolveOrganizationIdByWhatsappPhoneNumberId(event.whatsappPhoneNumberId);
		if (!organizationId) {
			console.warn("[WHATSAPP_WEBHOOK] [SMB_APP_STATE_SYNC] Organização não encontrada para o telefone:", event.whatsappPhoneNumberId);
			continue;
		}

		const result = await upsertClientsFromSmbAppStateSync({
			organizationId,
			contacts: event.contacts,
		});
		console.log("[WHATSAPP_WEBHOOK] [SMB_APP_STATE_SYNC] Contatos processados:", {
			whatsappPhoneNumberId: event.whatsappPhoneNumberId,
			organizationId,
			...result,
		});
	}
}

/**
 * Handle template status/quality/category updates
 * Keeps the universal message template metadata in sync with Meta webhook events.
 */
async function handleTemplateEvent(body: TMetaWebhookBody): Promise<void> {
	const statusUpdate = parseTemplateStatusUpdate(body);
	if (statusUpdate?.status) {
		console.log("[WHATSAPP_WEBHOOK] Template status update:", statusUpdate);
		await updateUniversalTemplatePhoneMetadata(statusUpdate.messageTemplateId, {
			status: statusUpdate.status,
			motivo: buildMessageTemplateReasonFromWebhook({
				status: statusUpdate.status,
				reason: statusUpdate.reason,
				otherInfoTitle: statusUpdate.otherInfoTitle,
				rejectionInfo: statusUpdate.rejectionInfo,
				at: new Date(),
			}),
		});
		await syncUniversalTemplateComponentsFromMeta(statusUpdate.messageTemplateId);
	}

	const qualityUpdate = parseTemplateQualityUpdate(body);
	if (qualityUpdate?.quality) {
		console.log("[WHATSAPP_WEBHOOK] Template quality update:", qualityUpdate);
		await updateUniversalTemplatePhoneMetadata(qualityUpdate.messageTemplateId, {
			qualidade: qualityUpdate.quality,
		});
	}

	const categoryUpdate = parseTemplateCategoryUpdate(body);
	if (categoryUpdate?.category) {
		console.log("[WHATSAPP_WEBHOOK] Template category update received:", categoryUpdate);
		await updateUniversalTemplateCategory(categoryUpdate.messageTemplateId, categoryUpdate.category);
		await syncUniversalTemplateComponentsFromMeta(categoryUpdate.messageTemplateId);
	}
}

function mapMetaWebhookCategory(category: string): TMessageTemplateCategory | null {
	const normalizedCategory = category.toUpperCase() as keyof typeof META_CATEGORY_TO_MESSAGE_TEMPLATE;
	return META_CATEGORY_TO_MESSAGE_TEMPLATE[normalizedCategory] ?? null;
}

async function findUniversalTemplatesByMetaTemplateId(messageTemplateId: string) {
	return db.query.messageTemplates.findMany({
		where: sql`EXISTS (
			SELECT 1
			FROM jsonb_each(${messageTemplates.metadados}->'porNumeroTelefone') AS entry(key, value)
			WHERE value->>'idExterno' = ${messageTemplateId}
		)`,
	});
}

async function updateUniversalTemplatePhoneMetadata(
	messageTemplateId: string,
	// `motivo` presente (mesmo null) = mudança de status: grava ou limpa o motivo. Ausente = só qualidade.
	update: { status?: TMessageTemplateApprovalStatus; qualidade?: TMessageTemplateQuality; motivo?: TMessageTemplateReason | null },
): Promise<void> {
	const templates = await findUniversalTemplatesByMetaTemplateId(messageTemplateId);
	for (const template of templates) {
		// Apenas as entradas do template notificado pela Meta são regravadas; as demais chaves ficam com o
		// valor que estiver no banco no momento do UPDATE, e o modo `existing-only` impede que um telefone
		// desconectado em paralelo retorne através do snapshot lido acima.
		const changedPhoneMetadata = Object.fromEntries(
			Object.entries(template.metadados.porNumeroTelefone)
				.filter(([, metadata]) => metadata.idExterno === messageTemplateId)
				.map(([phoneId, metadata]) => [
					phoneId,
					{
						...metadata,
						...(update.status ? { status: update.status } : {}),
						...(update.qualidade ? { qualidade: update.qualidade } : {}),
						...(update.motivo !== undefined ? { motivo: update.motivo } : {}),
					},
				]),
		) satisfies TMessageTemplateMetadata["porNumeroTelefone"];
		if (Object.keys(changedPhoneMetadata).length === 0) continue;

		await db
			.update(messageTemplates)
			.set({
				metadados: mergeMessageTemplatePhoneMetadataSql({ entries: changedPhoneMetadata, mode: "existing-only" }),
				dataAtualizacao: new Date(),
			})
			.where(eq(messageTemplates.id, template.id));
		if (update.status) await reconcileOnboardingCampaigns({ executor: db, organizationId: template.organizacaoId });
	}
}

async function updateUniversalTemplateCategory(messageTemplateId: string, category: string): Promise<void> {
	const mappedCategory = mapMetaWebhookCategory(category);
	if (!mappedCategory) return;

	const templates = await findUniversalTemplatesByMetaTemplateId(messageTemplateId);
	for (const template of templates) {
		// A loja mudou o template e ainda não enviou: a categoria dela fica; o envio seguinte resolve.
		const hasUnsentChanges = Object.values(template.metadados.porNumeroTelefone).some(
			(entry) => entry.idExterno === messageTemplateId && hasUnsentMessageTemplateChanges({ template, entry }),
		);
		if (hasUnsentChanges) continue;
		await db
			.update(messageTemplates)
			.set({
				categoria: mappedCategory,
				dataAtualizacao: new Date(),
			})
			.where(eq(messageTemplates.id, template.id));
	}
}

async function syncUniversalTemplateComponentsFromMeta(messageTemplateId: string): Promise<void> {
	const templates = await findUniversalTemplatesByMetaTemplateId(messageTemplateId);
	for (const template of templates) {
		const matchingPhoneIds = Object.entries(template.metadados.porNumeroTelefone)
			.filter(([, metadata]) => metadata.idExterno === messageTemplateId)
			.map(([phoneId]) => phoneId);

		for (const phoneId of matchingPhoneIds) {
			try {
				const phone = await db.query.whatsappConnectionPhones.findFirst({
					where: eq(whatsappConnectionPhones.id, phoneId),
					with: { conexao: { columns: { token: true } } },
				});
				if (!phone?.conexao?.token) continue;

				const metaTemplate = await getMetaWhatsappTemplate({
					accessToken: phone.conexao.token,
					templateId: messageTemplateId,
					fields: META_TEMPLATE_READ_FIELDS,
				});
				const patch = buildWhatsappTemplateSyncPatch({
					template,
					connectionId: phoneId,
					metaTemplate,
				});
				// Mescla sobre o valor atual da linha, só com o telefone conectado, e sem apagar alterações locais
				// ainda não enviadas à Meta.
				await persistMessageTemplateSyncForPhone({ template, organizationId: template.organizacaoId, phoneId, patch });
			} catch (error) {
				console.error("[WHATSAPP_WEBHOOK] Failed to sync universal template components:", {
					messageTemplateId,
					phoneId,
					error,
				});
			}
		}
	}
}

/**
 * Handle message status updates (sent, delivered, read, failed)
 */
async function handleStatusUpdates(body: TMetaWebhookBody): Promise<void> {
	for (const statusUpdate of parseWebhookStatusUpdates(body)) {
		await handleStatusUpdate(statusUpdate);
	}
}

async function handleStatusUpdate(statusUpdate: ReturnType<typeof parseWebhookStatusUpdates>[number]): Promise<void> {
	const statusEntrega = mapProviderStatusToDeliveryStatus(statusUpdate.status);

	// As gravações são independentes (telefone/onboarding, mensagem do chat, interação de campanha,
	// teste de conexão) e cada uma é idempotente por conta própria — guarda de timestamp, de rank e
	// FOR UPDATE com rank. Rodam uma de cada vez: em paralelo, cada status abria até quatro
	// conexões, e numa rajada de campanha as instâncias do webhook somavam o limite do Supavisor
	// (incidente de 11/12/2026). Todas rodam antes de seguir: a avaliação de interrupção abaixo
	// continua vendo todas aplicadas.
	const [, , interactionUpdate] = await settleAllInSequence([
		() => observeWhatsappPayment(statusUpdate),
		// Sem regressão: a Meta entrega eventos fora de ordem, e um "sent" atrasado não
		// pode rebaixar uma mensagem já marcada como lida.
		() =>
			statusEntrega ? applyProviderDeliveryStatus({ statusEntrega, whatsappMessageId: statusUpdate.whatsappMessageId }) : Promise.resolve(),
		// Interações de campanha: mesmo ponto de aplicação do gateway interno (quota inclusa).
		() =>
			applyProviderStatusUpdate({
				whatsappMessageId: statusUpdate.whatsappMessageId,
				status: statusUpdate.status,
				errorMessage: statusUpdate.errorMessage,
				metadataPatch: {
					...(statusUpdate.errors && statusUpdate.errors.length > 0 ? { whatsappErrors: statusUpdate.errors } : {}),
					...(statusUpdate.pricing ? { cobrancaWhatsapp: { ...statusUpdate.pricing, atualizadoEm: new Date(statusUpdate.timestamp).toISOString() } } : {}),
				},
			}),
		// Mensagem de teste da conexão (verifica o pagamento na Meta antes da primeira campanha).
		() => observeWhatsappConnectionTest(statusUpdate),
	]);

	// Interrupção de disparos: erro que se repetiria para todos bloqueia o número/interrompe o
	// disparo; entrega confirmada depois de um bloqueio de número o desfaz.
	try {
		if (statusUpdate.status === "failed") {
			await handleWhatsappStatusFailure({
				whatsappPhoneNumberId: statusUpdate.whatsappPhoneNumberId,
				errors: statusUpdate.errors,
				interactionId: interactionUpdate?.interactionId,
			});
		} else if (statusUpdate.status === "delivered" || statusUpdate.status === "read") {
			await handleWhatsappDeliveryConfirmed({
				whatsappPhoneNumberId: statusUpdate.whatsappPhoneNumberId,
				whatsappMessageId: statusUpdate.whatsappMessageId,
				interactionId: interactionUpdate?.interactionId,
				billable: statusUpdate.pricing?.cobravel ?? null,
			});
		}
	} catch (error) {
		console.error("[WHATSAPP_WEBHOOK] Falha ao avaliar interrupção de disparos:", { whatsappMessageId: statusUpdate.whatsappMessageId, error });
	}
	console.log("[WHATSAPP_WEBHOOK] Status updated for message:", statusUpdate.whatsappMessageId);
}

/**
 * Handle incoming messages from clients
 */
async function handleIncomingMessages(body: TMetaWebhookBody): Promise<void> {
	const incomingMessages = parseWebhookIncomingMessages(body);
	if (incomingMessages.length === 0) {
		console.error("[WHATSAPP_WEBHOOK] Failed to parse incoming messages");
		return;
	}
	for (const incomingMessage of incomingMessages) {
		await handleIncomingMessage(incomingMessage);
	}
}

async function handleIncomingMessage(incomingMessage: ReturnType<typeof parseWebhookIncomingMessages>[number]): Promise<void> {
	console.log("[WHATSAPP_WEBHOOK] Incoming message:", incomingMessage);

	// Find WhatsApp connection by phone number ID (including organization config)
	const connectionPhone = await db.query.whatsappConnectionPhones.findFirst({
		where: (fields, { eq }) => eq(fields.whatsappTelefoneId, incomingMessage.whatsappPhoneNumberId),
		with: {
			conexao: {
				with: {
					organizacao: {
						columns: { configuracao: true },
					},
				},
			},
		},
	});

	if (!connectionPhone?.conexao) {
		console.warn("[WHATSAPP_WEBHOOK] No WhatsApp connection found for:", incomingMessage.whatsappPhoneNumberId);
		return;
	}

	const organizacaoId = connectionPhone.conexao.organizacaoId;
	const whatsappToken = connectionPhone.conexao.token!; // Meta Cloud API connections always have token
	const whatsappConexaoId = connectionPhone.conexaoId;
	const whatsappConexaoTelefoneId = connectionPhone.id;
	const allowsAIService = connectionPhone.permitirAtendimentoIa;

	// A reação não é uma mensagem de conversa: anexa o emoji à mensagem-alvo e encerra.
	if (incomingMessage.kind === "reaction" && incomingMessage.reaction) {
		await attachWhatsappReaction({
			organizacaoId,
			reaction: incomingMessage.reaction,
			senderPhoneNumber: incomingMessage.fromPhoneNumber,
			date: new Date(incomingMessage.timestamp),
		});
		return;
	}

	// Edição do cliente: reescreve a mensagem original. Sem a original na base, segue como
	// mensagem nova com o texto editado — melhor que perder o que o cliente escreveu.
	if (incomingMessage.kind === "edit" && incomingMessage.edit) {
		const applied = await applyWhatsappEdit({ organizacaoId, edit: incomingMessage.edit, date: new Date(incomingMessage.timestamp) });
		if (applied) return;
	}

	// Mensagem de sistema (ex.: troca de número): registrada sem criar mensagem vazia no chat.
	if (incomingMessage.kind === "system" && incomingMessage.system) {
		console.log("[WHATSAPP_WEBHOOK] [SYSTEM] Mensagem de sistema recebida:", {
			organizacaoId,
			type: incomingMessage.system.type,
			body: incomingMessage.system.body,
			newWaId: incomingMessage.system.newWaId,
		});
		return;
	}

	// ESTÁGIO 1 — IDENTIDADE, sem gate: a base de contatos e o BSUID crescem com o tráfego
	// de WhatsApp mesmo para organizações sem hub de atendimentos.
	const resolvedClient = await resolveWhatsappClient({
		organizationId: organizacaoId,
		phoneNumber: incomingMessage.fromPhoneNumber,
		whatsappUserId: incomingMessage.whatsappUserId,
		profileName: incomingMessage.profileName,
	});
	if (!resolvedClient) {
		console.warn("[WHATSAPP_WEBHOOK] Mensagem sem identidade resolvível (sem telefone e sem BSUID):", incomingMessage.whatsappMessageId);
		return;
	}
	if (resolvedClient.isNew) console.log("[WHATSAPP_WEBHOOK] New client created:", resolvedClient.clientId);
	const clientId = resolvedClient.clientId;

	// Ainda no estágio 1: um toque em botão de pesquisa grava a resposta no campo do cliente antes
	// do gate do hub — o valor da pesquisa não depende da organização ter o hub de atendimentos.
	const surveyReply = incomingMessage.button
		? await captureSurveyReplySafely(
				{
					organizacaoId,
					clienteId: clientId,
					whatsappMessageId: incomingMessage.whatsappMessageId,
					buttonText: incomingMessage.button.text,
					buttonPayload: incomingMessage.button.payload,
					quotedWhatsappMessageId: incomingMessage.context?.quotedWhatsappMessageId ?? null,
					date: new Date(incomingMessage.timestamp),
				},
				"[WHATSAPP_WEBHOOK]",
			)
		: ({ captured: false } as const);

	// ESTÁGIO 2 — CONVERSA: daqui em diante é acompanhamento de mensagens, o que o hub gate
	// de fato governa.
	const hasHubAccess = connectionPhone.conexao.organizacao?.configuracao?.recursos?.hubAtendimentos?.acesso ?? false;
	if (!hasHubAccess) {
		console.log("[WHATSAPP_WEBHOOK] hubAtendimentos disabled, skipping message insertion for:", incomingMessage.whatsappPhoneNumberId);
		return;
	}

	const quotedWhatsappMessageId = incomingMessage.context?.quotedWhatsappMessageId;
	// O download na Graph API não depende do chat: começa já e corre junto com a resolução do
	// chat. Só o upload espera o chatId, que compõe o caminho no storage.
	const pendingMediaFetch = startWhatsappMediaFetch({
		mediaId: incomingMessage.mediaId,
		mimeType: incomingMessage.mimeType,
		whatsappToken,
		log: "[WHATSAPP_WEBHOOK]",
	});
	const [{ chatId, mediaData, mediaBuffer }, quotedMessage] = await settleAll([
		(async () => {
			// Upsert pela chave natural: webhooks concorrentes criavam chats duplicados antes da 0052.
			const { chatId, isNew } = await resolveIncomingChat({
				organizacaoId,
				clienteId: clientId,
				whatsappTelefoneId: incomingMessage.whatsappPhoneNumberId,
				whatsappConexaoId,
				whatsappConexaoTelefoneId,
			});
			if (isNew) console.log("[WHATSAPP_WEBHOOK] New chat created:", chatId);

			const stored = await storeFetchedWhatsappMedia({
				pendingMediaFetch,
				mediaId: incomingMessage.mediaId,
				filename: incomingMessage.filename,
				organizacaoId,
				chatId,
				log: "[WHATSAPP_WEBHOOK]",
			});
			if (stored.mediaData) console.log("[WHATSAPP_WEBHOOK] Media stored:", stored.mediaData.storageId);
			return { chatId, ...stored };
		})(),
		// Resposta a uma mensagem: o snapshot da citada é resolvido agora, para o painel continuar
		// legível quando a original sair do histórico carregado. Leitura que só depende da
		// organização e do wamid citado, então corre junto com o chat e a mídia.
		quotedWhatsappMessageId ? resolveQuotedMessageByWhatsappId({ organizacaoId, whatsappMessageId: quotedWhatsappMessageId }) : Promise.resolve(null),
	]);

	const midiaTipo = incomingMessage.messageType;

	const metadados: TChatMessageMetadata = {
		...(incomingMessage.referral ? { whatsappReferral: incomingMessage.referral } : {}),
		...(midiaTipo === "FIGURINHA" ? { whatsappMidia: { animated: incomingMessage.stickerAnimated ?? false } } : {}),
		...(incomingMessage.button ? { whatsappButton: incomingMessage.button } : {}),
		...(surveyReply.captured
			? {
					pesquisaResposta: {
						campanhaId: surveyReply.campanhaId,
						campoId: surveyReply.campoId,
						opcaoValor: surveyReply.opcaoValor,
						opcaoTitulo: surveyReply.opcaoTitulo,
					},
				}
			: {}),
		...(incomingMessage.unsupported ? { whatsappUnsupported: incomingMessage.unsupported } : {}),
		...(incomingMessage.location ? { whatsappLocation: incomingMessage.location } : {}),
		...(incomingMessage.contacts && incomingMessage.contacts.length > 0 ? { whatsappContacts: incomingMessage.contacts } : {}),
		...(incomingMessage.context ? { whatsappContext: incomingMessage.context } : {}),
		...(quotedMessage ? { quotedMessage } : {}),
	};

	// Tipo não suportado não tem texto próprio: entra como nota honesta, em vez de um
	// placeholder que finge ser um tipo desconhecido.
	const fallbackTextContent = incomingMessage.kind === "unsupported" ? "Mensagem não suportada pelo WhatsApp." : null;

	// Persiste, atualiza a denormalização do chat, renova a janela de 24h e reabre a
	// pendência do atendimento — tudo em lib/chats/incoming-message.ts, compartilhado
	// com o webhook do Gateway Interno.
	//
	// Capability de plano. Antes só `hubAtendimentos.acesso` era checado, e o atendimento por
	// IA rodava para qualquer organização com um número habilitado.
	const hasAiServiceAccess = connectionPhone.conexao.organizacao?.configuracao?.recursos?.iaAtendimento?.acesso ?? false;
	// A fronteira entre atendimentos por inatividade é regra do agente: só vale onde ele atende. Uma
	// resposta de pesquisa não é o cliente voltando a conversar.
	const inatividadeHoras =
		allowsAIService && hasAiServiceAccess && !surveyReply.captured ? await resolveAgentInactivityHours({ organizationId: organizacaoId }) : null;
	const insertedMessage = await persistIncomingClientMessage({
		organizacaoId,
		chatId,
		clienteId: clientId,
		tipoConexao: "META_CLOUD_API",
		whatsappMessageId: incomingMessage.whatsappMessageId,
		conteudoTexto: incomingMessage.textContent || incomingMessage.caption || fallbackTextContent,
		conteudoMidiaTipo: midiaTipo,
		midia: mediaData ? { ...mediaData, whatsappMediaId: incomingMessage.mediaId } : null,
		metadados: Object.keys(metadados).length > 0 ? metadados : null,
		now: new Date(incomingMessage.timestamp),
		inatividadeHoras,
	});

	// Reentrega da Meta: a mensagem já existe e todo o downstream (contador, pendência,
	// transcrição, gatilho de IA) já rodou na primeira entrega.
	if (!insertedMessage) {
		console.log("[WHATSAPP_WEBHOOK] Mensagem duplicada ignorada:", incomingMessage.whatsappMessageId);
		return;
	}

	console.log("[WHATSAPP_WEBHOOK] Message created from:", incomingMessage.fromPhoneNumber);

	// A transcrição/OCR de mídia é independente do atendimento: roda mesmo que a IA não
	// vá responder, porque o texto processado alimenta a busca e o contexto do humano.
	if (mediaData && midiaTipo !== "TEXTO") {
		await processChatMessageMedia({
			messageId: insertedMessage.messageId,
			organizacaoId,
			storageId: mediaData.storageId,
			mimeType: mediaData.mimeType,
			mediaType: midiaTipo,
			// O arquivo acabou de subir: entrega o buffer em vez de baixá-lo de novo do storage.
			fileBuffer: mediaBuffer,
			log: "[WHATSAPP_WEBHOOK]",
		});
	}

	if (!allowsAIService) return;

	// O cliente respondeu a uma pergunta, não abriu uma conversa: a resposta de pesquisa não
	// inicia um turno do agente (docs/dev-planning/survey-campaigns-plan.md §1).
	if (surveyReply.captured) return;

	if (!hasAiServiceAccess) {
		console.log("[WHATSAPP_WEBHOOK] Recurso de atendimento com IA indisponível para a organização:", organizacaoId);
		return;
	}

	// Provisionamento lazy: a primeira mensagem cria o agente da organização.
	const agent = await ensureOrganizationAgent(db, organizacaoId);
	if (agent.status !== "ATIVO") {
		console.log("[WHATSAPP_WEBHOOK] Agente de IA pausado para a organização:", organizacaoId);
		return;
	}

	// Debounce, claim, confirmação e run vivem no runner — o webhook só despacha.
	await dispatchAiTurn(
		{
			organizationId: organizacaoId,
			chatId,
			triggerMessageId: insertedMessage.messageId,
			triggerMessageSentAt: insertedMessage.dataEnvio.toISOString(),
		},
		{ delayMs: resolveAiResponseDelayMs(agent.capacidades, { conteudoTexto: incomingMessage.textContent ?? null }) },
	);
}

/**
 * Anexa uma reação (ou o "unreact") na mensagem-alvo, no histórico
 * `metadados.whatsappReactions` — a última ação por emoji vence na renderização.
 */
async function attachWhatsappReaction(input: {
	organizacaoId: string;
	reaction: { targetWhatsappMessageId: string; emoji: string | null };
	senderPhoneNumber: string | null;
	date: Date;
}): Promise<void> {
	const targetMessage = await db.query.chatMessages.findFirst({
		where: and(eq(chatMessages.organizacaoId, input.organizacaoId), eq(chatMessages.whatsappMessageId, input.reaction.targetWhatsappMessageId)),
		columns: { id: true, metadados: true },
	});
	if (!targetMessage) {
		console.warn("[WHATSAPP_WEBHOOK] [REACTION] Mensagem-alvo da reação não encontrada:", input.reaction.targetWhatsappMessageId);
		return;
	}

	const metadados = targetMessage.metadados ?? {};
	const reactions = [...(metadados.whatsappReactions ?? [])];
	reactions.push({
		action: input.reaction.emoji ? "react" : "unreact",
		emoji: input.reaction.emoji,
		senderPhoneNumber: input.senderPhoneNumber,
		date: input.date.toISOString(),
	});

	await db
		.update(chatMessages)
		.set({ metadados: { ...metadados, whatsappReactions: reactions } })
		.where(eq(chatMessages.id, targetMessage.id));
}

/**
 * Aplica a edição de uma mensagem feita no WhatsApp: o texto novo substitui `conteudoTexto` e o
 * anterior vai para `metadados.whatsappEdits`. Antes, cada edição virava uma mensagem-placeholder
 * "[Mensagem do tipo "edit" recebida]", que poluía o histórico do hub e o contexto da IA.
 *
 * Devolve `false` quando a mensagem original não está na base (enviada antes da conexão, ou
 * fora do hub), para o chamador persistir o texto como mensagem nova.
 */
async function applyWhatsappEdit(input: {
	organizacaoId: string;
	edit: { originalWhatsappMessageId: string; textContent: string };
	date: Date;
}): Promise<boolean> {
	const targetMessage = await db.query.chatMessages.findFirst({
		where: and(eq(chatMessages.organizacaoId, input.organizacaoId), eq(chatMessages.whatsappMessageId, input.edit.originalWhatsappMessageId)),
		columns: { id: true, conteudoTexto: true, metadados: true },
	});
	if (!targetMessage) {
		console.warn("[WHATSAPP_WEBHOOK] [EDIT] Mensagem original da edição não encontrada:", input.edit.originalWhatsappMessageId);
		return false;
	}

	const metadados = targetMessage.metadados ?? {};
	const edits = [...(metadados.whatsappEdits ?? []), { previousText: targetMessage.conteudoTexto, date: input.date.toISOString() }];

	await db
		.update(chatMessages)
		.set({ conteudoTexto: input.edit.textContent, metadados: { ...metadados, whatsappEdits: edits } })
		.where(eq(chatMessages.id, targetMessage.id));
	return true;
}

/**
 * Handle message echoes from WhatsApp Business phone app (Coexistence)
 */
async function handleMessageEchoes(body: TMetaWebhookBody): Promise<void> {
	const messageEchoes = parseWebhookMessageEchoes(body);
	if (messageEchoes.length === 0) {
		console.error("[WHATSAPP_WEBHOOK] Failed to parse message echoes");
		return;
	}
	for (const messageEcho of messageEchoes) {
		await handleMessageEcho(messageEcho);
	}
}

async function handleMessageEcho(messageEcho: ReturnType<typeof parseWebhookMessageEchoes>[number]): Promise<void> {
	// Find WhatsApp connection (including organization config)
	const connectionPhone = await db.query.whatsappConnectionPhones.findFirst({
		where: (fields, { eq }) => eq(fields.whatsappTelefoneId, messageEcho.whatsappPhoneNumberId),
		with: {
			conexao: {
				with: {
					organizacao: {
						columns: { configuracao: true },
					},
				},
			},
		},
	});

	if (!connectionPhone?.conexao) {
		console.warn("[WHATSAPP_WEBHOOK] [ECHO] No WhatsApp connection found");
		return;
	}

	const organizacaoId = connectionPhone.conexao.organizacaoId;
	const whatsappToken = connectionPhone.conexao.token!; // Meta Cloud API connections always have token
	const whatsappConexaoId = connectionPhone.conexaoId;
	const whatsappConexaoTelefoneId = connectionPhone.id;

	// Reação feita pelo celular da loja: vai para a mensagem-alvo, como a do cliente. Antes caía
	// na persistência e virava uma mensagem vazia no chat.
	if (messageEcho.kind === "reaction" && messageEcho.reaction) {
		await attachWhatsappReaction({
			organizacaoId,
			reaction: messageEcho.reaction,
			senderPhoneNumber: messageEcho.fromPhoneNumber,
			date: new Date(messageEcho.timestamp),
		});
		return;
	}

	// Edição feita no celular da loja: reescreve a mensagem ecoada antes. Não é resposta nova,
	// então também não mexe no atendimento.
	if (messageEcho.kind === "edit" && messageEcho.edit) {
		const applied = await applyWhatsappEdit({ organizacaoId, edit: messageEcho.edit, date: new Date(messageEcho.timestamp) });
		if (applied) return;
	}

	// ESTÁGIO 1 — IDENTIDADE, sem gate: o destinatário de um echo também é contato da base.
	const resolvedClient = await resolveWhatsappClient({
		organizationId: organizacaoId,
		phoneNumber: messageEcho.toPhoneNumber,
		whatsappUserId: messageEcho.toUserId,
	});
	if (!resolvedClient) {
		console.warn("[WHATSAPP_WEBHOOK] [ECHO] Echo sem identidade resolvível (sem telefone e sem BSUID):", messageEcho.whatsappMessageId);
		return;
	}
	const clientId = resolvedClient.clientId;

	// ESTÁGIO 2 — CONVERSA (gate do hub).
	const hasHubAccess = connectionPhone.conexao.organizacao?.configuracao?.recursos?.hubAtendimentos?.acesso ?? false;
	if (!hasHubAccess) {
		console.log("[WHATSAPP_WEBHOOK] [ECHO] hubAtendimentos disabled, skipping message echo insertion");
		return;
	}

	const quotedWhatsappMessageId = messageEcho.context?.quotedWhatsappMessageId;
	// Mesmo desenho da mensagem recebida: o download na Graph API corre junto com o chat.
	const pendingMediaFetch = startWhatsappMediaFetch({
		mediaId: messageEcho.mediaId,
		mimeType: messageEcho.mimeType,
		whatsappToken,
		log: "[WHATSAPP_WEBHOOK] [ECHO]",
	});
	const [{ chatId, mediaData }, quotedMessage] = await settleAll([
		(async () => {
			const { chatId } = await resolveIncomingChat({
				organizacaoId,
				clienteId: clientId,
				whatsappTelefoneId: messageEcho.whatsappPhoneNumberId,
				whatsappConexaoId,
				whatsappConexaoTelefoneId,
			});

			const { mediaData } = await storeFetchedWhatsappMedia({
				pendingMediaFetch,
				mediaId: messageEcho.mediaId,
				filename: messageEcho.filename,
				organizacaoId,
				chatId,
				log: "[WHATSAPP_WEBHOOK] [ECHO]",
			});
			return { chatId, mediaData };
		})(),
		// Leitura independente do chat e da mídia: corre junto com eles.
		quotedWhatsappMessageId ? resolveQuotedMessageByWhatsappId({ organizacaoId, whatsappMessageId: quotedWhatsappMessageId }) : Promise.resolve(null),
	]);

	const midiaTipo = messageEcho.messageType;
	const echoMetadados: TChatMessageMetadata = {};
	if (midiaTipo === "FIGURINHA") echoMetadados.whatsappMidia = { animated: messageEcho.stickerAnimated ?? false };
	if (messageEcho.location) echoMetadados.whatsappLocation = messageEcho.location;
	if (messageEcho.contacts && messageEcho.contacts.length > 0) echoMetadados.whatsappContacts = messageEcho.contacts;
	if (messageEcho.context) {
		echoMetadados.whatsappContext = messageEcho.context;
		if (quotedMessage) echoMetadados.quotedMessage = quotedMessage;
	}

	// O echo marca o atendimento como EXTERNO ("atendido pelo telefone") — mas apenas se
	// nenhum humano do hub já for o dono, o que markChatAttendedExternally garante.
	const insertedEcho = await persistOutboundNonHubMessage({
		organizacaoId,
		chatId,
		clienteId: clientId,
		origem: "WHATSAPP_ECHO",
		whatsappMessageId: messageEcho.whatsappMessageId,
		conteudoTexto: messageEcho.textContent || messageEcho.caption || null,
		conteudoMidiaTipo: midiaTipo,
		midia: mediaData ? { ...mediaData, whatsappMediaId: messageEcho.mediaId } : null,
		metadados: Object.keys(echoMetadados).length > 0 ? echoMetadados : null,
		now: new Date(messageEcho.timestamp),
	});
	if (!insertedEcho) {
		console.log("[WHATSAPP_WEBHOOK] [ECHO] Echo duplicado ignorado:", messageEcho.whatsappMessageId);
		return;
	}

	console.log("[WHATSAPP_WEBHOOK] [ECHO] Message echo created to:", messageEcho.toPhoneNumber);
}

import { observeWhatsappPayment } from "@/lib/onboarding/whatsapp-payment";
import { observeWhatsappConnectionTest } from "@/lib/whatsapp/connection-test";
import { reconcileOnboardingCampaigns } from "@/lib/onboarding/reconcile";

type TStoredWhatsappMedia = { storageId: string; publicUrl: string; mimeType: string; fileSize: number };

/**
 * Dispara o download da mídia na Graph API sem esperar por ele. A falha vira `null` já aqui, para
 * a promessa nunca ficar rejeitada sem dono enquanto o chat é resolvido — sem mídia, a mensagem
 * entra só com o texto, como antes.
 */
function startWhatsappMediaFetch({
	mediaId,
	mimeType,
	whatsappToken,
	log,
}: {
	mediaId?: string | null;
	mimeType?: string | null;
	whatsappToken: string;
	log: string;
}): Promise<TFetchedWhatsappMedia | null> | null {
	if (!mediaId || !mimeType) return null;
	return fetchWhatsappMedia({ mediaId, mimeType, whatsappToken }).catch((error) => {
		console.error(`${log} Error downloading media:`, error);
		return null;
	});
}

async function storeFetchedWhatsappMedia({
	pendingMediaFetch,
	mediaId,
	filename,
	organizacaoId,
	chatId,
	log,
}: {
	pendingMediaFetch: Promise<TFetchedWhatsappMedia | null> | null;
	mediaId?: string | null;
	filename?: string | null;
	organizacaoId: string;
	chatId: string;
	log: string;
}): Promise<{ mediaData: TStoredWhatsappMedia | null; mediaBuffer: Buffer | null }> {
	const media = pendingMediaFetch ? await pendingMediaFetch : null;
	if (!media || !mediaId) return { mediaData: null, mediaBuffer: null };
	try {
		const stored = await storeWhatsappMedia({ media, mediaId, filename: filename ?? undefined, organizacaoId, chatId });
		return {
			mediaData: { storageId: stored.storageId, publicUrl: stored.publicUrl, mimeType: stored.mimeType, fileSize: stored.fileSize },
			mediaBuffer: media.fileBuffer,
		};
	} catch (error) {
		console.error(`${log} Error storing media:`, error);
		return { mediaData: null, mediaBuffer: null };
	}
}
