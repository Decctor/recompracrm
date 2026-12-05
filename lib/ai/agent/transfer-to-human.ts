import {
	HANDOFF_LAST_RESPONSIBLE_WINDOW_DAYS,
	type THandoffRoutingConfig,
	type THandoffRoutingCriterion,
	resolveHandoffRecipient,
} from "@/lib/ai/agent/handoff-routing";
import { loadTriageConversationWindow } from "@/lib/ai/triage/conversation-window";
import { classifyHandoffSubject } from "@/lib/ai/triage/subject-classification";
import { AI_HANDOFF_REASON_PREFIX } from "@/lib/chats/attendance-policy";
import { releaseChatAttendance, transferChatAttendance, updateChatAttendanceSummary } from "@/lib/chats/attendance-state";
import { notifyChatTransferRecipient } from "@/lib/chats/transfer-notification/notify";
import type { TAiAgentHandoffSubjectEnum, TChatAssignmentPriority, TChatAssignmentStatus } from "@/schemas/enums";
import type { DB, DBTransaction } from "@/services/drizzle";
import { chatAssignments, chats } from "@/services/drizzle/schema/chats";
import { organizationMembers } from "@/services/drizzle/schema/organizations";
import { users } from "@/services/drizzle/schema/users";
import { and, count, desc, eq, gte, inArray, isNotNull, like, max, notInArray, sql } from "drizzle-orm";

type TDb = DB | DBTransaction;

const CLOSED_ATTENDANCE_STATUSES: TChatAssignmentStatus[] = ["ENCERRADO", "CANCELADO"];

/**
 * Membros que podem receber transferências, com o que a distribuição precisa saber de cada um.
 * Exportada para a tela de configuração mostrar a mesma lista que o runtime usa.
 */
export async function getHandoffCandidates(db: TDb, organizacaoId: string) {
	const members = await db
		.select({ id: users.id, nome: users.nome })
		.from(organizationMembers)
		.innerJoin(users, eq(users.id, organizationMembers.usuarioId))
		.where(
			and(
				eq(organizationMembers.organizacaoId, organizacaoId),
				sql`${organizationMembers.permissoes}->'atendimentos'->>'receberTransferencias' = 'true'`,
			),
		);
	if (members.length === 0) return [];

	const ids = members.map((member) => member.id);
	const [openRows, lastHandoffRows] = await Promise.all([
		db
			.select({ usuarioId: chatAssignments.responsavelUsuarioId, total: count() })
			.from(chatAssignments)
			.where(
				and(
					eq(chatAssignments.organizacaoId, organizacaoId),
					eq(chatAssignments.responsavelTipo, "USUARIO"),
					inArray(chatAssignments.responsavelUsuarioId, ids),
					notInArray(chatAssignments.status, CLOSED_ATTENDANCE_STATUSES),
				),
			)
			.groupBy(chatAssignments.responsavelUsuarioId),
		// Aproximação deliberada, sem tabela nova: o atendimento guarda só a última transferência, então
		// uma transferência manual posterior apaga o rastro desta. O efeito é a pessoa parecer "há mais
		// tempo sem receber" e voltar antes na vez — nunca ficar de fora do rodízio.
		db
			.select({ usuarioId: chatAssignments.transferidoParaUsuarioId, ultima: max(chatAssignments.dataAtribuicao) })
			.from(chatAssignments)
			.where(
				and(
					eq(chatAssignments.organizacaoId, organizacaoId),
					inArray(chatAssignments.transferidoParaUsuarioId, ids),
					like(chatAssignments.transferenciaMotivo, `${AI_HANDOFF_REASON_PREFIX}%`),
				),
			)
			.groupBy(chatAssignments.transferidoParaUsuarioId),
	]);

	const openByUser = new Map(openRows.map((row) => [row.usuarioId, row.total]));
	const lastHandoffByUser = new Map(lastHandoffRows.map((row) => [row.usuarioId, row.ultima]));
	return members.map((member) => ({
		...member,
		atendimentosAbertos: openByUser.get(member.id) ?? 0,
		ultimaTransferenciaIa: lastHandoffByUser.get(member.id) ?? null,
	}));
}

/** Quem atendeu este chat por último, dentro da janela. */
async function getLastResponsibleUserId(db: TDb, input: { organizacaoId: string; chatId: string; now: Date }) {
	const since = new Date(input.now.getTime() - HANDOFF_LAST_RESPONSIBLE_WINDOW_DAYS * 24 * 60 * 60 * 1000);
	const [row] = await db
		.select({ usuarioId: chatAssignments.responsavelUsuarioId })
		.from(chatAssignments)
		.where(
			and(
				eq(chatAssignments.organizacaoId, input.organizacaoId),
				eq(chatAssignments.chatId, input.chatId),
				eq(chatAssignments.responsavelTipo, "USUARIO"),
				isNotNull(chatAssignments.responsavelUsuarioId),
				gte(chatAssignments.dataAtribuicao, since),
			),
		)
		.orderBy(desc(chatAssignments.dataAtribuicao))
		.limit(1);
	return row?.usuarioId ?? null;
}

export type TTransferChatToHumanResult = {
	atendimentoId?: string;
	/** `null` quando a conversa foi para a fila da equipe, sem responsável. */
	usuarioDestinoNome: string | null;
	criterio: THandoffRoutingCriterion | "FILA";
};

