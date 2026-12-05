import { resolveKnowledgeSubjectDecisions } from "@/lib/ai/agent/knowledge-subjects";
import { ensureOrganizationAgent } from "@/lib/ai/agent/provisioning";
import { getUnsupportedAgentModelSelections } from "@/lib/ai/providers/model-selection";
import { parseJsonbWithFallback } from "@/lib/ai/shared/json";
import { classifyKnowledgeSubject } from "@/lib/ai/triage/subject-classification";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { handleSimpleChildRowsProcessing } from "@/lib/db-utils";
import { getCatalogCommercialReadiness } from "@/lib/products/commercial-readiness";
import {
	AiAgentCapabilitiesSchema,
	AiAgentModelConfigSchema,
	AiAgentScopeSchema,
	UpdateAiAgentKnowledgeSchema,
	UpdateAiAgentSchema,
} from "@/schemas/ai-agents";
import { db } from "@/services/drizzle";
import { aiAgentKnowledge, aiAgents } from "@/services/drizzle/schema";
import { and, asc, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

// ============================================================================
// INPUT SCHEMAS
// ============================================================================

const UpdateAiAgentInputSchema = z.object({
	agente: UpdateAiAgentSchema,
	conhecimento: z.array(UpdateAiAgentKnowledgeSchema),
});
export type TUpdateAiAgentInput = z.infer<typeof UpdateAiAgentInputSchema>;

// ============================================================================
// SERVICES
// ============================================================================

async function getAiAgent({ organizacaoId }: { organizacaoId: string }) {
	// Provisionamento lazy: o primeiro acesso à tela cria o agente da organização.
	const agent = await ensureOrganizationAgent(db, organizacaoId);

	const knowledge = await db.query.aiAgentKnowledge.findMany({
		where: eq(aiAgentKnowledge.agenteId, agent.id),
		orderBy: [asc(aiAgentKnowledge.ordem), asc(aiAgentKnowledge.dataInsercao)],
	});

	const parsedAgent = {
		...agent,
		modeloConfig: parseJsonbWithFallback(AiAgentModelConfigSchema, agent.modeloConfig),
		capacidades: parseJsonbWithFallback(AiAgentCapabilitiesSchema, agent.capacidades),
		escopo: parseJsonbWithFallback(AiAgentScopeSchema, agent.escopo),
	};
	const diagnosticoComercial = await getCatalogCommercialReadiness({ db, organizacaoId });

	return {
		data: { agente: parsedAgent, conhecimento: knowledge, diagnosticoComercial },
		message: "Agente de IA carregado com sucesso.",
	};
}
export type TGetAiAgentOutput = Awaited<ReturnType<typeof getAiAgent>>;

async function updateAiAgent({
	input,
	organizacaoId,
	canChooseModel,
}: {
	input: TUpdateAiAgentInput;
	organizacaoId: string;
	/** Escolher modelo é da plataforma: a loja não vê preço de modelo e não troca o que roda (e quanto custa). */
	canChooseModel: boolean;
}) {
	const agent = await ensureOrganizationAgent(db, organizacaoId);
	const currentModelConfig = parseJsonbWithFallback(AiAgentModelConfigSchema, agent.modeloConfig);
	// Da loja vale só o que ela vê na tela (criatividade); os modelos ficam como estão.
	const modeloConfig = canChooseModel
		? input.agente.modeloConfig
		: {
				...input.agente.modeloConfig,
				modelo: currentModelConfig.modelo,
				modeloAssistencia: currentModelConfig.modeloAssistencia,
				modeloEconomico: currentModelConfig.modeloEconomico,
				maxTokensSaida: currentModelConfig.maxTokensSaida,
			};
	if (getUnsupportedAgentModelSelections(modeloConfig, currentModelConfig).length > 0) {
		throw new createHttpError.BadRequest("Escolha um dos modelos disponíveis para configurar o agente.");
	}

	const conhecimento = await resolveKnowledgeSubjects({ agenteId: agent.id, blocks: input.conhecimento });

	await db.transaction(async (tx) => {
		await tx
			.update(aiAgents)
			.set({
				nome: input.agente.nome,
				status: input.agente.status,
				instrucoes: input.agente.instrucoes,
				modeloConfig,
				capacidades: input.agente.capacidades,
				escopo: input.agente.escopo,
			})
			.where(and(eq(aiAgents.id, agent.id), eq(aiAgents.organizacaoId, organizacaoId)));

		await handleSimpleChildRowsProcessing({
			trx: tx,
			table: aiAgentKnowledge,
			entities: conhecimento,
			fatherEntityKey: "agenteId",
			fatherEntityId: agent.id,
			organizacaoId,
		});
	});

	return {
		data: { agenteId: agent.id },
		message: "Agente de IA atualizado com sucesso.",
	};
}
export type TUpdateAiAgentOutput = Awaited<ReturnType<typeof updateAiAgent>>;

/** Blocos classificados por save, no máximo: o resto fica sem assunto e entra no save seguinte. */
const MAX_SUBJECT_CLASSIFICATIONS_PER_SAVE = 20;

/**
 * Assunto de cada bloco antes de gravar: só vai ao Jev o que é novo, mudou de texto ou nunca foi
 * classificado (`resolveKnowledgeSubjectDecisions`). As chamadas correm em paralelo, cada uma com
 * tempo máximo; uma falha deixa o bloco sem assunto, nunca impede o save.
 */
async function resolveKnowledgeSubjects({ agenteId, blocks }: { agenteId: string; blocks: TUpdateAiAgentInput["conhecimento"] }) {
	const stored = await db.query.aiAgentKnowledge.findMany({
		where: eq(aiAgentKnowledge.agenteId, agenteId),
		columns: { id: true, titulo: true, conteudo: true, assunto: true, assuntoOrigem: true },
	});
	const decisions = resolveKnowledgeSubjectDecisions(blocks, stored);

	let budget = MAX_SUBJECT_CLASSIFICATIONS_PER_SAVE;
	return Promise.all(
		blocks.map(async (block, index) => {
			const decision = decisions[index];
			if (decision.acao === "MANTER") return { ...block, assunto: decision.assunto, assuntoOrigem: decision.assuntoOrigem };
			if (budget <= 0) return { ...block, assunto: null, assuntoOrigem: null };
			budget -= 1;
			const assunto = await classifyKnowledgeSubject(block);
			return { ...block, assunto, assuntoOrigem: assunto ? ("IA" as const) : null };
		}),
	);
}

// ============================================================================
// HANDLERS
// ============================================================================

/**
 * Recurso gateado pela capability de plano `iaAtendimento.acesso` — a mesma que os webhooks
 * checam antes de executar o agente. Sem ela, configurar não teria efeito.
 */
function requireAiAgentAccess(session: Awaited<ReturnType<typeof getCurrentSessionUncached>>) {
	if (!session?.membership) throw new createHttpError.Unauthorized("Sessão não encontrada.");
	if (!session.membership.organizacao.configuracao?.recursos?.iaAtendimento?.acesso) {
		throw new createHttpError.Forbidden("O recurso de atendimento com IA não está disponível no plano da sua organização.");
	}
	return session.membership;
}

async function getAiAgentRoute(_request: NextRequest) {
	const session = await getCurrentSessionUncached();
	const membership = requireAiAgentAccess(session);
	if (!membership.permissoes.empresa.visualizar) throw new createHttpError.Forbidden("Você não tem permissão para visualizar o agente de IA.");

	const result = await getAiAgent({ organizacaoId: membership.organizacao.id });
	return NextResponse.json(result);
}

async function updateAiAgentRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	const membership = requireAiAgentAccess(session);
	if (!membership.permissoes.empresa.editar) throw new createHttpError.Forbidden("Você não tem permissão para editar o agente de IA.");

	const input = UpdateAiAgentInputSchema.parse(await request.json());
	const result = await updateAiAgent({ input, organizacaoId: membership.organizacao.id, canChooseModel: session?.user.admin === true });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getAiAgentRoute });
export const PUT = appApiHandler({ PUT: updateAiAgentRoute });
