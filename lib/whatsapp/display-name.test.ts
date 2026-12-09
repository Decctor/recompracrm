import assert from "node:assert/strict";
import test from "node:test";

import {
	applyWhatsappDisplayNameDecision,
	buildWhatsappDisplayNameRequest,
	isSameWhatsappNumber,
	mapMetaPhoneNameFields,
	markWhatsappDisplayNameConcluded,
	parseWhatsappDisplayNameWebhook,
	resolveWhatsappDisplayNameView,
	type TMetaPhoneNameState,
	validateWhatsappDisplayName,
} from "./display-name";

const NOW = new Date("2026-12-09T15:00:00.000Z");
const NO_META: TMetaPhoneNameState = { verifiedName: "Loja Pinheiro", nameStatus: "APPROVED", newDisplayName: null, newNameStatus: null };

function daysAgo(days: number) {
	return new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000);
}

test("sem pedido: mostra o nome em vigor e deixa pedir", () => {
	const view = resolveWhatsappDisplayNameView({ fallbackName: "Outro", meta: NO_META, pedido: null, now: NOW });
	assert.equal(view.atual, "Loja Pinheiro");
	assert.equal(view.pedido, null);
	assert.equal(view.podePedir, true);
});

test("a Meta manda no estado: em revisão bloqueia outro pedido", () => {
	const pedido = buildWhatsappDisplayNameRequest({ nome: "Pinheiro Materiais", autorId: "u1", now: daysAgo(1) });
	const view = resolveWhatsappDisplayNameView({
		fallbackName: "Loja Pinheiro",
		meta: { ...NO_META, newDisplayName: "Pinheiro Materiais", newNameStatus: "PENDING_REVIEW" },
		pedido,
		now: NOW,
	});
	assert.equal(view.pedido?.etapa, "EM_ANALISE");
	assert.equal(view.pedido?.solicitadoEm, pedido.solicitadoEm);
	assert.equal(view.podePedir, false);
});

test("aprovado: prazo de 14 dias a partir da decisão para registrar de novo", () => {
	const pedido = applyWhatsappDisplayNameDecision({
		pedido: buildWhatsappDisplayNameRequest({ nome: "Pinheiro Materiais", autorId: "u1", now: daysAgo(5) }),
		event: { whatsappBusinessAccountId: "w", numero: "1", decisao: "APROVADO", nomeSolicitado: "Pinheiro Materiais", motivoRecusa: null },
		now: daysAgo(3),
	});
	const view = resolveWhatsappDisplayNameView({
		fallbackName: "Loja Pinheiro",
		meta: { ...NO_META, newDisplayName: "Pinheiro Materiais", newNameStatus: "APPROVED" },
		pedido,
		now: NOW,
	});
	assert.equal(view.pedido?.etapa, "APROVADO");
	assert.equal(view.pedido?.prazoRegistro, new Date(daysAgo(3).getTime() + 14 * 86_400_000).toISOString());
	assert.equal(view.podePedir, false);
});

test("aprovado há mais de 14 dias sem registro: expirou", () => {
	const pedido = applyWhatsappDisplayNameDecision({
		pedido: buildWhatsappDisplayNameRequest({ nome: "Pinheiro Materiais", autorId: "u1", now: daysAgo(20) }),
		event: { whatsappBusinessAccountId: "w", numero: "1", decisao: "APROVADO", nomeSolicitado: null, motivoRecusa: null },
		now: daysAgo(15),
	});
	const view = resolveWhatsappDisplayNameView({ fallbackName: "x", meta: NO_META, pedido, now: NOW });
	assert.equal(view.pedido?.etapa, "EXPIRADO");
	assert.equal(view.podePedir, true);
});

test("recusado traz o motivo do webhook", () => {
	const pedido = applyWhatsappDisplayNameDecision({
		pedido: buildWhatsappDisplayNameRequest({ nome: "PINHEIRO", autorId: "u1", now: daysAgo(2) }),
		event: { whatsappBusinessAccountId: "w", numero: "1", decisao: "RECUSADO", nomeSolicitado: "PINHEIRO", motivoRecusa: "INVALID_FORMAT" },
		now: daysAgo(1),
	});
	const view = resolveWhatsappDisplayNameView({
		fallbackName: "x",
		meta: { ...NO_META, newDisplayName: "PINHEIRO", newNameStatus: "DECLINED" },
		pedido,
		now: NOW,
	});
	assert.equal(view.pedido?.etapa, "RECUSADO");
	assert.equal(view.pedido?.motivoRecusa, "INVALID_FORMAT");
	assert.equal(view.podePedir, true);
});

test("pedido feito fora do RecompraCRM aparece pelo estado da Meta, sem datas", () => {
	const view = resolveWhatsappDisplayNameView({
		fallbackName: "x",
		meta: { ...NO_META, newDisplayName: "Pinheiro Centro", newNameStatus: "PENDING_REVIEW" },
		pedido: null,
		now: NOW,
	});
	assert.equal(view.pedido?.nome, "Pinheiro Centro");
	assert.equal(view.pedido?.etapa, "EM_ANALISE");
	assert.equal(view.pedido?.solicitadoEm, null);
});

