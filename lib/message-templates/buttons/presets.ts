export const MESSAGE_TEMPLATE_BUTTON_PRESET_IDS = ["CLIENT_POI_PROFILE", "CLIENT_CLUB_LINK"] as const;

export type TMessageTemplateButtonPresetId = (typeof MESSAGE_TEMPLATE_BUTTON_PRESET_IDS)[number];

/** O que preenche o `{{1}}` do botão no envio. */
export type TMessageTemplateButtonRuntimeValues = {
	clienteId?: string | null;
	/** Código do link do clube do cliente (lib/links), quando o template usa o preset novo. */
	clubeLinkCodigo?: string | null;
};

type BuildWhatsappTemplateUrlParams = {
	origin: string;
	orgId: string;
};

type BuildRuntimeUrlParams = BuildWhatsappTemplateUrlParams & {
	/** O valor que entra no lugar do `{{1}}` (o id do cliente no legado, o código do link no novo). */
	parameter: string;
};

export type TMessageTemplateButtonPreset = {
	id: TMessageTemplateButtonPresetId;
	label: string;
	description: string;
	defaultText: string;
	/**
	 * Legado: continua resolvendo e enviando para os templates já aprovados pela Meta com a URL
	 * antiga gravada, mas não é oferecido para templates novos.
	 */
	legacy: boolean;
	buildWhatsappTemplateUrl: (params: BuildWhatsappTemplateUrlParams) => string;
	buildRuntimeUrl: (params: BuildRuntimeUrlParams) => string;
	/** Valor do `{{1}}` no envio, ou `null` quando o contexto não o tem. */
	resolveSendParameter: (values: TMessageTemplateButtonRuntimeValues) => string | null;
	resolveWhatsappParameterExample: () => string;
	/** Reconhece a URL que a Meta devolve (o vínculo com o preset só existe aqui). */
	matchesWhatsappUrl: (url: URL) => boolean;
};

const WHATSAPP_URL_PARAMETER = "{{1}}";
const WHATSAPP_URL_PARAMETER_PLACEHOLDER = "__WHATSAPP_URL_PARAMETER__";

function normalizeOrigin(origin: string) {
	return origin.replace(/\/+$/, "");
}

/** `URLSearchParams` escapa as chaves do `{{1}}`; a Meta exige o parâmetro literal no fim da URL. */
function serializeWithWhatsappParameter(url: URL, parameterName: string, parameter: string) {
	url.searchParams.set(parameterName, parameter);
	const serialized = url.toString();
	return parameter === WHATSAPP_URL_PARAMETER
		? serialized.replace(`${parameterName}=%7B%7B1%7D%7D`, `${parameterName}=${WHATSAPP_URL_PARAMETER}`)
		: serialized;
}

function buildLegacyProfileUrl({ origin, orgId, clientId }: { origin: string; orgId: string; clientId: string }) {
	const url = new URL("/redirects", normalizeOrigin(origin));
	url.searchParams.set("type", "client-poi-profile");
	url.searchParams.set("orgId", orgId);
	return serializeWithWhatsappParameter(url, "clientId", clientId);
}

function buildClubLinkUrl({ origin, code }: { origin: string; code: string }) {
	return serializeWithWhatsappParameter(new URL("/redirects", normalizeOrigin(origin)), "link", code);
}

