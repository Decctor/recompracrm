import { getActionApprovalExpirationDate, getActionApprovalHandler, isActionApprovalExpired } from "@/lib/action-approvals";
import type { TActionApprovalPayload, TAgentReview } from "@/schemas/action-approvals";
import { db, type DBTransaction } from "@/services/drizzle";
import { actionApprovalRequests } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";

export async function createAgentMutationApproval({
	organizationId,
	requesterId,
	payload,
	review,
}: {
	organizationId: string;
	requesterId: string;
	payload: Extract<TActionApprovalPayload, { principalId: string }>;
	review: Omit<TAgentReview, "conexao">;
}) {
	const handler = getActionApprovalHandler(payload.tipo);
	const principal = await db.query.accessPrincipals.findFirst({
		where: (fields, { and, eq, or, isNull }) =>
			and(eq(fields.id, payload.principalId), or(eq(fields.organizacaoId, organizationId), isNull(fields.organizacaoId))),
		columns: { nome: true },
	});
	if (!principal) throw new createHttpError.Forbidden("Conexão MCP não encontrada.");
	const [request] = await db
		.insert(actionApprovalRequests)
		.values({
			organizacaoId: organizationId,
			tipo: payload.tipo,
			status: "PENDENTE",
			payload: { ...payload, modoExecucao: "APROVACAO_HUMANA" },
			resumo: { ...handler.montarResumo(payload), agente: { ...review, conexao: principal.nome, modoExecucao: "APROVACAO_HUMANA" } },
			solicitanteId: requesterId,
			dataExpiracao: getActionApprovalExpirationDate(),
		})
		.returning();
	if (!request) throw new createHttpError.InternalServerError("Não foi possível criar a solicitação de aprovação.");
	return request;
}

/**
 * Registra no histórico da fila (`action_approval_requests`) uma execução automática feita
 * conforme a política de autonomia da conexão MCP. Nunca atribui `decididaPorId`, `metodoDecisao`
 * ou `dataDecisao` — não houve decisão humana individual.
 */
export async function recordAutomaticAgentExecution({
	tx,
	organizationId,
	requesterId,
	payload,
	review,
	consumption,
}: {
	tx?: DBTransaction;
	organizationId: string;
	requesterId: string;
	payload: Extract<TActionApprovalPayload, { principalId: string }>;
	review: Omit<TAgentReview, "conexao" | "modoExecucao">;
	consumption: { campanhaId?: string; messageTemplateId?: string };
}) {
	const executor = tx ?? db;
	const principal = await executor.query.accessPrincipals.findFirst({
		where: (fields, { and: whereAnd, eq: whereEq }) =>
			whereAnd(whereEq(fields.id, payload.principalId), whereEq(fields.organizacaoId, organizationId)),
		columns: { nome: true },
	});
	if (!principal) throw new createHttpError.Forbidden("Conexão MCP não encontrada para esta organização.");

	const now = new Date();
	const summaryBase =
		payload.tipo === "AGENTE_ATIVAR_CAMPANHA"
			? {
					titulo: "Campanha ativada automaticamente pelo agente",
					descricao: `Ativação automática da campanha ${payload.campanhaId} pela política de autonomia da conexão MCP.`,
					valorPrincipal: null,
				}
			: {
					titulo: "Template submetido automaticamente à Meta",
					descricao: `Envio automático do template ${payload.messageTemplateId} para análise da Meta pela política de autonomia da conexão MCP.`,
					valorPrincipal: null,
				};

	const [record] = await executor
		.insert(actionApprovalRequests)
		.values({
			organizacaoId: organizationId,
			tipo: payload.tipo,
			status: "CONSUMIDA",
			payload: { ...payload, modoExecucao: "AUTOMATICA" },
			resumo: {
				...summaryBase,
				agente: { ...review, conexao: principal.nome, modoExecucao: "AUTOMATICA" },
			},
			solicitanteId: requesterId,
			decididaPorId: null,
			metodoDecisao: null,
			motivoDecisao: null,
			dataDecisao: null,
			dataExpiracao: null,
			dataConsumo: now,
			consumo: consumption,
		})
		.returning();
	if (!record) throw new createHttpError.InternalServerError("Não foi possível registrar a execução automática do agente.");
	return record;
}

export async function requireAgentMutationApproval({
	tx,
	approvalId,
	organizationId,
	type,
	principalId,
	configurationHash,
}: {
	tx: DBTransaction;
	approvalId: string;
	organizationId: string;
	type: "AGENTE_ATIVAR_CAMPANHA" | "AGENTE_SUBMETER_TEMPLATE";
	principalId: string;
	configurationHash: string;
}) {
	const approval = await tx.query.actionApprovalRequests.findFirst({
		where: and(eq(actionApprovalRequests.id, approvalId), eq(actionApprovalRequests.organizacaoId, organizationId)),
	});
	if (!approval || approval.tipo !== type || approval.payload.tipo !== type)
		throw new createHttpError.Forbidden("Aprovação não encontrada para esta operação.");
	if (approval.status !== "APROVADA") throw new createHttpError.Forbidden("A solicitação ainda não foi aprovada ou já foi consumida.");
	if (isActionApprovalExpired(approval)) throw new createHttpError.Forbidden("A aprovação expirou. Solicite uma nova aprovação.");
	if (approval.payload.principalId !== principalId) throw new createHttpError.Forbidden("A aprovação pertence a outra conexão MCP.");
	if (approval.payload.configuracaoHash !== configurationHash)
		throw new createHttpError.Conflict("A configuração mudou depois da aprovação. Solicite uma nova aprovação.");
	return approval;
}

export async function consumeAgentMutationApproval({
	tx,
	approvalId,
	consumption,
}: {
	tx: DBTransaction;
	approvalId: string;
	consumption: { campanhaId?: string; messageTemplateId?: string };
}) {
	const [consumed] = await tx
		.update(actionApprovalRequests)
		.set({ status: "CONSUMIDA", consumo: consumption, dataConsumo: new Date() })
		.where(and(eq(actionApprovalRequests.id, approvalId), eq(actionApprovalRequests.status, "APROVADA")))
		.returning({ id: actionApprovalRequests.id });
	if (!consumed) throw new createHttpError.Conflict("A aprovação já foi consumida.");
}
