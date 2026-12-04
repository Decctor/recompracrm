import { getHandoffCandidates } from "@/lib/ai/agent/transfer-to-human";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { db } from "@/services/drizzle";
import { organizationMembers } from "@/services/drizzle/schema/organizations";
import { users } from "@/services/drizzle/schema/users";
import { asc, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";

// ============================================================================
// SERVICE
// ============================================================================

/**
 * Equipe da organização para a configuração "para quem o agente transfere".
 *
 * Vem todo mundo, não só quem pode receber: a tela mostra quem não tem a permissão para explicar
 * por que a pessoa não aparece como opção. `podeReceber` e `atendimentosAbertos` saem de
 * `getHandoffCandidates`, a mesma leitura que o runtime usa ao transferir.
 */
async function getAiAgentHandoffRecipients({ organizacaoId }: { organizacaoId: string }) {
	const [members, candidates] = await Promise.all([
		db
			.select({ id: users.id, nome: users.nome, avatarUrl: users.avatarUrl })
			.from(organizationMembers)
			.innerJoin(users, eq(users.id, organizationMembers.usuarioId))
			.where(eq(organizationMembers.organizacaoId, organizacaoId))
			.orderBy(asc(users.nome)),
		getHandoffCandidates(db, organizacaoId),
	]);

	const candidateById = new Map(candidates.map((candidate) => [candidate.id, candidate]));
	const usuarios = members.map((member) => {
		const candidate = candidateById.get(member.id);
		return {
			id: member.id,
			nome: member.nome,
			avatarUrl: member.avatarUrl,
			podeReceber: !!candidate,
			atendimentosAbertos: candidate?.atendimentosAbertos ?? 0,
		};
	});

	return { data: { usuarios }, message: "Equipe carregada com sucesso." };
}
export type TGetAiAgentHandoffRecipientsOutput = Awaited<ReturnType<typeof getAiAgentHandoffRecipients>>;

// ============================================================================
// HANDLER
// ============================================================================

async function getAiAgentHandoffRecipientsRoute(_request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Sessão não encontrada.");
	// Mesmo portão do GET do agente: recurso do plano + visualizar a empresa.
	if (!session.membership.organizacao.configuracao?.recursos?.iaAtendimento?.acesso) {
		throw new createHttpError.Forbidden("O recurso de atendimento com IA não está disponível no plano da sua organização.");
	}
	if (!session.membership.permissoes.empresa.visualizar) throw new createHttpError.Forbidden("Você não tem permissão para visualizar o agente de IA.");

	const result = await getAiAgentHandoffRecipients({ organizacaoId: session.membership.organizacao.id });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getAiAgentHandoffRecipientsRoute });
