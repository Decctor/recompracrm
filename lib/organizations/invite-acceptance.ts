/**
 * O que fazer quando alguém abre o link de um convite (`GET /auth/invites/accept`). Puro, testado
 * por `npm run test:invite-acceptance`.
 *
 * O link do convite vira a "porta de entrada" de quem o recebeu: a pessoa volta a ele dias depois
 * para entrar, ou o WhatsApp abre o mesmo link duas vezes. Um convite já usado, ou de quem já é
 * membro, não é erro: leva ao painel quando a sessão é da própria pessoa e ao login quando não é.
 * Um link usado nunca cria sessão de novo: depois do primeiro uso ele deixa de provar identidade.
 */

export const INVITE_ERROR_REASONS = ["INVALIDO", "EXPIRADO", "ACESSO_ATIVO", "FALHA"] as const;
export type TInviteErrorReason = (typeof INVITE_ERROR_REASONS)[number];

export type TInvitationAcceptanceDecision =
	/** Primeiro uso: cria usuário e vínculo se faltarem, marca o convite e abre a sessão. */
	| { tipo: "ACEITAR"; jaMembro: boolean }
	/** A sessão aberta já é da pessoa convidada e ela já é membro: segue para o painel. */
	| { tipo: "PAINEL" }
	| { tipo: "ERRO"; motivo: TInviteErrorReason };

export function resolveInvitationAcceptance({
	invitation,
	now,
	invitedUserId,
	invitedUserIsMember,
	sessionUserId,
}: {
	invitation: { dataEfetivacao: Date | null; dataExpiracao: Date } | null;
	now: Date;
	/** O usuário com o e-mail do convite, se já existe. */
	invitedUserId: string | null;
	/** Esse usuário já é membro da organização do convite. */
	invitedUserIsMember: boolean;
	sessionUserId: string | null;
}): TInvitationAcceptanceDecision {
	if (!invitation) return { tipo: "ERRO", motivo: "INVALIDO" };

	const sessionIsInvitedUser = sessionUserId !== null && invitedUserId !== null && sessionUserId === invitedUserId;
	const used = invitation.dataEfetivacao !== null;
	const expired = now.getTime() > invitation.dataExpiracao.getTime();

	// Usado, ou vencido de quem já entrou por outro caminho: o acesso existe, falta só entrar.
	if (used || (expired && invitedUserIsMember)) {
		return sessionIsInvitedUser && invitedUserIsMember ? { tipo: "PAINEL" } : { tipo: "ERRO", motivo: "ACESSO_ATIVO" };
	}
	if (expired) return { tipo: "ERRO", motivo: "EXPIRADO" };
	return { tipo: "ACEITAR", jaMembro: invitedUserIsMember };
}

export function parseInviteErrorReason(value: string | null | undefined): TInviteErrorReason | null {
	return INVITE_ERROR_REASONS.find((reason) => reason === value) ?? null;
}