test("concluído fica visível por 30 dias e depois some", () => {
	const approved = applyWhatsappDisplayNameDecision({
		pedido: buildWhatsappDisplayNameRequest({ nome: "Pinheiro Materiais", autorId: "u1", now: daysAgo(10) }),
		event: { whatsappBusinessAccountId: "w", numero: "1", decisao: "APROVADO", nomeSolicitado: null, motivoRecusa: null },
		now: daysAgo(8),
	});
	const meta = { ...NO_META, verifiedName: "Pinheiro Materiais" };
	const recent = resolveWhatsappDisplayNameView({ fallbackName: "x", meta, pedido: markWhatsappDisplayNameConcluded(approved, daysAgo(7)), now: NOW });
	assert.equal(recent.pedido?.etapa, "CONCLUIDO");
	assert.equal(recent.podePedir, true);
	const old = resolveWhatsappDisplayNameView({ fallbackName: "x", meta, pedido: markWhatsappDisplayNameConcluded(approved, daysAgo(31)), now: NOW });
	assert.equal(old.pedido, null);
});

test("decisão de webhook para outro nome vira pedido novo sem autor", () => {
	const previous = buildWhatsappDisplayNameRequest({ nome: "Nome A", autorId: "u1", now: daysAgo(40) });
	const next = applyWhatsappDisplayNameDecision({
		pedido: previous,
		event: { whatsappBusinessAccountId: "w", numero: "1", decisao: "APROVADO", nomeSolicitado: "Nome B", motivoRecusa: null },
		now: NOW,
	});
	assert.equal(next.nome, "Nome B");
	assert.equal(next.autorId, null);
	assert.equal(next.decisao, "APROVADO");
});

test("adiado mantém o pedido em análise", () => {
	const pedido = applyWhatsappDisplayNameDecision({
		pedido: buildWhatsappDisplayNameRequest({ nome: "Nome A", autorId: "u1", now: daysAgo(1) }),
		event: { whatsappBusinessAccountId: "w", numero: "1", decisao: "ADIADO", nomeSolicitado: "Nome A", motivoRecusa: null },
		now: NOW,
	});
	const view = resolveWhatsappDisplayNameView({ fallbackName: "x", meta: NO_META, pedido, now: NOW });
	assert.equal(view.pedido?.etapa, "EM_ANALISE");
});

test("lê o webhook phone_number_name_update", () => {
	const events = parseWhatsappDisplayNameWebhook({
		entry: [
			{
				id: "waba-1",
				changes: [
					{
						field: "phone_number_name_update",
						value: { display_phone_number: "+55 34 99812-4410", decision: "REJECTED", requested_verified_name: "LOJA", rejection_reason: "INVALID_FORMAT" },
					},
					{ field: "phone_number_name_update", value: { display_phone_number: "1", decision: "SOMETHING_NEW" } },
					{ field: "messages", value: {} },
				],
			},
		],
	});
	assert.deepEqual(events, [
		{ whatsappBusinessAccountId: "waba-1", numero: "+55 34 99812-4410", decisao: "RECUSADO", nomeSolicitado: "LOJA", motivoRecusa: "INVALID_FORMAT" },
	]);
});

test("compara números com e sem DDI", () => {
	assert.equal(isSameWhatsappNumber("+55 34 99812-4410", "34998124410"), true);
	assert.equal(isSameWhatsappNumber("+55 34 99812-4410", "5534998124410"), true);
	assert.equal(isSameWhatsappNumber("+55 34 99812-4410", "34998124411"), false);
	assert.equal(isSameWhatsappNumber("4410", "34998124410"), false);
});

test("valida o nome antes de mandar", () => {
	assert.equal(validateWhatsappDisplayName({ nome: " ", atual: "Loja" }), "Informe o novo nome.");
	assert.equal(validateWhatsappDisplayName({ nome: "loja pinheiro", atual: "Loja Pinheiro" }), "Esse já é o nome em vigor.");
	assert.match(validateWhatsappDisplayName({ nome: "lojapinheiro.com.br", atual: "Loja" }) ?? "", /site/);
	assert.equal(validateWhatsappDisplayName({ nome: "Pinheiro Materiais", atual: "Loja Pinheiro" }), null);
});

test("campos desconhecidos da Meta viram null", () => {
	assert.deepEqual(
		mapMetaPhoneNameFields({ verified_name: " Loja ", name_status: "WHATEVER", new_display_name: "", new_name_status: "PENDING_REVIEW" }),
		{
			verifiedName: "Loja",
			nameStatus: null,
			newDisplayName: null,
			newNameStatus: "PENDING_REVIEW",
		},
	);
});
