import { canActivateCampaigns } from "@/lib/permissions/campaigns";
import { canPublishCommunication } from "@/lib/permissions/communication";
import type { TAgentAutonomyPolicy, TAgentAutonomyPolicyPatch } from "@/schemas/access";
import { AgentAutonomyModeEnum, type TAccessPrincipalTypeEnum, type TAccessScopeEnum, type TAgentAutonomyModeEnum } from "@/schemas/enums";
import type { TOrganizationMemberPermissions } from "@/schemas/organizations";
import createHttpError from "http-errors";

export type TAgentAutonomyOperationKey = keyof TAgentAutonomyPolicy;

export const DEFAULT_AGENT_AUTONOMY_POLICY: Readonly<TAgentAutonomyPolicy> = Object.freeze({
	ativarCampanha: "EXIGIR_APROVACAO",
	submeterTemplate: "EXIGIR_APROVACAO",
});

type TAgentAutonomyOperationDescriptor = {
	key: TAgentAutonomyOperationKey;
	scope: TAccessScopeEnum;
	approvalType: "AGENTE_ATIVAR_CAMPANHA" | "AGENTE_SUBMETER_TEMPLATE";
	label: string;
	shortLabel: string;
	description: string;
	supervisedLabel: string;
	supervisedDescription: string;
	automaticLabel: string;
	automaticDescription: string;
	missingScopeMessage: string;
	missingManagePermissionMessage: string;
	missingResponsiblePermissionMessage: string;
};

export const AGENT_AUTONOMY_OPERATIONS: Record<TAgentAutonomyOperationKey, TAgentAutonomyOperationDescriptor> = {
	ativarCampanha: {
		key: "ativarCampanha",
		scope: "agent:campaigns:activate",
		approvalType: "AGENTE_ATIVAR_CAMPANHA",
		label: "Ativar campanhas",
		shortLabel: "Campanhas",
		description: "Coloca campanhas no ar para disparar mensagens conforme as regras configuradas.",
		supervisedLabel: "Exigir aprovação humana",
		supervisedDescription: "O agente abre um pedido na fila de aprovações e só ativa após liberação manual.",
		automaticLabel: "Execução automática",
		automaticDescription: "O agente ativa a campanha imediatamente, sem pedido prévio. A execução fica auditada no histórico.",
		missingScopeMessage: "Conceda a permissão “Ativar campanhas” para habilitar a execução automática desta operação.",
		missingManagePermissionMessage: "Sua conta precisa de permissão para editar a empresa e ativar campanhas para liberar execução automática.",
		missingResponsiblePermissionMessage:
			"O usuário responsável configurado não tem permissão atual para ativar campanhas; enquanto isso, o agente continuará exigindo aprovação humana.",
	},
	submeterTemplate: {
		key: "submeterTemplate",
		scope: "agent:message-templates:submit",
		approvalType: "AGENTE_SUBMETER_TEMPLATE",
		label: "Submeter templates à Meta",
		shortLabel: "Templates à Meta",
		description: "Envia templates de WhatsApp para análise da Meta no número conectado escolhido.",
		supervisedLabel: "Exigir aprovação humana",
		supervisedDescription: "O agente abre um pedido na fila de aprovações e só envia à Meta após liberação manual.",
		automaticLabel: "Execução automática",
		automaticDescription: "O agente envia o template diretamente para análise da Meta, sem pedido prévio. A execução fica auditada no histórico.",
		missingScopeMessage: "Conceda a permissão “Submeter templates à Meta” para habilitar a execução automática desta operação.",
		missingManagePermissionMessage: "Sua conta precisa de permissão para editar a empresa e publicar comunicação para liberar execução automática.",
		missingResponsiblePermissionMessage:
			"O usuário responsável configurado não tem permissão atual para publicar templates; enquanto isso, o agente continuará exigindo aprovação humana.",
	},
};

export const AGENT_AUTONOMY_OPERATION_ORDER: TAgentAutonomyOperationKey[] = ["ativarCampanha", "submeterTemplate"];

/**
 * Grupos explícitos de opt-in de mutação no consentimento OAuth de uma organização.
 * Nada é concedido por omissão: o usuário marca conscientemente o que deseja liberar e vê
 * exatamente cada scope refletido na lista "A aplicação poderá".
 */
