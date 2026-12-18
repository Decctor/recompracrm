import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TMessageTemplateContent, TMessageTemplateMetadata } from "@/schemas/message-templates";
import {
	buildSubmittedPhoneMetadata,
	hasUnsentMessageTemplateChanges,
	matchesMessageTemplateLifecycleFilter,
	resolveMessageTemplateForWhatsappPhone,
	resolveMessageTemplateLifecycle,
	resolveMessageTemplateSubmissionTargets,
	resolveSyncedPhoneWrite,
} from "./lifecycle";
import { buildMessageTemplateReasonFromWebhook, describeMessageTemplateReason } from "./reasons";
import type { TMessageTemplatePhoneMetadata } from "./types";

const AT = new Date("2026-12-18T12:00:00.000Z");

function content(body: string, overrides: Partial<TMessageTemplateContent> = {}): TMessageTemplateContent {
	return {
		assunto: "Assunto",
		preheader: "",
		cabecalho: null,
		corpo: { conteudo: body, parametros: [] },
		rodape: null,
		botoes: [],
		...overrides,
	};
}

function template({
	body = "<p>Olá, tudo bem?</p>",
	categoria = "MARKETING" as const,
	status = "RASCUNHO" as const,
	phones = {} as Record<string, TMessageTemplatePhoneMetadata>,
	overrides = {} as Partial<TMessageTemplateContent>,
} = {}) {
	return {
		status,
		categoria,
		conteudo: content(body, overrides),
		metadados: { porNumeroTelefone: phones } as TMessageTemplateMetadata,
	};
}

function sent(
	status: TMessageTemplatePhoneMetadata["status"],
	body = "<p>Olá, tudo bem?</p>",
	extra: Partial<TMessageTemplatePhoneMetadata> = {},
): TMessageTemplatePhoneMetadata {
	return {
		idExterno: "ext",
		status,
		qualidade: status === "APROVADO" ? "ALTA" : "PENDENTE",
		conteudoEnviado: content(body),
		categoriaEnviada: "MARKETING",
		dataEnvio: AT.toISOString(),
		motivo: null,
		...extra,
	};
}

describe("hasUnsentMessageTemplateChanges", () => {
	it("ignora diferenças de HTML que não mudam o texto que vai para a Meta", () => {
		// O sync reescreve o HTML (outro <p>, outra quebra): não é alteração da loja.
		const local = template({ body: "<p>Olá, <strong>tudo</strong> bem?</p>" });
		const entry = sent("APROVADO", '<p class="x">Olá, <b>tudo</b> bem?</p>');
		assert.equal(hasUnsentMessageTemplateChanges({ template: local, entry }), false);
	});

	it("ignora assunto e preheader, que são do e-mail", () => {
		const local = template({ overrides: { assunto: "Outro assunto", preheader: "outro" } });
		assert.equal(hasUnsentMessageTemplateChanges({ template: local, entry: sent("APROVADO") }), false);
	});

	it("acusa mudança de texto e de categoria", () => {
		assert.equal(hasUnsentMessageTemplateChanges({ template: template({ body: "<p>Oi!</p>" }), entry: sent("APROVADO") }), true);
		assert.equal(hasUnsentMessageTemplateChanges({ template: template({ categoria: "UTILIDADE" as never }), entry: sent("APROVADO") }), true);
	});

	it("não acusa nada em entradas antigas, sem registro do que foi enviado", () => {
		const entry = { idExterno: "ext", status: "APROVADO", qualidade: "ALTA" } as TMessageTemplatePhoneMetadata;
		assert.equal(hasUnsentMessageTemplateChanges({ template: template({ body: "<p>Oi!</p>" }), entry }), false);
	});
});

