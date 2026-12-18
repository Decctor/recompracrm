import {
	CreateCampaignInputSchema,
	UpdateCampaignInputSchema,
	createCampaign,
	updateCampaign,
	validateCampaignConfiguration,
} from "@/app/api/campaigns/route";
import { evaluateAgentOperationAutonomy, normalizeAgentAutonomyPolicy } from "@/lib/access/agent-autonomy";
import { recordAccessEvent } from "@/lib/access/events";
import { describeAgentCampaign, describeAgentMessage } from "@/lib/action-approvals/agent-review";
import { hashAgentOperationInput } from "@/lib/ai/operations/hash";
import { assertWhatsappPhoneCanSendCampaigns } from "@/lib/campaigns/dispatch/interruption";
import { appRoutes } from "@/lib/navigation/routes";
import { getOrganizationWhatsappPhones } from "@/lib/whatsapp/organization-phones";
import { db, type DBTransaction } from "@/services/drizzle";
import { campaigns, messageTemplates } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import z from "zod";
import {
	consumeAgentMutationApproval,
	createAgentMutationApproval,
	recordAutomaticAgentExecution,
	requireAgentMutationApproval,
} from "../mutation-approvals";
import { resolveOrganizationScope, resolveResponsibleUser, resolveResponsibleUserMembership } from "../organization-scope";
import { AgentMutationControlInputSchema, defineAgentTool } from "../types";

const OrganizationInputSchema = z.object({
	organizacaoId: z.string({ invalid_type_error: "Tipo inválido para o id da organização." }).optional().nullable(),
});

type TCampaignWithSegmentations = typeof campaigns.$inferSelect & { segmentacoes: { id: string }[] };

/**
 * Hash do que o gestor (ou a política) autorizou ativar. As segmentações vêm de uma leitura relacional
 * sem ordem garantida: ordená-las evita que a mesma campanha gere hashes diferentes entre duas leituras.
 */
function hashCampaignConfiguration(campaign: TCampaignWithSegmentations) {
	const segmentacoes = [...campaign.segmentacoes].sort((a, b) => a.id.localeCompare(b.id));
	return hashAgentOperationInput({ campaign: { ...campaign, segmentacoes }, segmentacoes });
}

/**
 * Trava a campanha e confere, dentro da transação da ativação, que ela ainda é a que foi validada e
 * registrada. Sem a trava, uma edição concorrente entre a validação e o UPDATE ativaria uma configuração
 * diferente da que fica no histórico.
 */
async function assertCampaignUnchangedForActivation({
	tx,
	campaignId,
	organizationId,
	configurationHash,
}: {
	tx: DBTransaction;
	campaignId: string;
	organizationId: string;
	configurationHash: string;
}) {
	const condition = and(eq(campaigns.id, campaignId), eq(campaigns.organizacaoId, organizationId));
	const [locked] = await tx.select({ id: campaigns.id }).from(campaigns).where(condition).for("update");
	if (!locked) throw new createHttpError.NotFound("Campanha não encontrada.");
	const current = await tx.query.campaigns.findFirst({ where: condition, with: { segmentacoes: true } });
	if (!current || current.ativo || hashCampaignConfiguration(current) !== configurationHash) {
		throw new createHttpError.Conflict("A campanha foi alterada durante a ativação. Revise a configuração e tente novamente.");
	}
}

export const getCampaignConfigurationTool = defineAgentTool({
	name: "get_campaign_configuration",
	title: "Consultar configuração da campanha",
	scopes: ["agent:campaigns:read"],
	modes: ["ORG", "PLATAFORMA"],
	inputSchema: OrganizationInputSchema.extend({
		campanhaId: z.string({ required_error: "ID da campanha não informado.", invalid_type_error: "Tipo inválido para o ID da campanha." }),
	}),
	describe: (actor) =>
		`Retorna a configuração completa e as segmentações de uma campanha. ${actor.mode === "PLATAFORMA" ? "`organizacaoId` (id ou slug) escolhe a organização." : ""}`,
	execute: async (input, actor) => {
		const organizacaoId = await resolveOrganizationScope(actor, input.organizacaoId);
		const campaign = await db.query.campaigns.findFirst({
			where: and(eq(campaigns.id, input.campanhaId), eq(campaigns.organizacaoId, organizacaoId)),
			with: { segmentacoes: true, whatsappTemplate: { columns: { id: true, nome: true, status: true } } },
		});
		if (!campaign) throw new createHttpError.NotFound("Campanha não encontrada.");
		return { campanha: campaign };
	},
});

