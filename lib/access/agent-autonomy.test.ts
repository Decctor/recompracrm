import assert from "node:assert/strict";
import test from "node:test";
import type { TOrganizationMemberPermissions } from "@/schemas/organizations";
import {
	DEFAULT_AGENT_AUTONOMY_POLICY,
	canResponsibleUserExecuteAutomatically,
	canUserManageAutonomyOperation,
	evaluateAgentOperationAutonomy,
	hasAnyAutomaticAutonomy,
	normalizeAgentAutonomyPolicy,
	resolvePrincipalAutonomyPolicy,
	sanitizeAutonomyPolicyOnScopeRevocation,
	validateAutonomyPolicyConfiguration,
} from "./agent-autonomy";

function createPermissions(overrides: {
	empresaEditar?: boolean;
	campanhasAtivar?: boolean | undefined;
	comunicacaoPublicar?: boolean | undefined;
} = {}): TOrganizationMemberPermissions {
	return {
		empresa: { visualizar: true, editar: overrides.empresaEditar ?? true },
		...(overrides.campanhasAtivar !== undefined
			? { campanhas: { visualizar: true, editar: true, ativar: overrides.campanhasAtivar } }
			: {}),
		...(overrides.comunicacaoPublicar !== undefined
			? { comunicacao: { visualizar: true, editar: true, publicar: overrides.comunicacaoPublicar } }
			: {}),
	} as unknown as TOrganizationMemberPermissions;
}

test("conexões existentes (nulas) e valores desconhecidos caem em aprovação humana por padrão", () => {
	assert.deepEqual(normalizeAgentAutonomyPolicy(null), DEFAULT_AGENT_AUTONOMY_POLICY);
	assert.deepEqual(normalizeAgentAutonomyPolicy(undefined), DEFAULT_AGENT_AUTONOMY_POLICY);
	assert.deepEqual(normalizeAgentAutonomyPolicy({}), DEFAULT_AGENT_AUTONOMY_POLICY);
	assert.deepEqual(
		normalizeAgentAutonomyPolicy({ ativarCampanha: "INVALIDO" as never, submeterTemplate: "EXECUCAO_AUTOMATICA" }),
		{ ativarCampanha: "EXIGIR_APROVACAO", submeterTemplate: "EXECUCAO_AUTOMATICA" },
	);
	assert.equal(hasAnyAutomaticAutonomy(null), false);
	assert.equal(hasAnyAutomaticAutonomy({ ativarCampanha: "EXECUCAO_AUTOMATICA" }), true);
});

test("conexões de plataforma, dispositivos e principals sem organização permanecem sempre supervisionados", () => {
	const fullAuto = { ativarCampanha: "EXECUCAO_AUTOMATICA", submeterTemplate: "EXECUCAO_AUTOMATICA" } as const;
	assert.deepEqual(
		resolvePrincipalAutonomyPolicy({ principalType: "CONTA_PLATAFORMA", organizationId: null, policy: fullAuto }),
		DEFAULT_AGENT_AUTONOMY_POLICY,
	);
	assert.deepEqual(
		resolvePrincipalAutonomyPolicy({ principalType: "CONTA_PLATAFORMA", organizationId: "org-1", policy: fullAuto }),
		DEFAULT_AGENT_AUTONOMY_POLICY,
	);
	assert.deepEqual(
		resolvePrincipalAutonomyPolicy({ principalType: "DISPOSITIVO", organizationId: "org-1", policy: fullAuto }),
		DEFAULT_AGENT_AUTONOMY_POLICY,
	);
	assert.deepEqual(
		resolvePrincipalAutonomyPolicy({ principalType: "CONTA_SERVICO", organizationId: null, policy: fullAuto }),
		DEFAULT_AGENT_AUTONOMY_POLICY,
	);
	assert.deepEqual(
		resolvePrincipalAutonomyPolicy({ principalType: "CONTA_SERVICO", organizationId: "org-1", policy: fullAuto }),
		fullAuto,
	);
});