describe("resolveMessageTemplateSubmissionTargets", () => {
	it("cria nos números sem entrada e edita onde há alterações", () => {
		const local = template({ body: "<p>Novo</p>", phones: { a: sent("APROVADO"), b: sent("APROVADO", "<p>Novo</p>") } });
		assert.deepEqual(resolveMessageTemplateSubmissionTargets({ template: local, connectedPhoneIds: ["a", "b", "c"] }), [
			{ telefoneId: "a", modo: "upsert" },
			{ telefoneId: "c", modo: "create" },
		]);
	});

	it("pula números em análise ou desativados, que a Meta não deixa editar", () => {
		const local = template({ body: "<p>Novo</p>", phones: { a: sent("PENDENTE"), b: sent("DESABILITADO") } });
		assert.deepEqual(resolveMessageTemplateSubmissionTargets({ template: local, connectedPhoneIds: ["a", "b"] }), []);
	});

	it("não reenvia um rejeitado sem correção, mas reenvia o rejeitado antigo sem registro", () => {
		const legacy = { idExterno: "ext", status: "REJEITADO", qualidade: "PENDENTE" } as TMessageTemplatePhoneMetadata;
		const local = template({ phones: { a: sent("REJEITADO"), b: legacy } });
		assert.deepEqual(resolveMessageTemplateSubmissionTargets({ template: local, connectedPhoneIds: ["a", "b"] }), [
			{ telefoneId: "b", modo: "upsert" },
		]);
	});
});

describe("resolveMessageTemplateLifecycle", () => {
	it("rascunho nunca enviado pede ENVIAR para todos os números", () => {
		const lifecycle = resolveMessageTemplateLifecycle({ template: template(), connectedPhoneIds: ["a", "b"] });
		assert.equal(lifecycle.estado, "RASCUNHO");
		assert.equal(lifecycle.acao, "ENVIAR");
		assert.equal(lifecycle.precisaAcao, true);
		assert.equal(lifecycle.telefonesParaEnviar, 2);
	});

	it("sem número conectado não oferece envio", () => {
		const lifecycle = resolveMessageTemplateLifecycle({ template: template(), connectedPhoneIds: [] });
		assert.equal(lifecycle.estado, "SEM_NUMERO");
		assert.equal(lifecycle.acao, null);
		assert.equal(lifecycle.precisaAcao, false);
	});

	it("ignora entradas de números desconectados", () => {
		const lifecycle = resolveMessageTemplateLifecycle({ template: template({ phones: { velho: sent("REJEITADO") } }), connectedPhoneIds: ["a"] });
		assert.equal(lifecycle.estado, "RASCUNHO");
	});

	it("aprovado em um de dois números é PARCIAL e pede envio ao que falta", () => {
		const lifecycle = resolveMessageTemplateLifecycle({ template: template({ phones: { a: sent("APROVADO") } }), connectedPhoneIds: ["a", "b"] });
		assert.equal(lifecycle.estado, "PARCIAL");
		assert.equal(lifecycle.acao, "ENVIAR");
		assert.equal(lifecycle.telefonesParaEnviar, 1);
		assert.equal(lifecycle.telefonesAprovados, 1);
	});

	it("marca por número quem recebe o próximo envio", () => {
		const lifecycle = resolveMessageTemplateLifecycle({ template: template({ phones: { a: sent("APROVADO") } }), connectedPhoneIds: ["a", "b"] });
		assert.deepEqual(
			lifecycle.telefones.map((phone) => [phone.telefoneId, phone.paraEnviar]),
			[
				["a", false],
				["b", true],
			],
		);
	});

	it("aprovado em dia não precisa de ação; com alterações, pede ENVIAR", () => {
		const upToDate = resolveMessageTemplateLifecycle({ template: template({ phones: { a: sent("APROVADO") } }), connectedPhoneIds: ["a"] });
		assert.equal(upToDate.estado, "APROVADO");
		assert.equal(upToDate.acao, "TESTAR");
		assert.equal(upToDate.precisaAcao, false);

		const edited = resolveMessageTemplateLifecycle({
			template: template({ body: "<p>Novo</p>", phones: { a: sent("APROVADO") } }),
			connectedPhoneIds: ["a"],
		});
		assert.equal(edited.estado, "APROVADO");
		assert.equal(edited.alteracoesNaoEnviadas, true);
		assert.equal(edited.acao, "ENVIAR");
		assert.equal(edited.precisaAcao, true);
	});

	it("rejeitado vence os outros estados e traz o motivo", () => {
		const lifecycle = resolveMessageTemplateLifecycle({
			template: template({
				phones: {
					a: sent("APROVADO"),
					b: sent("REJEITADO", undefined, { motivo: { codigo: "INCORRECT_CATEGORY", data: AT.toISOString() } }),
				},
			}),
			connectedPhoneIds: ["a", "b"],
		});
		assert.equal(lifecycle.estado, "REJEITADO");
		assert.equal(lifecycle.acao, "CORRIGIR");
		assert.equal(lifecycle.motivo?.codigo, "INCORRECT_CATEGORY");
		assert.match(lifecycle.motivo?.texto ?? "", /categoria/);
	});

	it("rejeitado já corrigido localmente pede ENVIAR", () => {
		const lifecycle = resolveMessageTemplateLifecycle({
			template: template({ body: "<p>Corrigido</p>", phones: { a: sent("REJEITADO") } }),
			connectedPhoneIds: ["a"],
		});
		assert.equal(lifecycle.acao, "ENVIAR");
	});

	it("em análise com tudo enviado só oferece ATUALIZAR", () => {
		const lifecycle = resolveMessageTemplateLifecycle({ template: template({ phones: { a: sent("PENDENTE") } }), connectedPhoneIds: ["a"] });
		assert.equal(lifecycle.estado, "EM_ANALISE");
		assert.equal(lifecycle.acao, "ATUALIZAR");
		assert.equal(lifecycle.precisaAcao, false);
	});

	it("desativado pede DUPLICAR; arquivado sai de TODOS", () => {
		const disabled = resolveMessageTemplateLifecycle({ template: template({ phones: { a: sent("DESABILITADO") } }), connectedPhoneIds: ["a"] });
		assert.equal(disabled.acao, "DUPLICAR");

		const archived = resolveMessageTemplateLifecycle({ template: template({ status: "ARQUIVADO" as never }), connectedPhoneIds: ["a"] });
		assert.equal(archived.estado, "ARQUIVADO");
		assert.equal(archived.precisaAcao, false);
		assert.equal(matchesMessageTemplateLifecycleFilter(archived, "TODOS"), false);
		assert.equal(matchesMessageTemplateLifecycleFilter(archived, "ARQUIVADO"), true);
	});
});