/**
 * Handoff da IA para um humano.
 *
 * Escolhe o destino por `resolveHandoffRecipient` (lista da organização, regras por assunto, pedido
 * por nome, último responsável) e transfere pela camada canônica (`transferChatAttendance`),
 * notificando o destinatário por template do WhatsApp (`notifyChatTransferRecipient`, o mesmo das
 * transferências manuais). Sem ninguém para receber, a conversa vai para a fila da equipe
 * (`releaseChatAttendance`) — antes isso era um erro e o cliente ficava sem resposta.
 *
 * O motivo entra prefixado com `HUMAN_HANDOFF:` nos dois casos: é como o hub identifica um episódio
 * encerrado pela IA, e o que impede a IA de reassumir a conversa que ela mesma passou adiante.
 */
export async function transferChatToHuman({
	db,
	organizacaoId,
	chatId,
	motivo,
	resumoConversa,
	transferencia,
	assunto = null,
	pessoaSolicitada = null,
	prioridade = null,
}: {
	db: TDb;
	organizacaoId: string;
	chatId: string;
	motivo: string;
	resumoConversa: string;
	transferencia: THandoffRoutingConfig;
	assunto?: TAiAgentHandoffSubjectEnum | null;
	/** Nome de alguém da equipe que o cliente pediu, como ele escreveu. */
	pessoaSolicitada?: string | null;
	/** null mantém a prioridade que o atendimento já tinha (ex.: definida por um humano). */
	prioridade?: TChatAssignmentPriority | null;
}): Promise<TTransferChatToHumanResult> {
	const chat = await db.query.chats.findFirst({
		where: and(eq(chats.id, chatId), eq(chats.organizacaoId, organizacaoId)),
		columns: { id: true },
	});
	if (!chat) throw new Error("Chat não encontrado.");

	const now = new Date();
	const [candidatos, ultimoResponsavelId] = await Promise.all([
		getHandoffCandidates(db, organizacaoId),
		transferencia.preferirUltimoResponsavel ? getLastResponsibleUserId(db, { organizacaoId, chatId, now }) : Promise.resolve(null),
	]);
	const decision = resolveHandoffRecipient({ config: transferencia, candidatos, assunto, pessoaSolicitada, ultimoResponsavelId });

	const summary = `[TRANSFERÊNCIA IA]\nMotivo: ${motivo}${prioridade ? `\nPrioridade: ${prioridade}` : ""}\n\nResumo da conversa:\n${resumoConversa}`;
	const reason = `${AI_HANDOFF_REASON_PREFIX} ${motivo}`;

	if (decision.usuarioId === null) {
		const attendance = await releaseChatAttendance(db, { organizacaoId, chatId, motivo: reason, resultado: "HUMAN_HANDOFF", prioridade, now });
		await updateChatAttendanceSummary(db, { organizacaoId, chatId, resumo: summary });
		await recordHandoffSubject(db, { organizacaoId, chatId, atendimentoId: attendance?.id, motivo, resumoConversa });
		return { atendimentoId: attendance?.id, usuarioDestinoNome: null, criterio: "FILA" };
	}

	const target = candidatos.find((candidato) => candidato.id === decision.usuarioId);
	const attendance = await transferChatAttendance(db, {
		organizacaoId,
		chatId,
		usuarioDestinoId: decision.usuarioId,
		motivo: reason,
		prioridade,
		// As estatísticas contam `resultado = 'HUMAN_HANDOFF'`; o ticket segue ativo com o humano e o
		// resultado vale quando ele fechar.
		resultado: "HUMAN_HANDOFF",
		now,
	});
	// Depois da transferência, que garante o ticket: `updateChatAttendanceSummary` não abre ticket
	// e devolve `null` sem ele, e o resumo do handoff é justamente o que o humano precisa ler.
	await updateChatAttendanceSummary(db, { organizacaoId, chatId, resumo: summary });
	await recordHandoffSubject(db, { organizacaoId, chatId, atendimentoId: attendance?.id, motivo, resumoConversa });

	await notifyChatTransferRecipient({
		db,
		organizacaoId,
		chatId,
		usuarioDestinoId: decision.usuarioId,
		transferidoPor: null,
		motivo,
		detalhes: summary,
	});

	return { atendimentoId: attendance?.id, usuarioDestinoNome: target?.nome ?? null, criterio: decision.criterio };
}

/** Acima disso, a transferência conta como "ele não sabia" nas sugestões da página do agente. */
const HANDOFF_MISSING_INFORMATION_MIN_PROBABILITY = 0.7;

/**
 * Assunto da conversa transferida, no catálogo do conhecimento, e se o agente passou adiante por
 * não ter a informação. Lê as últimas mensagens junto com o motivo e o resumo do agente: a
 * transferência da triagem não tem resumo que diga o assunto. Nunca lança nem impede a
 * transferência — sem classificação, o atendimento fica sem assunto.
 */
async function recordHandoffSubject(
	db: TDb,
	input: { organizacaoId: string; chatId: string; atendimentoId: string | undefined; motivo: string; resumoConversa: string },
) {
	if (!input.atendimentoId) return;
	try {
		const mensagens = await loadTriageConversationWindow(db, { organizacaoId: input.organizacaoId, chatId: input.chatId });
		const classification = await classifyHandoffSubject({ mensagens, motivo: input.motivo, resumo: input.resumoConversa });
		if (!classification) return;
		await db
			.update(chatAssignments)
			.set({
				assunto: classification.assunto,
				faltouInformacao: classification.faltouInformacao >= HANDOFF_MISSING_INFORMATION_MIN_PROBABILITY,
			})
			.where(and(eq(chatAssignments.id, input.atendimentoId), eq(chatAssignments.organizacaoId, input.organizacaoId)));
	} catch (error) {
		console.error("[AI_HANDOFF] Falha ao gravar o assunto da transferência:", error);
	}
}