export type TOauthOrgMutationOption = {
	id: string;
	label: string;
	description: string;
	scopes: TAccessScopeEnum[];
	autonomyOperation?: TAgentAutonomyOperationKey;
};

export const OAUTH_ORG_MUTATION_OPTIONS: TOauthOrgMutationOption[] = [
	{
		id: "campaign-drafts",
		label: "Criar e editar rascunhos de campanhas",
		description: "Permite montar e ajustar campanhas inativas, sem ativar envios.",
		scopes: ["agent:campaigns:write"],
	},
	{
		id: "campaign-activate",
		label: "Ativar campanhas",
		description: "Permite acionar a ativação de campanhas, seguindo a política de autonomia escolhida abaixo.",
		scopes: ["agent:campaigns:activate"],
		autonomyOperation: "ativarCampanha",
	},
	{
		id: "template-drafts",
		label: "Criar e editar rascunhos de templates e mídias",
		description: "Permite montar templates locais e enviar cabeçalhos de mídia, sem enviar à Meta.",
		scopes: ["agent:message-templates:write", "agent:message-template-media:write"],
	},
	{
		id: "template-submit",
		label: "Submeter templates à Meta",
		description: "Permite enviar templates para análise da Meta, seguindo a política de autonomia escolhida abaixo.",
		scopes: ["agent:message-templates:submit"],
		autonomyOperation: "submeterTemplate",
	},
];

export const OAUTH_ORG_OPT_IN_MUTATION_SCOPES: TAccessScopeEnum[] = Array.from(
	new Set(OAUTH_ORG_MUTATION_OPTIONS.flatMap((option) => option.scopes)),
);

function normalizeMode(value: unknown): TAgentAutonomyModeEnum {
	const parsed = AgentAutonomyModeEnum.safeParse(value);
	return parsed.success ? parsed.data : "EXIGIR_APROVACAO";
}

/**
 * Normaliza qualquer valor persistido ou ausente para uma política completa e segura.
 * Conexões existentes (`null`), valores desconhecidos ou corrompidos sempre caem em
 * `EXIGIR_APROVACAO` (supervisionado por padrão).
 */
export function normalizeAgentAutonomyPolicy(raw: Partial<TAgentAutonomyPolicy> | null | undefined): TAgentAutonomyPolicy {
	if (!raw || typeof raw !== "object") return { ...DEFAULT_AGENT_AUTONOMY_POLICY };
	return {
		ativarCampanha: normalizeMode(raw.ativarCampanha),
		submeterTemplate: normalizeMode(raw.submeterTemplate),
	};
}

/**
 * Política efetiva vinculada a um principal. Somente `CONTA_SERVICO` com organização vinculada
 * pode operar com autonomia configurada — `CONTA_PLATAFORMA`, dispositivos e conexões sem
 * organização permanecem sempre supervisionados.
 */
export function resolvePrincipalAutonomyPolicy({
	principalType,
	organizationId,
	policy,
}: {
	principalType: TAccessPrincipalTypeEnum;
	organizationId: string | null | undefined;
	policy: Partial<TAgentAutonomyPolicy> | null | undefined;
}): TAgentAutonomyPolicy {
	if (principalType !== "CONTA_SERVICO" || !organizationId) {
		return { ...DEFAULT_AGENT_AUTONOMY_POLICY };
	}
	return normalizeAgentAutonomyPolicy(policy);
}

/**
 * Verifica se o usuário autenticado tem autorização efetiva para habilitar execução automática
 * em uma operação da organização (além de gerenciar conexões via `empresa.editar`).
 */
export function canUserManageAutonomyOperation(
	operation: TAgentAutonomyOperationKey,
	permissions: TOrganizationMemberPermissions | null | undefined,
): boolean {
	if (!permissions?.empresa?.editar) return false;
	return canResponsibleUserExecuteAutomatically(operation, permissions);
}

/**
 * Verifica se o usuário responsável configurado na conexão possui permissão operacional atual
 * para executar a ação sem aprovação humana individual.
 */
export function canResponsibleUserExecuteAutomatically(
	operation: TAgentAutonomyOperationKey,
	permissions: TOrganizationMemberPermissions | null | undefined,
): boolean {
	if (!permissions) return false;
	switch (operation) {
		case "ativarCampanha":
			return canActivateCampaigns(permissions);
		case "submeterTemplate":
			return canPublishCommunication(permissions);
	}
}