export const createCampaignDraftTool = defineAgentTool({
	name: "create_campaign_draft",
	title: "Criar rascunho de campanha",
	scopes: ["agent:campaigns:write"],
	modes: ["ORG", "PLATAFORMA"],
	requiresResponsibleUser: true,
	mutates: true,
	inputSchema: CreateCampaignInputSchema.merge(OrganizationInputSchema).merge(AgentMutationControlInputSchema),
	describe: (actor) =>
		`Cria uma campanha obrigatoriamente inativa. Valida gatilho, template, limites, cashback, cupom e segmentações. ${actor.mode === "PLATAFORMA" ? "`organizacaoId` (id ou slug) escolhe a organização." : ""}`,
	execute: async (input, actor) => {
		const organizacaoId = await resolveOrganizationScope(actor, input.organizacaoId);
		const authorId = await resolveResponsibleUser(actor, organizacaoId);
		return createCampaign({
			input: { campaign: { ...input.campaign, ativo: false }, segmentations: input.segmentations },
			organizationId: organizacaoId,
			authorId,
		});
	},
});

export const validateCampaignDraftTool = defineAgentTool({
	name: "validate_campaign_draft",
	title: "Validar rascunho de campanha",
	scopes: ["agent:campaigns:write"],
	modes: ["ORG", "PLATAFORMA"],
	inputSchema: CreateCampaignInputSchema.merge(OrganizationInputSchema),
	describe: (actor) =>
		`Valida uma configuração de campanha sem persistir nem ativar nada. ${actor.mode === "PLATAFORMA" ? "`organizacaoId` (id ou slug) escolhe a organização." : ""}`,
	execute: async (input, actor) => {
		const organizationId = await resolveOrganizationScope(actor, input.organizacaoId);
		// Validacao pura: autor e data nao sao persistidos, so completam o formato da campanha.
		await validateCampaignConfiguration({
			campaign: { ...input.campaign, ativo: false, dataInsercao: new Date(), autorId: actor.responsibleUserId ?? actor.principalId },
			organizationId,
		});
		return { valida: true, segmentacoes: input.segmentations.length };
	},
});

export const updateCampaignDraftTool = defineAgentTool({
	name: "update_campaign_draft",
	title: "Atualizar rascunho de campanha",
	scopes: ["agent:campaigns:write"],
	modes: ["ORG", "PLATAFORMA"],
	requiresResponsibleUser: true,
	mutates: true,
	inputSchema: UpdateCampaignInputSchema.merge(OrganizationInputSchema).merge(AgentMutationControlInputSchema),
	describe: (actor) =>
		`Atualiza somente uma campanha inativa e não pode ativá-la. ${actor.mode === "PLATAFORMA" ? "`organizacaoId` (id ou slug) escolhe a organização." : ""}`,
	execute: async (input, actor) => {
		const organizacaoId = await resolveOrganizationScope(actor, input.organizacaoId);
		await resolveResponsibleUser(actor, organizacaoId);
		const existing = await db.query.campaigns.findFirst({
			where: and(eq(campaigns.id, input.campaignId), eq(campaigns.organizacaoId, organizacaoId)),
			columns: { id: true, ativo: true },
		});
		if (!existing) throw new createHttpError.NotFound("Campanha não encontrada.");
		if (existing.ativo) throw new createHttpError.Conflict("A campanha está ativa. Desative-a no painel antes de editar o rascunho pelo agente.");
		return updateCampaign({
			input: { campaignId: input.campaignId, campaign: { ...input.campaign, ativo: false }, segmentations: input.segmentations },
			organizationId: organizacaoId,
		});
	},
});