test("autorização efetiva separa empresa.editar, ativar campanhas e publicar comunicação", () => {
	const fullAdmin = createPermissions({ empresaEditar: true, campanhasAtivar: true, comunicacaoPublicar: true });
	const legacyAdmin = createPermissions({ empresaEditar: true });
	const campaignOnlyAdmin = createPermissions({ empresaEditar: true, campanhasAtivar: true, comunicacaoPublicar: false });
	const templateOnlyAdmin = createPermissions({ empresaEditar: true, campanhasAtivar: false, comunicacaoPublicar: true });
	const nonAdminOperator = createPermissions({ empresaEditar: false, campanhasAtivar: true, comunicacaoPublicar: true });

	assert.equal(canUserManageAutonomyOperation("ativarCampanha", fullAdmin), true);
	assert.equal(canUserManageAutonomyOperation("submeterTemplate", fullAdmin), true);
	assert.equal(canUserManageAutonomyOperation("ativarCampanha", legacyAdmin), true);
	assert.equal(canUserManageAutonomyOperation("submeterTemplate", legacyAdmin), true);

	assert.equal(canUserManageAutonomyOperation("ativarCampanha", campaignOnlyAdmin), true);
	assert.equal(canUserManageAutonomyOperation("submeterTemplate", campaignOnlyAdmin), false);

	assert.equal(canUserManageAutonomyOperation("ativarCampanha", templateOnlyAdmin), false);
	assert.equal(canUserManageAutonomyOperation("submeterTemplate", templateOnlyAdmin), true);

	// Sem empresa.editar não pode gerenciar política de conexões MCP, mas pode ser responsável operacional.
	assert.equal(canUserManageAutonomyOperation("ativarCampanha", nonAdminOperator), false);
	assert.equal(canUserManageAutonomyOperation("submeterTemplate", nonAdminOperator), false);
	assert.equal(canResponsibleUserExecuteAutomatically("ativarCampanha", nonAdminOperator), true);
	assert.equal(canResponsibleUserExecuteAutomatically("submeterTemplate", nonAdminOperator), true);
});

test("validação de configuração recusa plataforma, falta de escopo e falta de permissão efetiva", () => {
	const fullAdmin = createPermissions({ empresaEditar: true, campanhasAtivar: true, comunicacaoPublicar: true });
	const campaignOnlyAdmin = createPermissions({ empresaEditar: true, campanhasAtivar: true, comunicacaoPublicar: false });

	// Plataforma nunca aceita execução automática.
	assert.throws(
		() =>
			validateAutonomyPolicyConfiguration({
				principalType: "CONTA_PLATAFORMA",
				organizationId: null,
				scopes: ["agent:campaigns:activate"],
				patch: { ativarCampanha: "EXECUCAO_AUTOMATICA" },
				actorPermissions: fullAdmin,
			}),
		/plataforma/i,
	);

	// Sem escopo exato da operação, não libera autonomia (e não concede escopo silenciosamente).
	assert.throws(
		() =>
			validateAutonomyPolicyConfiguration({
				principalType: "CONTA_SERVICO",
				organizationId: "org-1",
				scopes: ["agent:campaigns:write"],
				patch: { ativarCampanha: "EXECUCAO_AUTOMATICA" },
				actorPermissions: fullAdmin,
			}),
		/Ativar campanhas/,
	);

	// Sem permissão efetiva para comunicação, recusa habilitar execução automática de templates.
	assert.throws(
		() =>
			validateAutonomyPolicyConfiguration({
				principalType: "CONTA_SERVICO",
				organizationId: "org-1",
				scopes: ["agent:message-templates:submit"],
				patch: { submeterTemplate: "EXECUCAO_AUTOMATICA" },
				actorPermissions: campaignOnlyAdmin,
			}),
		/publicar comunicação/i,
	);

	// Política independente: habilitar campanhas preserva templates supervisionados.
	const updated = validateAutonomyPolicyConfiguration({
		principalType: "CONTA_SERVICO",
		organizationId: "org-1",
		scopes: ["agent:campaigns:activate", "agent:message-templates:submit"],
		currentPolicy: DEFAULT_AGENT_AUTONOMY_POLICY,
		patch: { ativarCampanha: "EXECUCAO_AUTOMATICA" },
		actorPermissions: campaignOnlyAdmin,
	});
	assert.deepEqual(updated, { ativarCampanha: "EXECUCAO_AUTOMATICA", submeterTemplate: "EXIGIR_APROVACAO" });

	// Rebaixar para aprovação humana continua permitido a qualquer admin com empresa.editar.
	const downgraded = validateAutonomyPolicyConfiguration({
		principalType: "CONTA_SERVICO",
		organizationId: "org-1",
		scopes: ["agent:campaigns:activate", "agent:message-templates:submit"],
		currentPolicy: { ativarCampanha: "EXECUCAO_AUTOMATICA", submeterTemplate: "EXECUCAO_AUTOMATICA" },
		patch: { submeterTemplate: "EXIGIR_APROVACAO" },
		actorPermissions: campaignOnlyAdmin,
	});
	assert.deepEqual(downgraded, { ativarCampanha: "EXECUCAO_AUTOMATICA", submeterTemplate: "EXIGIR_APROVACAO" });
});

test("revogar o escopo rebaixa apenas a operação correspondente de volta para aprovação humana", () => {
	const initial = { ativarCampanha: "EXECUCAO_AUTOMATICA", submeterTemplate: "EXECUCAO_AUTOMATICA" } as const;
	const afterCampaignRevoke = sanitizeAutonomyPolicyOnScopeRevocation(initial, "agent:campaigns:activate");
	assert.equal(afterCampaignRevoke.changed, true);
	assert.deepEqual(afterCampaignRevoke.nextPolicy, {
		ativarCampanha: "EXIGIR_APROVACAO",
		submeterTemplate: "EXECUCAO_AUTOMATICA",
	});

	const afterReadRevoke = sanitizeAutonomyPolicyOnScopeRevocation(initial, "agent:campaigns:read");
	assert.equal(afterReadRevoke.changed, false);
	assert.deepEqual(afterReadRevoke.nextPolicy, initial);
});