export function resolveAutonomyPermissionSummary(
	permissions: TOrganizationMemberPermissions | null | undefined,
	mode: "MANAGE" | "RESPONSIBLE",
): Record<TAgentAutonomyOperationKey, boolean> {
	const check = mode === "MANAGE" ? canUserManageAutonomyOperation : canResponsibleUserExecuteAutomatically;
	return {
		ativarCampanha: check("ativarCampanha", permissions),
		submeterTemplate: check("submeterTemplate", permissions),
	};
}

export function hasAnyAutomaticAutonomy(policy: Partial<TAgentAutonomyPolicy> | null | undefined): boolean {
	const normalized = normalizeAgentAutonomyPolicy(policy);
	return normalized.ativarCampanha === "EXECUCAO_AUTOMATICA" || normalized.submeterTemplate === "EXECUCAO_AUTOMATICA";
}

export function listAutomaticAutonomyOperations(policy: Partial<TAgentAutonomyPolicy> | null | undefined): TAgentAutonomyOperationKey[] {
	const normalized = normalizeAgentAutonomyPolicy(policy);
	return AGENT_AUTONOMY_OPERATION_ORDER.filter((operation) => normalized[operation] === "EXECUCAO_AUTOMATICA");
}

/**
 * Ao revogar um scope de ação sensível (`agent:campaigns:activate` ou `agent:message-templates:submit`),
 * rebaixa a operação correspondente de volta para `EXIGIR_APROVACAO` para que uma re-concessão futura
 * nunca reative execução automática silenciosamente.
 */
export function sanitizeAutonomyPolicyOnScopeRevocation(
	currentPolicy: Partial<TAgentAutonomyPolicy> | null | undefined,
	revokedScope: string,
): { nextPolicy: TAgentAutonomyPolicy; changed: boolean } {
	const normalized = normalizeAgentAutonomyPolicy(currentPolicy);
	let changed = false;
	const nextPolicy: TAgentAutonomyPolicy = { ...normalized };
	for (const operation of AGENT_AUTONOMY_OPERATION_ORDER) {
		if (AGENT_AUTONOMY_OPERATIONS[operation].scope === revokedScope && nextPolicy[operation] !== "EXIGIR_APROVACAO") {
			nextPolicy[operation] = "EXIGIR_APROVACAO";
			changed = true;
		}
	}
	return { nextPolicy, changed };
}

/**
 * Valida a configuração ou atualização da política de autonomia no servidor.
 *
 * Regras aplicadas:
 * 1. Apenas `CONTA_SERVICO` vinculada a uma organização aceita política de autonomia.
 *    `CONTA_PLATAFORMA` e demais tipos nunca podem habilitar `EXECUCAO_AUTOMATICA`.
 * 2. Habilitar `EXECUCAO_AUTOMATICA` exige que o scope exato da operação esteja concedido
 *    (nunca concede scope silenciosamente).
 * 3. Habilitar `EXECUCAO_AUTOMATICA` exige autorização efetiva do usuário autenticado
 *    (`empresa.editar` + permissão operacional da operação). Rebaixar para `EXIGIR_APROVACAO`
 *    permanece permitido a qualquer administrador com `empresa.editar`.
 */
export function validateAutonomyPolicyConfiguration({
	principalType,
	organizationId,
	scopes,
	currentPolicy,
	patch,
	actorPermissions,
}: {
	principalType: TAccessPrincipalTypeEnum;
	organizationId: string | null | undefined;
	scopes: Iterable<string>;
	currentPolicy?: Partial<TAgentAutonomyPolicy> | null;
	patch: TAgentAutonomyPolicyPatch;
	actorPermissions: TOrganizationMemberPermissions | null | undefined;
}): TAgentAutonomyPolicy {
	if (principalType !== "CONTA_SERVICO" || !organizationId) {
		if (patch.ativarCampanha === "EXECUCAO_AUTOMATICA" || patch.submeterTemplate === "EXECUCAO_AUTOMATICA") {
			throw new createHttpError.BadRequest(
				principalType === "CONTA_PLATAFORMA"
					? "Conexões de plataforma exigem aprovação humana e não permitem execução automática."
					: "Política de autonomia só se aplica a conexões de IA vinculadas a uma organização.",
			);
		}
		throw new createHttpError.BadRequest("Política de autonomia só se aplica a conexões de IA vinculadas a uma organização.");
	}

	if (!actorPermissions?.empresa?.editar) {
		throw new createHttpError.Forbidden("Você não possui permissão para configurar a autonomia desta conexão.");
	}

	const base = normalizeAgentAutonomyPolicy(currentPolicy);
	const nextPolicy: TAgentAutonomyPolicy = {
		ativarCampanha: patch.ativarCampanha ?? base.ativarCampanha,
		submeterTemplate: patch.submeterTemplate ?? base.submeterTemplate,
	};
	const scopeSet = new Set(scopes);

	for (const operation of AGENT_AUTONOMY_OPERATION_ORDER) {
		const requestedMode = patch[operation];
		if (requestedMode !== "EXECUCAO_AUTOMATICA") continue;

		const descriptor = AGENT_AUTONOMY_OPERATIONS[operation];
		if (!scopeSet.has(descriptor.scope)) {
			throw new createHttpError.BadRequest(descriptor.missingScopeMessage);
		}
		if (!canUserManageAutonomyOperation(operation, actorPermissions)) {
			throw new createHttpError.Forbidden(descriptor.missingManagePermissionMessage);
		}
	}

	return nextPolicy;
}