describe("resolveSyncedPhoneWrite", () => {
	const patch = (body: string) => ({
		conteudo: content(body),
		categoria: "MARKETING" as const,
		metadados: { porNumeroTelefone: { a: { idExterno: "ext", status: "APROVADO", qualidade: "ALTA" } } } as TMessageTemplateMetadata,
	});

	it("sem alterações pendentes, o local e o enviado passam a ser o da Meta", () => {
		const local = template({ phones: { a: sent("PENDENTE") } });
		const result = resolveSyncedPhoneWrite({ template: local, phoneId: "a", patch: patch("<p>Da Meta</p>"), at: AT });
		assert.equal(result.keepLocalContent, false);
		assert.equal(result.phoneMetadata.status, "APROVADO");
		assert.equal(result.phoneMetadata.conteudoEnviado?.corpo.conteudo, "<p>Da Meta</p>");
		assert.equal(result.phoneMetadata.dataEnvio, AT.toISOString());
	});

	it("com alterações pendentes, preserva o local e o registro do envio", () => {
		const local = template({ body: "<p>Editado</p>", phones: { a: sent("APROVADO") } });
		const result = resolveSyncedPhoneWrite({ template: local, phoneId: "a", patch: patch("<p>Olá, tudo bem?</p>"), at: AT });
		assert.equal(result.keepLocalContent, true);
		assert.equal(result.phoneMetadata.conteudoEnviado?.corpo.conteudo, "<p>Olá, tudo bem?</p>");
	});

	it("grava o rejected_reason da Meta e limpa o motivo quando aprova", () => {
		const rejectedPatch = patch("<p>Olá, tudo bem?</p>");
		rejectedPatch.metadados.porNumeroTelefone.a.status = "REJEITADO";
		const rejected = resolveSyncedPhoneWrite({
			template: template({ phones: { a: sent("PENDENTE") } }),
			phoneId: "a",
			patch: rejectedPatch,
			rejectedReason: "INVALID_FORMAT",
			at: AT,
		});
		assert.equal(rejected.phoneMetadata.motivo?.codigo, "INVALID_FORMAT");

		const approved = resolveSyncedPhoneWrite({
			template: template({ phones: { a: { ...sent("REJEITADO"), motivo: rejected.phoneMetadata.motivo } } }),
			phoneId: "a",
			patch: patch("<p>Olá, tudo bem?</p>"),
			at: AT,
		});
		assert.equal(approved.phoneMetadata.motivo, null);
	});
});

