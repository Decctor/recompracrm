import assert from "node:assert/strict";
import test from "node:test";
import { canAccessDashboardCapability, type TCapabilityContext } from "@/lib/access/capabilities";
import { ActionApprovalPayloadSchema, ActionApprovalSummarySchema } from "@/schemas/action-approvals";
import { AGENT_APPROVAL_TYPES, getActionApprovalHandler, getActionApprovalExpirationDate } from ".";
import { describeAgentMessage } from "./agent-review";
import { getAgentApprovalStatus, isAutomaticAgentExecution } from "./agent-status";

test("o menu MCP segue a permissão de decisão, sem exigir ERP ou desconto", () => {
	assert.deepEqual(AGENT_APPROVAL_TYPES, ["AGENTE_ATIVAR_CAMPANHA", "AGENTE_SUBMETER_TEMPLATE"]);
	for (const editar of [true, false]) {
		const context = {
			organization: { configuracao: { recursos: { erp: { acesso: !editar } } } },
			permissions: { empresa: { editar }, vendas: { descontos: { aprovar: !editar } } },
		} as TCapabilityContext;
		assert.equal(canAccessDashboardCapability("agentApprovals", context), editar);
		for (const type of AGENT_APPROVAL_TYPES) assert.equal(getActionApprovalHandler(type).autorizaDecisao(context.permissions), editar);
	}
});

test("uma sessão humana não pode fabricar um pedido em nome do agente", () => {
	const handler = getActionApprovalHandler("AGENTE_ATIVAR_CAMPANHA");
	assert.throws(
		() =>
			handler.validarCriacao({
				payload: { tipo: "AGENTE_ATIVAR_CAMPANHA", campanhaId: "c", principalId: "p", configuracaoHash: "h" },
				permissoes: { empresa: { editar: true } } as TCapabilityContext["permissions"],
			}),
		/Somente uma conexão MCP/,
	);
});

test("a fila distingue prazo de decisão, autorização não usada e execução", () => {
	const start = Date.UTC(2026, 0, 1);
	const deadline = getActionApprovalExpirationDate(new Date(start));
	const pending = { status: "PENDENTE", dataExpiracao: deadline.toISOString() } as const;
	assert.equal(getAgentApprovalStatus(pending, start).label, "Expira em 15 min");
	assert.equal(getAgentApprovalStatus(pending, deadline.getTime() - 1000).tone, "danger");
	assert.equal(getAgentApprovalStatus(pending, deadline.getTime()).actionable, false);
	const approved = { ...pending, status: "APROVADA" } as const;
	assert.equal(getAgentApprovalStatus(approved, start).label, "Aguardando o agente");
	assert.equal(getAgentApprovalStatus(approved, deadline.getTime() + 1).label, "Aprovada · prazo encerrado");
	assert.equal(getAgentApprovalStatus({ ...pending, status: "CONSUMIDA" }, deadline.getTime() + 1).label, "Executada");
});

test("a prévia preserva destinos e exclui credenciais de mídia e dados de exemplo", () => {
	const preview = describeAgentMessage({
		assunto: "",
		preheader: "",
		cabecalho: { tipo: "IMAGEM", conteudoMidiaHandle: "privado" },
		corpo: { conteudo: "Olá, {{1}}", parametros: [{ identificadorInterno: "nome", exemplo: "privado" }] },
		rodape: "Até logo",
		botoes: [{ tipo: "URL", texto: "Ver", url: "https://example.org" }],
	});
	assert.deepEqual(preview, { mensagem: "[IMAGEM]\n\nOlá, {{1}}\n\nAté logo", botoes: ["Ver · https://example.org"] });
	const legacy = { titulo: "Ativar campanha pelo agente", descricao: "Campanha 1", valorPrincipal: null };
	assert.deepEqual(ActionApprovalSummarySchema.parse(legacy), legacy);
});

test("execução automática é identificada de forma distinta no histórico sem decisão humana", () => {
	const now = Date.UTC(2026, 0, 1);
	const automaticRecord = {
		status: "CONSUMIDA" as const,
		dataExpiracao: null,
		payload: ActionApprovalPayloadSchema.parse({
			tipo: "AGENTE_ATIVAR_CAMPANHA",
			campanhaId: "camp-1",
			configuracaoHash: "hash-1",
			principalId: "principal-1",
			modoExecucao: "AUTOMATICA",
		}),
		resumo: ActionApprovalSummarySchema.parse({
			titulo: "Campanha ativada automaticamente pelo agente",
			descricao: "Ativação automática da campanha camp-1.",
			valorPrincipal: null,
			agente: {
				conexao: "Claude da Loja",
				nome: "Campanha VIP",
				telefone: "+5511999999999",
				detalhes: { Gatilho: "USO UNICO" },
				mensagem: "Olá!",
				botoes: [],
				modoExecucao: "AUTOMATICA",
			},
		}),
	};

	assert.equal(isAutomaticAgentExecution(automaticRecord), true);
	const automaticStatus = getAgentApprovalStatus(automaticRecord, now);
	assert.deepEqual(automaticStatus, {
		label: "Executada automaticamente",
		tone: "auto",
		actionable: false,
		automatic: true,
	});

	const manualRecord = {
		status: "CONSUMIDA" as const,
		dataExpiracao: null,
		payload: { tipo: "AGENTE_ATIVAR_CAMPANHA" as const, campanhaId: "camp-1", configuracaoHash: "hash-1", principalId: "principal-1" },
		resumo: { titulo: "Ativar campanha pelo agente", descricao: "Campanha 1", valorPrincipal: null },
	};
	assert.equal(isAutomaticAgentExecution(manualRecord), false);
	assert.equal(getAgentApprovalStatus(manualRecord, now).label, "Executada");
	assert.equal(getAgentApprovalStatus(manualRecord, now).automatic, false);
});