export const MESSAGE_TEMPLATE_BUTTON_PRESETS = {
	CLIENT_POI_PROFILE: {
		id: "CLIENT_POI_PROFILE",
		label: "Perfil do cliente (formato antigo)",
		description: "Abre o perfil externo do cliente no ponto de interação.",
		defaultText: "Ver meu perfil",
		legacy: true,
		buildWhatsappTemplateUrl: ({ origin, orgId }) => buildLegacyProfileUrl({ origin, orgId, clientId: WHATSAPP_URL_PARAMETER }),
		buildRuntimeUrl: ({ origin, orgId, parameter }) => buildLegacyProfileUrl({ origin, orgId, clientId: parameter }),
		resolveSendParameter: ({ clienteId }) => clienteId ?? null,
		resolveWhatsappParameterExample: () => "cliente_exemplo_123",
		matchesWhatsappUrl: (url) =>
			url.searchParams.get("type") === "client-poi-profile" && url.searchParams.get("clientId") === WHATSAPP_URL_PARAMETER_PLACEHOLDER,
	},
	CLIENT_CLUB_LINK: {
		id: "CLIENT_CLUB_LINK",
		label: "Extrato do clube",
		description: "Abre o extrato do cliente no clube (saldo, recompensas e histórico) pelo link pessoal dele.",
		defaultText: "Ver meu saldo",
		legacy: false,
		buildWhatsappTemplateUrl: ({ origin }) => buildClubLinkUrl({ origin, code: WHATSAPP_URL_PARAMETER }),
		buildRuntimeUrl: ({ origin, parameter }) => buildClubLinkUrl({ origin, code: parameter }),
		resolveSendParameter: ({ clubeLinkCodigo }) => clubeLinkCodigo ?? null,
		resolveWhatsappParameterExample: () => "ab3xk9mq2p",
		matchesWhatsappUrl: (url) => url.searchParams.get("link") === WHATSAPP_URL_PARAMETER_PLACEHOLDER,
	},
} satisfies Record<TMessageTemplateButtonPresetId, TMessageTemplateButtonPreset>;

export const MESSAGE_TEMPLATE_BUTTON_PRESET_OPTIONS: TMessageTemplateButtonPreset[] = Object.values(MESSAGE_TEMPLATE_BUTTON_PRESETS);

/** Os presets que um template NOVO pode usar (sem os legados). */
export const MESSAGE_TEMPLATE_BUTTON_PRESET_SELECTABLE_OPTIONS = MESSAGE_TEMPLATE_BUTTON_PRESET_OPTIONS.filter((preset) => !preset.legacy);

export function getMessageTemplateButtonPreset(presetId: string): TMessageTemplateButtonPreset | null {
	if (MESSAGE_TEMPLATE_BUTTON_PRESET_IDS.includes(presetId as TMessageTemplateButtonPresetId)) {
		return MESSAGE_TEMPLATE_BUTTON_PRESETS[presetId as TMessageTemplateButtonPresetId];
	}
	return null;
}

export function hasWhatsappUrlParameter(url: string) {
	return /\{\{\s*\w+\s*\}\}/.test(url);
}

// A Meta devolve um botão de preset como URL comum terminando em `{{1}}`: o vínculo com o preset só
// existe localmente. Reconhece a URL gerada por `buildWhatsappTemplateUrl` (qualquer origem, qualquer
// organização) para que um sync não rebaixe o botão a uma URL fixa que o envio nunca preenche.
export function resolveMessageTemplateButtonPresetFromWhatsappUrl(url: string): TMessageTemplateButtonPreset | null {
	if (!url.includes(WHATSAPP_URL_PARAMETER)) return null;

	let parsed: URL;
	try {
		parsed = new URL(url.replace(WHATSAPP_URL_PARAMETER, WHATSAPP_URL_PARAMETER_PLACEHOLDER));
	} catch {
		return null;
	}
	if (parsed.pathname !== "/redirects") return null;

	return MESSAGE_TEMPLATE_BUTTON_PRESET_OPTIONS.find((preset) => preset.matchesWhatsappUrl(parsed)) ?? null;
}

export function getDefaultAppOrigin() {
	return process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_URL || "https://www.recompracrm.com.br";
}

/**
 * O valor de exemplo que a Meta recebe no cadastro do template. O verificador de links da Meta abre
 * a URL do botão com esse valor (de servidores nos EUA, sem usuário), então ele chega ao
 * `/redirects` de tempos em tempos e não indica falha nenhuma.
 */
export function isMessageTemplateButtonExampleParameter(value: string | null | undefined) {
	if (!value) return false;
	return MESSAGE_TEMPLATE_BUTTON_PRESET_IDS.some((id) => MESSAGE_TEMPLATE_BUTTON_PRESETS[id].resolveWhatsappParameterExample() === value);
}