describe("motivos", () => {
	it("na pausa, explica pelo título; desconhecido cai no texto do status", () => {
		const pause = describeMessageTemplateReason({
			status: "PAUSADO",
			motivo: { codigo: "NONE", titulo: "SECOND_PAUSE", data: AT.toISOString() },
		});
		assert.equal(pause.codigo, "SECOND_PAUSE");
		assert.match(pause.texto, /segunda vez/);

		const unknown = describeMessageTemplateReason({ status: "REJEITADO", motivo: { codigo: "ALGO_NOVO", data: AT.toISOString() } });
		assert.equal(unknown.codigo, "ALGO_NOVO");
		assert.match(unknown.texto, /não informou/);

		const none = describeMessageTemplateReason({ status: "REJEITADO", motivo: null });
		assert.equal(none.codigo, null);
	});

	it("o webhook só grava motivo para rejeição, pausa e desativação", () => {
		assert.equal(buildMessageTemplateReasonFromWebhook({ status: "APROVADO", reason: "NONE", at: AT }), null);
		const reason = buildMessageTemplateReasonFromWebhook({
			status: "REJEITADO",
			reason: "INVALID_FORMAT",
			rejectionInfo: { reason: "Params next to each other", recommendation: "Separate them" },
			at: AT,
		});
		assert.deepEqual(reason, {
			codigo: "INVALID_FORMAT",
			titulo: null,
			detalhe: "Params next to each other",
			recomendacao: "Separate them",
			data: AT.toISOString(),
		});
	});

	it("o submit grava o que foi enviado e zera o motivo", () => {
		const entry = buildSubmittedPhoneMetadata({ template: template(), idExterno: "123", at: AT });
		assert.equal(entry.status, "PENDENTE");
		assert.equal(entry.motivo, null);
		assert.equal(entry.categoriaEnviada, "MARKETING");
	});
});

describe("resolveMessageTemplateForWhatsappPhone", () => {
	it("dispara com o que a Meta aprovou naquele número, não com a edição local", () => {
		const local = template({
			body: "<p>Texto novo {{clientName}}</p>",
			categoria: "MARKETING",
			phones: { a: sent("APROVADO", "<p>Texto aprovado</p>", { categoriaEnviada: "UTILIDADE" }) },
		});
		const resolved = resolveMessageTemplateForWhatsappPhone({ template: local, phoneId: "a" });
		assert.equal(resolved.conteudo.corpo.conteudo, "<p>Texto aprovado</p>");
		assert.equal(resolved.categoria, "UTILIDADE");
	});

	it("sem registro do envio (ou número sem entrada), usa o conteúdo local", () => {
		const local = template({ body: "<p>Local</p>", phones: { a: sent("APROVADO", "<p>x</p>", { conteudoEnviado: null }) } });
		assert.equal(resolveMessageTemplateForWhatsappPhone({ template: local, phoneId: "a" }).conteudo.corpo.conteudo, "<p>Local</p>");
		assert.equal(resolveMessageTemplateForWhatsappPhone({ template: local, phoneId: "b" }).conteudo.corpo.conteudo, "<p>Local</p>");
		assert.equal(resolveMessageTemplateForWhatsappPhone({ template: local, phoneId: null }).conteudo.corpo.conteudo, "<p>Local</p>");
	});
});
