import assert from "node:assert/strict";
import test from "node:test";
import {
	describeWhatsappDisconnection,
	parseWhatsappAccountHealthWebhook,
	pickWhatsappDisconnection,
	resolveNextWhatsappPhoneHealth,
} from "./connection-health-policy";

const NOW = new Date("2026-09-28T12:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const disconnection = (receivedAt: Date) => ({
	evento: "PARTNER_REMOVED",
	motivo: "PRIMARY_INACTIVITY",
	iniciadoPor: "SYSTEM",
	recebidoEm: receivedAt.toISOString(),
});

test("stress: every access failure (SEM_PERMISSAO, TOKEN_INVALIDO) is explained", () => {
	const desconexao = disconnection(new Date(NOW.getTime() - HOUR));
	for (const motivo of ["SEM_PERMISSAO", "TOKEN_INVALIDO"]) {
		const next = resolveNextWhatsappPhoneHealth({ current: null, check: { status: "FALHA", motivo, mensagem: "x" }, now: NOW, desconexao });
		assert.equal(next?.saude.mensagem, describeWhatsappDisconnection(desconexao));
		assert.equal(next?.saude.motivo, motivo);
	}
});

test("stress: the 2-day window is measured from when the current failure started", () => {
	const check = { status: "FALHA" as const, motivo: "SEM_ACESSO", mensagem: "sem acesso" };
	const inside = disconnection(new Date(NOW.getTime() - 47 * HOUR));
	const outside = disconnection(new Date(NOW.getTime() - 49 * HOUR));
	assert.equal(resolveNextWhatsappPhoneHealth({ current: null, check, now: NOW, desconexao: inside })?.saude.mensagem, describeWhatsappDisconnection(inside));
	assert.equal(resolveNextWhatsappPhoneHealth({ current: null, check, now: NOW, desconexao: outside })?.saude.mensagem, "sem acesso");

	// Failing for 5 days; the webhook arrived 1 day after the failure began: it belongs to this failure.
	const failing = resolveNextWhatsappPhoneHealth({ current: null, check, now: new Date(NOW.getTime() - 5 * DAY) });
	assert.ok(failing);
	const late = disconnection(new Date(NOW.getTime() - 4 * DAY));
	assert.equal(resolveNextWhatsappPhoneHealth({ current: failing.saude, check, now: NOW, desconexao: late })?.saude.mensagem, describeWhatsappDisconnection(late));
	// Received 3 days before that failure began: another story.
	const older = disconnection(new Date(NOW.getTime() - 8 * DAY));
	assert.equal(resolveNextWhatsappPhoneHealth({ current: failing.saude, check, now: NOW, desconexao: older })?.saude.mensagem, "sem acesso");
});

test("stress: indeterminate checks still write nothing, with or without a disconnection", () => {
	const desconexao = disconnection(NOW);
	assert.equal(resolveNextWhatsappPhoneHealth({ current: null, check: { status: "INDETERMINADO", mensagem: "rate limit" }, now: NOW, desconexao }), null);
});

test("stress: parser tolerates partial and malformed partner payloads", () => {
	const body = {
		entry: [
			{ changes: [{ field: "account_update", value: { event: "PARTNER_REMOVED", waba_info: { waba_id: "W1" } } }] },
			{ id: "E2", changes: [{ field: "account_update", value: { event: "PARTNER_REMOVED", waba_info: { waba_id: "" } } }] },
			{ id: "E3", changes: [{ field: "account_update", value: { event: "PARTNER_REMOVED", disconnection_info: { reason: 42, initiated_by: null } } }] },
			{ changes: [{ field: "account_update", value: { event: "PARTNER_REMOVED" } }] },
		],
	};
	const events = parseWhatsappAccountHealthWebhook(body);
	assert.deepEqual(
		events.map((event) => [event.whatsappBusinessAccountId, event.motivoDesconexao, event.desconexaoIniciadaPor]),
		[
			["W1", null, null],
			["E2", null, null],
			["E3", null, null],
		],
	);
});

test("stress: picking a disconnection", () => {
	assert.equal(pickWhatsappDisconnection([], NOW), null);
	const events = parseWhatsappAccountHealthWebhook({
		entry: [
			{
				id: "P",
				changes: [
					{ field: "account_update", value: { event: "PARTNER_REMOVED", waba_info: { waba_id: "W" }, disconnection_info: { reason: "A", initiated_by: "USER" } } },
					{ field: "phone_number_quality_update", value: { event: "FLAGGED" } },
					{ field: "account_update", value: { event: "PARTNER_REMOVED", waba_info: { waba_id: "W" }, disconnection_info: { reason: "B", initiated_by: "SYSTEM" } } },
					{ field: "account_update", value: { event: "PARTNER_APP_UNINSTALLED", waba_info: { waba_id: "W" } } },
				],
			},
		],
	});
	const picked = pickWhatsappDisconnection(events, NOW);
	assert.equal(picked?.motivo, "B");
	assert.equal(picked?.iniciadoPor, "SYSTEM");
	assert.equal(picked?.recebidoEm, NOW.toISOString());
});
