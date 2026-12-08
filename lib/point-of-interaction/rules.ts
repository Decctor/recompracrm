import { resolvePoiIdentificationKey } from "@/lib/point-of-interaction/identification";
import type { TPoiIdentificationKeyEnum } from "@/schemas/enums";
import { POI_IDENTIFICATION_KEY_LABELS } from "@/schemas/enums";
import type { TOrganizationPoiConfig, TPoiRegistrationSurfaceConfig, TStoredPoiRegistrationConfig } from "@/schemas/organizations";

/**
 * Regras do ponto de interação como o formulário as edita: o que mora em
 * `organizations.poiConfiguracao`, já com os padrões aplicados, mais a coluna
 * `poiConfirmacaoValorObrigatoria`, que é regra do ponto mas nasceu fora do jsonb.
 *
 * O formulário edita um rascunho e grava de uma vez. `poiConfiguracao` é gravada como jsonb
 * inteiro (a rota não faz merge por chave), então salvar cada interruptor por conta própria — como a
 * aba de Integrações fazia — obrigava cada mutação a remontar as outras chaves a partir da sessão, e
 * duas mudanças seguidas sem recarregar a página apagavam uma à outra.
 */
export type TPoiRules = {
	vendas: { registroAtivo: boolean; coletaVendedor: boolean };
	identificacao: { chave: TPoiIdentificationKeyEnum };
	cadastro: TStoredPoiRegistrationConfig;
	/** O operador redigita o valor final e a senha para aprovar uma venda (recompensas não pedem). */
	poiConfirmacaoValorObrigatoria: boolean;
};

export type TPoiRegistrationSurfaceKey = keyof TStoredPoiRegistrationConfig;

const DEFAULT_SURFACE_CONFIG: TPoiRegistrationSurfaceConfig = { fluxo: "RAPIDO", campos: [] };

/**
 * Sem configuração gravada, o registro de vendas segue o legado de `new-transaction`: registra
 * quando a organização não tem fonte de dados ativa. Cadastro ausente = rápido nas duas superfícies.
 */
export function resolvePoiRules({
	poiConfiguracao,
	poiConfirmacaoValorObrigatoria,
	hasActiveDataSource,
}: {
	poiConfiguracao: TOrganizationPoiConfig | null | undefined;
	poiConfirmacaoValorObrigatoria: boolean;
	hasActiveDataSource: boolean;
}): TPoiRules {
	return {
		vendas: {
			registroAtivo: poiConfiguracao?.vendas.registroAtivo ?? !hasActiveDataSource,
			coletaVendedor: poiConfiguracao?.vendas.coletaVendedor === true,
		},
		identificacao: { chave: resolvePoiIdentificationKey(poiConfiguracao) },
		cadastro: {
			mobile: poiConfiguracao?.cadastro?.mobile ?? DEFAULT_SURFACE_CONFIG,
			kiosk: poiConfiguracao?.cadastro?.kiosk ?? DEFAULT_SURFACE_CONFIG,
		},
		poiConfirmacaoValorObrigatoria,
	};
}

/**
 * O jsonb inteiro a gravar. Parte do que está gravado para não perder uma chave que este formulário
 * não conhece, e troca as que ele edita.
 */
export function buildPoiConfigurationPayload({
	stored,
	rules,
}: {
	stored: TOrganizationPoiConfig | null | undefined;
	rules: TPoiRules;
}): TOrganizationPoiConfig {
	return {
		...stored,
		vendas: { registroAtivo: rules.vendas.registroAtivo, coletaVendedor: rules.vendas.coletaVendedor },
		identificacao: { chave: rules.identificacao.chave },
		cadastro: rules.cadastro,
	};
}

/** O pedaço da organização que o "salvar" do painel grava: o jsonb inteiro e a coluna da conferência. */
export function buildPoiRulesUpdate({ stored, rules }: { stored: TOrganizationPoiConfig | null | undefined; rules: TPoiRules }) {
	return {
		poiConfiguracao: buildPoiConfigurationPayload({ stored, rules }),
		poiConfirmacaoValorObrigatoria: rules.poiConfirmacaoValorObrigatoria,
	};
}

export function arePoiRulesEqual(a: TPoiRules, b: TPoiRules) {
	return JSON.stringify(a) === JSON.stringify(b);
}

/** A regra resumida em uma linha, para o atalho "Regras do ponto" do hub. */
export function describePoiRules({ rules }: { rules: TPoiRules }) {
	const { chave } = rules.identificacao;
	return [
		rules.vendas.registroAtivo ? "Registra a venda" : "Só cashback",
		rules.poiConfirmacaoValorObrigatoria ? "valor conferido com senha" : null,
		rules.vendas.registroAtivo && rules.vendas.coletaVendedor ? "pede vendedor" : null,
		`identifica por ${chave === "TELEFONE" ? "telefone" : POI_IDENTIFICATION_KEY_LABELS[chave]}`,
	]
		.filter(Boolean)
		.join(" · ");
}

// -- Campos do cadastro completo, por superfície. A ordem do array É a ordem dos passos. --

export function addRegistrationField(surface: TPoiRegistrationSurfaceConfig, campoId: string): TPoiRegistrationSurfaceConfig {
	if (surface.campos.some((campo) => campo.campoId === campoId)) return surface;
	return { ...surface, campos: [...surface.campos, { campoId, obrigatorio: false }] };
}

export function removeRegistrationField(surface: TPoiRegistrationSurfaceConfig, campoId: string): TPoiRegistrationSurfaceConfig {
	return { ...surface, campos: surface.campos.filter((campo) => campo.campoId !== campoId) };
}

export function setRegistrationFieldRequired(
	surface: TPoiRegistrationSurfaceConfig,
	campoId: string,
	obrigatorio: boolean,
): TPoiRegistrationSurfaceConfig {
	return { ...surface, campos: surface.campos.map((campo) => (campo.campoId === campoId ? { ...campo, obrigatorio } : campo)) };
}

/** Troca de lugar com o vizinho. Fora dos limites, nada muda. */
export function moveRegistrationField(surface: TPoiRegistrationSurfaceConfig, index: number, direction: -1 | 1): TPoiRegistrationSurfaceConfig {
	const campos = [...surface.campos];
	const targetIndex = index + direction;
	const moved = campos[index];
	const displaced = campos[targetIndex];
	if (!moved || !displaced) return surface;
	campos[index] = displaced;
	campos[targetIndex] = moved;
	return { ...surface, campos };
}