export type TAgentAutonomyFallbackReason =
	| "POLITICA_SUPERVISIONADA"
	| "CONEXAO_PLATAFORMA"
	| "ORGANIZACAO_DIVERGENTE"
	| "ESCOPO_AUSENTE"
	| "RESPONSAVEL_SEM_PERMISSAO";

export type TAgentAutonomyDecision =
	| { mode: "MANUAL_WITH_APPROVAL" }
	| { mode: "EXECUTE_AUTOMATICALLY" }
	| { mode: "REQUIRE_HUMAN_APPROVAL"; reason: TAgentAutonomyFallbackReason };

/**
 * Decisão única, estritamente server-side, sobre como executar uma operação externa do agente MCP.
 * Nenhum argumento enviado pelo agente entra aqui para elevar autonomia.
 *
 * - Se o agente já trouxe um `aprovacaoId`, o fluxo manual de consumo da aprovação é preservado.
 * - Modo PLATAFORMA, organização divergente, scope ausente ou responsável sem permissão atual
 *   nunca executam automaticamente: caem de forma segura em `REQUIRE_HUMAN_APPROVAL`.
 */
export function evaluateAgentOperationAutonomy({
	operation,
	actorMode,
	actorOrganizationId,
	targetOrganizationId,
	actorScopes,
	autonomyPolicy,
	responsibleUserPermissions,
	hasApprovalId,
}: {
	operation: TAgentAutonomyOperationKey;
	actorMode: "ORG" | "PLATAFORMA";
	actorOrganizationId: string | null;
	targetOrganizationId: string;
	actorScopes: ReadonlySet<string>;
	autonomyPolicy: Partial<TAgentAutonomyPolicy> | null | undefined;
	responsibleUserPermissions: TOrganizationMemberPermissions | null | undefined;
	hasApprovalId: boolean;
}): TAgentAutonomyDecision {
	if (hasApprovalId) {
		return { mode: "MANUAL_WITH_APPROVAL" };
	}

	if (actorMode !== "ORG") {
		return { mode: "REQUIRE_HUMAN_APPROVAL", reason: "CONEXAO_PLATAFORMA" };
	}

	if (!actorOrganizationId || actorOrganizationId !== targetOrganizationId) {
		return { mode: "REQUIRE_HUMAN_APPROVAL", reason: "ORGANIZACAO_DIVERGENTE" };
	}

	const descriptor = AGENT_AUTONOMY_OPERATIONS[operation];
	if (!actorScopes.has(descriptor.scope)) {
		return { mode: "REQUIRE_HUMAN_APPROVAL", reason: "ESCOPO_AUSENTE" };
	}

	const normalizedPolicy = normalizeAgentAutonomyPolicy(autonomyPolicy);
	if (normalizedPolicy[operation] !== "EXECUCAO_AUTOMATICA") {
		return { mode: "REQUIRE_HUMAN_APPROVAL", reason: "POLITICA_SUPERVISIONADA" };
	}

	if (!canResponsibleUserExecuteAutomatically(operation, responsibleUserPermissions)) {
		return { mode: "REQUIRE_HUMAN_APPROVAL", reason: "RESPONSAVEL_SEM_PERMISSAO" };
	}

	return { mode: "EXECUTE_AUTOMATICALLY" };
}
