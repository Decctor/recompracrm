import assert from "node:assert/strict";
import test from "node:test";
import type { TMessageTemplateContent } from "@/schemas/message-templates";
import { buildWhatsappTemplateSendPayload } from "../channels/whatsapp/send-payload";
import { messageTemplateUsesClubLink } from "../club-link";
import {
	MESSAGE_TEMPLATE_BUTTON_PRESETS,
	MESSAGE_TEMPLATE_BUTTON_PRESET_SELECTABLE_OPTIONS,
	resolveMessageTemplateButtonPresetFromWhatsappUrl,
} from "./presets";

const ORIGIN = "https://www.recompracrm.com.br";

test("preset novo: URL da Meta termina em ?link={{1}} e é reconhecida de volta", () => {
	const url = MESSAGE_TEMPLATE_BUTTON_PRESETS.CLIENT_CLUB_LINK.buildWhatsappTemplateUrl({ origin: ORIGIN, orgId: "org-1" });
	assert.equal(url, `${ORIGIN}/redirects?link={{1}}`);
	assert.equal(resolveMessageTemplateButtonPresetFromWhatsappUrl(url)?.id, "CLIENT_CLUB_LINK");
});

test("preset legado continua reconhecido: templates aprovados têm a URL antiga gravada", () => {
	const url = `${ORIGIN}/redirects?type=client-poi-profile&orgId=org-1&clientId={{1}}`;
	assert.equal(MESSAGE_TEMPLATE_BUTTON_PRESETS.CLIENT_POI_PROFILE.buildWhatsappTemplateUrl({ origin: ORIGIN, orgId: "org-1" }), url);
	assert.equal(resolveMessageTemplateButtonPresetFromWhatsappUrl(url)?.id, "CLIENT_POI_PROFILE");
});

test("template novo não oferece o preset legado", () => {
	assert.deepEqual(
		MESSAGE_TEMPLATE_BUTTON_PRESET_SELECTABLE_OPTIONS.map((preset) => preset.id),
		["CLIENT_CLUB_LINK"],
	);
});

function contentWithPreset(preset: "CLIENT_POI_PROFILE" | "CLIENT_CLUB_LINK"): TMessageTemplateContent {
	return {
		corpo: { conteudo: "Olá", parametros: [] },
		botoes: [{ tipo: "URL_PRESET", preset, texto: "Ver", exemplo: "x" }],
	} as unknown as TMessageTemplateContent;
}

test("envio: o legado manda o id do cliente, o novo manda o código do link", () => {
	const runtimeContext = { origin: ORIGIN, organizacaoId: "org-1", clienteId: "cli-1", clubeLinkCodigo: "ab3xk9mq2p", variaveis: {} };
	const template = { nome: "t", categoria: "MARKETING", linguagem: "pt_BR", metadados: null } as unknown as Omit<
		Parameters<typeof buildWhatsappTemplateSendPayload>[0]["template"],
		"conteudo"
	>;

	const legacy = buildWhatsappTemplateSendPayload({
		template: { ...template, conteudo: contentWithPreset("CLIENT_POI_PROFILE") },
		toPhoneNumber: "64999991234",
		runtimeContext,
	});
	const legacyButton = legacy.template.components?.find((component) => component.type === "button");
	assert.deepEqual(legacyButton?.parameters, [{ type: "text", text: "cli-1" }]);

	const club = buildWhatsappTemplateSendPayload({
		template: { ...template, conteudo: contentWithPreset("CLIENT_CLUB_LINK") },
		toPhoneNumber: "64999991234",
		runtimeContext,
	});
	const clubButton = club.template.components?.find((component) => component.type === "button");
	assert.deepEqual(clubButton?.parameters, [{ type: "text", text: "ab3xk9mq2p" }]);
});

test("o link só é resolvido quando o template usa o botão ou a variável", () => {
	assert.equal(messageTemplateUsesClubLink(contentWithPreset("CLIENT_CLUB_LINK")), true);
	assert.equal(messageTemplateUsesClubLink(contentWithPreset("CLIENT_POI_PROFILE")), false);
	const withVariable = {
		corpo: { conteudo: "Seu extrato: {{1}}", parametros: [{ identificadorInterno: "clientClubLink", exemplo: "x" }] },
		botoes: [],
	};
	assert.equal(messageTemplateUsesClubLink(withVariable as unknown as TMessageTemplateContent), true);
});
