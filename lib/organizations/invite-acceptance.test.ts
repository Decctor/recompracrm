import assert from "node:assert/strict";
import test from "node:test";
import { parseInviteErrorReason, resolveInvitationAcceptance } from "./invite-acceptance";
import { formatOrganizationInviteExpiration } from "./invite-template";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const VALID = { dataEfetivacao: null, dataExpiracao: new Date("2026-12-19T12:00:00.000Z") };
const EXPIRED = { dataEfetivacao: null, dataExpiracao: new Date("2026-12-17T12:00:00.000Z") };
const USED = { dataEfetivacao: new Date("2026-12-10T12:00:00.000Z"), dataExpiracao: new Date("2026-12-11T12:00:00.000Z") };

test("convite inexistente é inválido", () => {
	assert.deepEqual(resolveInvitationAcceptance({ invitation: null, now: NOW, invitedUserId: null, invitedUserIsMember: false, sessionUserId: null }), {
		tipo: "ERRO",
		motivo: "INVALIDO",
	});
});

test("primeiro uso aceita, inclusive de quem já é membro", () => {
	assert.deepEqual(
		resolveInvitationAcceptance({ invitation: VALID, now: NOW, invitedUserId: null, invitedUserIsMember: false, sessionUserId: null }),
		{
			tipo: "ACEITAR",
			jaMembro: false,
		},
	);
	assert.deepEqual(resolveInvitationAcceptance({ invitation: VALID, now: NOW, invitedUserId: "u1", invitedUserIsMember: true, sessionUserId: null }), {
		tipo: "ACEITAR",
		jaMembro: true,
	});
});

test("convite usado: painel se a sessão é da pessoa, senão o login, nunca uma sessão nova", () => {
	assert.deepEqual(resolveInvitationAcceptance({ invitation: USED, now: NOW, invitedUserId: "u1", invitedUserIsMember: true, sessionUserId: "u1" }), {
		tipo: "PAINEL",
	});
	assert.deepEqual(resolveInvitationAcceptance({ invitation: USED, now: NOW, invitedUserId: "u1", invitedUserIsMember: true, sessionUserId: null }), {
		tipo: "ERRO",
		motivo: "ACESSO_ATIVO",
	});
	assert.deepEqual(
		resolveInvitationAcceptance({ invitation: USED, now: NOW, invitedUserId: "u1", invitedUserIsMember: true, sessionUserId: "outro" }),
		{
			tipo: "ERRO",
			motivo: "ACESSO_ATIVO",
		},
	);
	// Removido da equipe depois de aceitar: o link usado não devolve o acesso.
	assert.deepEqual(resolveInvitationAcceptance({ invitation: USED, now: NOW, invitedUserId: "u1", invitedUserIsMember: false, sessionUserId: "u1" }), {
		tipo: "ERRO",
		motivo: "ACESSO_ATIVO",
	});
});

test("vencido: expirado para quem não entrou; acesso ativo para quem já é membro", () => {
	assert.deepEqual(
		resolveInvitationAcceptance({ invitation: EXPIRED, now: NOW, invitedUserId: null, invitedUserIsMember: false, sessionUserId: null }),
		{
			tipo: "ERRO",
			motivo: "EXPIRADO",
		},
	);
	assert.deepEqual(
		resolveInvitationAcceptance({ invitation: EXPIRED, now: NOW, invitedUserId: "u1", invitedUserIsMember: true, sessionUserId: "u1" }),
		{
			tipo: "PAINEL",
		},
	);
	assert.deepEqual(
		resolveInvitationAcceptance({ invitation: EXPIRED, now: NOW, invitedUserId: "u1", invitedUserIsMember: true, sessionUserId: null }),
		{
			tipo: "ERRO",
			motivo: "ACESSO_ATIVO",
		},
	);
});

test("motivo da página de erro: só os conhecidos", () => {
	assert.equal(parseInviteErrorReason("EXPIRADO"), "EXPIRADO");
	assert.equal(parseInviteErrorReason("qualquer"), null);
	assert.equal(parseInviteErrorReason(null), null);
});

test("o prazo do convite fecha em dias quando é múltiplo de 24 horas", () => {
	assert.equal(formatOrganizationInviteExpiration(72), "3 dias");
	assert.equal(formatOrganizationInviteExpiration(24), "1 dia");
	assert.equal(formatOrganizationInviteExpiration(36), "36 horas");
	assert.equal(formatOrganizationInviteExpiration(1), "1 hora");
});
