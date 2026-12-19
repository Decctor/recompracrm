import {
	createSession,
	deleteSessionTokenCookie,
	generateSessionToken,
	getCurrentSessionUncached,
	setSetSessionCookie,
} from "@/lib/authentication/session";
import { createEmailMatchCondition } from "@/lib/authentication/email";
import { formatAsSlug, normalizeEmail } from "@/lib/formatting";
import { resolveInvitationAcceptance, type TInviteErrorReason } from "@/lib/organizations/invite-acceptance";
import { generateOperatorPassword } from "@/lib/sellers/operator-access/password-generator";
import { db } from "@/services/drizzle";
import { organizationMembers, organizationMembershipInvitations, sellers, users } from "@/services/drizzle/schema";
import dayjs from "dayjs";
import { and, eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

function buildInviteErrorRedirect(request: NextRequest, motivo: TInviteErrorReason) {
	const url = new URL(request.url);
	url.pathname = "/auth/invites/error";
	url.search = `?motivo=${motivo}`;
	return NextResponse.redirect(url);
}

export async function GET(request: NextRequest) {
	const searchParams = request.nextUrl.searchParams;
	const invitationId = searchParams.get("invitationId");

	if (!invitationId || typeof invitationId !== "string") {
		return buildInviteErrorRedirect(request, "INVALIDO");
	}

	console.log("[INFO] [INVITE ACCEPT] Invitation ID:", invitationId);
	const invitation = await db.query.organizationMembershipInvitations.findFirst({
		where: (fields, { eq }) => eq(fields.id, invitationId),
	});

	const invitedEmail = invitation ? normalizeEmail(invitation.email) : null;
	const existingUser = invitedEmail
		? await db.query.users.findFirst({
				where: (fields) => createEmailMatchCondition(fields.email, invitedEmail),
				columns: { id: true },
			})
		: null;
	const existingMembership =
		invitation && existingUser
			? await db.query.organizationMembers.findFirst({
					where: (fields, { and, eq }) => and(eq(fields.usuarioId, existingUser.id), eq(fields.organizacaoId, invitation.organizacaoId)),
					columns: { id: true },
				})
			: null;
	const currentSession = await getCurrentSessionUncached();

	const now = dayjs();
	const decision = resolveInvitationAcceptance({
		invitation: invitation ?? null,
		now: now.toDate(),
		invitedUserId: existingUser?.id ?? null,
		invitedUserIsMember: !!existingMembership,
		sessionUserId: currentSession?.user.id ?? null,
	});
	if (decision.tipo === "PAINEL") return NextResponse.redirect(new URL("/dashboard", request.url));
	if (decision.tipo === "ERRO") return buildInviteErrorRedirect(request, decision.motivo);
	if (!invitation || !invitedEmail) return buildInviteErrorRedirect(request, "INVALIDO");

	let invitedUserId: string | null = existingUser?.id ?? null;
	if (!invitedUserId) {
		const insertedUserResponse = await db
			.insert(users)
			.values({
				admin: false,
				nome: invitation.nome,
				email: invitedEmail,
				telefone: invitation.telefone ?? "",
				usuario: formatAsSlug(invitation.nome),
				senha: "",
			})
			.returning({ id: users.id });
		invitedUserId = insertedUserResponse[0]?.id ?? null;
		if (!invitedUserId) {
			return buildInviteErrorRedirect(request, "FALHA");
		}
	}

	// Já membro (entrou por outro convite ou foi adicionado direto): o convite só é marcado como usado
	// e a sessão é aberta; vínculo, vendedor e permissões que ele já tem ficam como estão.
	if (decision.jaMembro) {
		await db
			.update(organizationMembershipInvitations)
			.set({ dataEfetivacao: now.toDate() })
			.where(eq(organizationMembershipInvitations.id, invitation.id));
		return startInvitedUserSession(request, invitedUserId);
	}

	console.log("[INFO] [INVITE ACCEPT] Creating membership for user ID:", invitedUserId);
	await db.insert(organizationMembers).values({
		usuarioId: invitedUserId,
		organizacaoId: invitation.organizacaoId,
		permissoes: invitation.permissoes,
	});

	await db
		.update(organizationMembershipInvitations)
		.set({ dataEfetivacao: now.toDate() })
		.where(eq(organizationMembershipInvitations.id, invitation.id));

	// Handling seller attribution
	if (invitation.vendedorAplicavel) {
		if (invitation.vendedorId) {
			await db
				.update(organizationMembers)
				.set({ usuarioVendedorId: invitation.vendedorId })
				.where(and(eq(organizationMembers.usuarioId, invitedUserId), eq(organizationMembers.organizacaoId, invitation.organizacaoId)));
		} else {
			// Sorteada, nunca a posição na equipe: a sequência (00001, 00002…) se adivinhava.
			const newSellerOperatorPassword = await generateOperatorPassword({ organizacaoId: invitation.organizacaoId });
			await db.insert(sellers).values({
				organizacaoId: invitation.organizacaoId,
				nome: invitation.nome,
				identificador: invitation.nome,
				senhaOperador: newSellerOperatorPassword,
			});
		}
	}
	// Checking for possible permission "resultados.escopo" ajustments
	if (invitation.permissoes.resultados.escopo && invitation.permissoes.resultados.escopo.length === 0) {
		// In cases where scope was defined as an empty array, that means the user has access only to him self, so we should use his ids as the solo item

		await db
			.update(organizationMembers)
			.set({ permissoes: { ...invitation.permissoes, resultados: { ...invitation.permissoes.resultados, escopo: [invitedUserId] } } })
			.where(and(eq(organizationMembers.usuarioId, invitedUserId), eq(organizationMembers.organizacaoId, invitation.organizacaoId)));
	}
	return startInvitedUserSession(request, invitedUserId);
}

async function startInvitedUserSession(request: NextRequest, userId: string) {
	await deleteSessionTokenCookie();
	const sessionToken = await generateSessionToken();
	const session = await createSession({
		token: sessionToken,
		userId,
	});
	try {
		setSetSessionCookie({
			token: sessionToken,
			expiresAt: session.dataExpiracao,
		});
	} catch (error) {
		console.log("[ERROR] [INVITE ACCEPT] Error setting session cookie", error);
		return buildInviteErrorRedirect(request, "FALHA");
	}

	return redirect("/dashboard");
}