test("avaliação em tempo de execução garante automação independente, isolamento, permissões atuais e preservação de aprovacaoId", () => {
	const fullPermissions = createPermissions({ empresaEditar: true, campanhasAtivar: true, comunicacaoPublicar: true });
	const scopes = new Set(["agent:campaigns:activate", "agent:message-templates:submit"]);
	const campaignAutoOnly = { ativarCampanha: "EXECUCAO_AUTOMATICA", submeterTemplate: "EXIGIR_APROVACAO" } as const;

	// Campanha automática executa direto; template permanece exigindo aprovação humana.
	assert.deepEqual(
		evaluateAgentOperationAutonomy({
			operation: "ativarCampanha",
			actorMode: "ORG",
			actorOrganizationId: "org-1",
			targetOrganizationId: "org-1",
			actorScopes: scopes,
			autonomyPolicy: campaignAutoOnly,
			responsibleUserPermissions: fullPermissions,
			hasApprovalId: false,
		}),
		{ mode: "EXECUTE_AUTOMATICALLY" },
	);
	assert.deepEqual(
		evaluateAgentOperationAutonomy({
			operation: "submeterTemplate",
			actorMode: "ORG",
			actorOrganizationId: "org-1",
			targetOrganizationId: "org-1",
			actorScopes: scopes,
			autonomyPolicy: campaignAutoOnly,
			responsibleUserPermissions: fullPermissions,
			hasApprovalId: false,
		}),
		{ mode: "REQUIRE_HUMAN_APPROVAL", reason: "POLITICA_SUPERVISIONADA" },
	);

	// Quando aprovacaoId é informado, o fluxo manual de consumo da aprovação é preservado mesmo com autonomia ligada.
	assert.deepEqual(
		evaluateAgentOperationAutonomy({
			operation: "ativarCampanha",
			actorMode: "ORG",
			actorOrganizationId: "org-1",
			targetOrganizationId: "org-1",
			actorScopes: scopes,
			autonomyPolicy: campaignAutoOnly,
			responsibleUserPermissions: fullPermissions,
			hasApprovalId: true,
		}),
		{ mode: "MANUAL_WITH_APPROVAL" },
	);

	// Conexão de plataforma nunca executa automaticamente, mesmo com escopo e responsável com permissão.
	assert.deepEqual(
		evaluateAgentOperationAutonomy({
			operation: "ativarCampanha",
			actorMode: "PLATAFORMA",
			actorOrganizationId: null,
			targetOrganizationId: "org-1",
			actorScopes: scopes,
			autonomyPolicy: { ativarCampanha: "EXECUCAO_AUTOMATICA", submeterTemplate: "EXECUCAO_AUTOMATICA" },
			responsibleUserPermissions: fullPermissions,
			hasApprovalId: false,
		}),
		{ mode: "REQUIRE_HUMAN_APPROVAL", reason: "CONEXAO_PLATAFORMA" },
	);

	// Sem autorização cruzada entre organizações.
	assert.deepEqual(
		evaluateAgentOperationAutonomy({
			operation: "ativarCampanha",
			actorMode: "ORG",
			actorOrganizationId: "org-1",
			targetOrganizationId: "org-2",
			actorScopes: scopes,
			autonomyPolicy: campaignAutoOnly,
			responsibleUserPermissions: fullPermissions,
			hasApprovalId: false,
		}),
		{ mode: "REQUIRE_HUMAN_APPROVAL", reason: "ORGANIZACAO_DIVERGENTE" },
	);

	// Responsável perdeu permissão atual -> cai para aprovação humana.
	assert.deepEqual(
		evaluateAgentOperationAutonomy({
			operation: "ativarCampanha",
			actorMode: "ORG",
			actorOrganizationId: "org-1",
			targetOrganizationId: "org-1",
			actorScopes: scopes,
			autonomyPolicy: campaignAutoOnly,
			responsibleUserPermissions: createPermissions({ empresaEditar: false, campanhasAtivar: false, comunicacaoPublicar: true }),
			hasApprovalId: false,
		}),
		{ mode: "REQUIRE_HUMAN_APPROVAL", reason: "RESPONSAVEL_SEM_PERMISSAO" },
	);

	// Escopo ausente -> nunca executa automaticamente.
	assert.deepEqual(
		evaluateAgentOperationAutonomy({
			operation: "ativarCampanha",
			actorMode: "ORG",
			actorOrganizationId: "org-1",
			targetOrganizationId: "org-1",
			actorScopes: new Set(["agent:campaigns:write"]),
			autonomyPolicy: campaignAutoOnly,
			responsibleUserPermissions: fullPermissions,
			hasApprovalId: false,
		}),
		{ mode: "REQUIRE_HUMAN_APPROVAL", reason: "ESCOPO_AUSENTE" },
	);
});