export const activateCampaignTool = defineAgentTool({
	name: "activate_campaign",
	title: "Ativar campanha",
	scopes: ["agent:campaigns:activate"],
	modes: ["ORG", "PLATAFORMA"],
	requiresResponsibleUser: true,
	mutates: true,
	externalEffect: true,
	inputSchema: OrganizationInputSchema.merge(AgentMutationControlInputSchema).extend({
		campanhaId: z.string({ required_error: "ID da campanha não informado." }),
		aprovacaoId: z.string({ invalid_type_error: "Tipo inválido para o ID da aprovação." }).optional().nullable(),
	}),
	describe: (actor) => {
		const isAutomatic = actor.mode === "ORG" && normalizeAgentAutonomyPolicy(actor.autonomyPolicy).ativarCampanha === "EXECUCAO_AUTOMATICA";
		const base = isAutomatic
			? "Ativa uma campanha imediatamente quando a política da conexão e as permissões atuais permitem, ou solicita aprovação humana caso contrário. Com `aprovacaoId`, consome uma aprovação já concedida."
			: "Solicita aprovação humana para ativar uma campanha ou consome uma aprovação já concedida. Sem `aprovacaoId`, apenas cria a solicitação e não ativa nada.";
		return `${base} ${actor.mode === "PLATAFORMA" ? "`organizacaoId` (id ou slug) escolhe a organização." : ""}`.trim();
	},
	execute: async (input, actor) => {
		const organizationId = await resolveOrganizationScope(actor, input.organizacaoId);
		const responsible = await resolveResponsibleUserMembership(actor, organizationId);
		const campaign = await db.query.campaigns.findFirst({
			where: and(eq(campaigns.id, input.campanhaId), eq(campaigns.organizacaoId, organizationId)),
			with: { segmentacoes: true },
		});
		if (!campaign) throw new createHttpError.NotFound("Campanha não encontrada.");
		if (campaign.ativo) return { ativada: true, campanhaId: campaign.id, mensagem: "A campanha já está ativa." };
		await validateCampaignConfiguration({ campaign, organizationId });
		await assertWhatsappPhoneCanSendCampaigns(campaign.whatsappConexaoTelefoneId);
		const configurationHash = hashCampaignConfiguration(campaign);
		const templateFields = { nome: messageTemplates.nome, conteudo: messageTemplates.conteudo };
		const templateCondition = and(eq(messageTemplates.id, campaign.whatsappTemplateId), eq(messageTemplates.organizacaoId, organizationId));

		const decision = evaluateAgentOperationAutonomy({
			operation: "ativarCampanha",
			actorMode: actor.mode,
			actorOrganizationId: actor.organizationId,
			targetOrganizationId: organizationId,
			actorScopes: actor.scopes,
			autonomyPolicy: actor.autonomyPolicy,
			responsibleUserPermissions: responsible.permissoes,
			hasApprovalId: Boolean(input.aprovacaoId),
		});

		if (decision.mode === "EXECUTE_AUTOMATICALLY") {
			const [[template], phones] = await Promise.all([
				db.select(templateFields).from(messageTemplates).where(templateCondition),
				getOrganizationWhatsappPhones(organizationId),
			]);
			if (!template) throw new createHttpError.NotFound("Template da campanha não encontrado.");
			const templateHash = hashAgentOperationInput(template);
			const executionRecord = await db.transaction(async (tx) => {
				await assertCampaignUnchangedForActivation({ tx, campaignId: campaign.id, organizationId, configurationHash });
				const [lockedTemplate] = await tx.select(templateFields).from(messageTemplates).where(templateCondition).for("share");
				if (!lockedTemplate || hashAgentOperationInput(lockedTemplate) !== templateHash) {
					throw new createHttpError.Conflict("O template da campanha foi alterado durante a ativação. Tente novamente.");
				}
				const [updated] = await tx
					.update(campaigns)
					.set({ ativo: true })
					.where(and(eq(campaigns.id, campaign.id), eq(campaigns.organizacaoId, organizationId), eq(campaigns.ativo, false)))
					.returning({ id: campaigns.id });
				if (!updated) throw new createHttpError.Conflict("A campanha foi alterada durante a ativação.");
				return recordAutomaticAgentExecution({
					tx,
					organizationId,
					requesterId: responsible.userId,
					review: {
						nome: campaign.titulo,
						telefone: phones.find((phone) => phone.id === campaign.whatsappConexaoTelefoneId)?.numero ?? null,
						detalhes: { ...describeAgentCampaign(campaign), Template: template.nome },
						...describeAgentMessage(template.conteudo),
					},
					payload: {
						tipo: "AGENTE_ATIVAR_CAMPANHA",
						campanhaId: campaign.id,
						configuracaoHash: configurationHash,
						templateHash,
						principalId: actor.principalId,
					},
					consumption: { campanhaId: campaign.id },
				});
			});
			await recordAccessEvent({
				tipo: "EXECUCAO_AUTOMATICA_AGENTE",
				organizacaoId: organizationId,
				principalId: actor.principalId,
				credencialId: actor.credentialId,
				metadados: {
					ferramenta: "activate_campaign",
					operacao: "ativarCampanha",
					campanhaId: campaign.id,
					registroAuditoriaId: executionRecord.id,
					responsavelUsuarioId: responsible.userId,
				},
			});
			return {
				ativada: true,
				execucaoAutomatica: true,
				campanhaId: campaign.id,
				registroAuditoriaId: executionRecord.id,
				historico: appRoutes.agentApprovals(),
			};
		}

		if (decision.mode === "REQUIRE_HUMAN_APPROVAL") {
			const [[template], phones] = await Promise.all([
				db.select(templateFields).from(messageTemplates).where(templateCondition),
				getOrganizationWhatsappPhones(organizationId),
			]);
			if (!template) throw new createHttpError.NotFound("Template da campanha não encontrado.");
			const request = await createAgentMutationApproval({
				organizationId,
				requesterId: responsible.userId,
				review: {
					nome: campaign.titulo,
					telefone: phones.find((phone) => phone.id === campaign.whatsappConexaoTelefoneId)?.numero ?? null,
					detalhes: { ...describeAgentCampaign(campaign), Template: template.nome },
					...describeAgentMessage(template.conteudo),
				},
				payload: {
					tipo: "AGENTE_ATIVAR_CAMPANHA",
					campanhaId: campaign.id,
					configuracaoHash: configurationHash,
					templateHash: hashAgentOperationInput(template),
					principalId: actor.principalId,
				},
			});
			return {
				ativada: false,
				aprovacaoNecessaria: true,
				aprovacaoId: request.id,
				fila: appRoutes.agentApprovals(),
				status: request.status,
				expiraEm: request.dataExpiracao,
				...(decision.reason === "RESPONSAVEL_SEM_PERMISSAO" ? { motivoAprovacao: decision.reason } : {}),
			};
		}

		await db.transaction(async (tx) => {
			const approval = await requireAgentMutationApproval({
				tx,
				approvalId: input.aprovacaoId!,
				organizationId,
				type: "AGENTE_ATIVAR_CAMPANHA",
				principalId: actor.principalId,
				configurationHash,
			});
			if (approval.payload.tipo !== "AGENTE_ATIVAR_CAMPANHA" || approval.payload.campanhaId !== campaign.id) {
				throw new createHttpError.Forbidden("A aprovação pertence a outra campanha.");
			}
			await assertCampaignUnchangedForActivation({ tx, campaignId: campaign.id, organizationId, configurationHash });
			if (approval.payload.templateHash) {
				const [template] = await tx.select(templateFields).from(messageTemplates).where(templateCondition).for("share");
				if (!template || hashAgentOperationInput(template) !== approval.payload.templateHash) {
					throw new createHttpError.Conflict("O template da campanha mudou. Solicite uma nova aprovação.");
				}
			}
			const [updated] = await tx
				.update(campaigns)
				.set({ ativo: true })
				.where(and(eq(campaigns.id, campaign.id), eq(campaigns.organizacaoId, organizationId), eq(campaigns.ativo, false)))
				.returning({ id: campaigns.id });
			if (!updated) throw new createHttpError.Conflict("A campanha foi alterada durante a ativação.");
			await consumeAgentMutationApproval({ tx, approvalId: approval.id, consumption: { campanhaId: campaign.id } });
		});
		return { ativada: true, campanhaId: campaign.id };
	},
});
