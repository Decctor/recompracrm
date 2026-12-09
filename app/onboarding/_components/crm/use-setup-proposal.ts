"use client";

import { cnpjDisplayName, normalizeCnpj } from "@/lib/onboarding/research/cnpj-company";
import { normalizeText } from "@/lib/onboarding/research/text";
import { buildOnboardingSetupProposal } from "@/lib/onboarding/research/setup-proposal";
import { useBusinessResearchById, useCnpjCompany } from "@/lib/queries/onboarding-research";
import type { TUseOrganizationOnboardingState } from "@/state-hooks/use-organization-onboarding-state";
import { BrazilStatesAndCities } from "@/utils/states-cities";
import { useEffect, useMemo, useRef } from "react";

type TState = TUseOrganizationOnboardingState["state"];
type TUpdateOrganization = TUseOrganizationOnboardingState["updateOrganization"];

/** A cidade como a lista de cidades a escreve ("SÃO PAULO"), a partir da Receita ("SAO PAULO"). */
function cityFromList(uf: string | null, city: string | null) {
	if (!uf || !city) return null;
	const cities = BrazilStatesAndCities[uf as keyof typeof BrazilStatesAndCities];
	const wanted = normalizeText(city).trim();
	return cities?.find((option) => normalizeText(option) === wanted) ?? null;
}

/**
 * Etapa Empresa: o CNPJ (BrasilAPI, menos de um segundo) preenche nome, UF e cidade, só onde o campo
 * está vazio. O que a pessoa digitou nunca é sobrescrito. `enabled` desliga a consulta (jornada ERP).
 */
export function useCnpjPrefill({ state, updateOrganization, enabled }: { state: TState; updateOrganization: TUpdateOrganization; enabled: boolean }) {
	const cnpj = enabled ? normalizeCnpj(state.organization.cnpj ?? "") : null;
	const company = useCnpjCompany({ cnpj });
	const empresa = company.data?.empresa ?? null;
	const appliedFor = useRef<string | null>(null);

	useEffect(() => {
		if (!empresa || appliedFor.current === empresa.cnpj) return;
		appliedFor.current = empresa.cnpj;
		const organization = state.organization;
		const changes: Parameters<TUpdateOrganization>[0] = {};
		if (!organization.nome.trim()) changes.nome = cnpjDisplayName(empresa);
		if (!organization.localizacaoEstado && !organization.localizacaoCidade && empresa.uf) {
			changes.localizacaoEstado = empresa.uf;
			changes.localizacaoCidade = cityFromList(empresa.uf, empresa.cidade);
		}
		if (Object.keys(changes).length) updateOrganization(changes);
		// Só quando chega um cadastro novo; o estado atual é lido nesse momento.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [empresa, updateOrganization]);

	return { company, cnpjDigits: cnpj, empresa };
}

/**
 * A proposta do "agente de configuração" para a etapa Negócio: pesquisa da empresa + cadastro da
 * Receita → campos sugeridos. Preenche o segmento só quando o campo está vazio ou ainda guarda a
 * última sugestão (a da Receita chega primeiro; a do Google, mais certeira, a substitui enquanto a
 * pessoa não escolheu outro).
 *
 * `enabled` desliga a pesquisa (servidor sem `MONID_API_KEY`); o CNPJ continua valendo.
 */
export function useSetupProposal({
	state,
	updateOrganization,
	enabled,
}: {
	state: TState;
	updateOrganization: TUpdateOrganization;
	enabled: boolean;
}) {
	const research = useBusinessResearchById({ researchId: enabled ? state.negocioPesquisadoId : null });
	const cnpj = normalizeCnpj(state.organization.cnpj ?? "");
	const company = useCnpjCompany({ cnpj });

	const researchView = research.data ?? null;
	const empresa = company.data?.empresa ?? null;
	const proposal = useMemo(
		() =>
			buildOnboardingSetupProposal({
				resultado: researchView?.resultado ?? null,
				nichoSugerido: researchView?.nichoSugerido ?? null,
				nichoOrigem: researchView?.nichoOrigem ?? null,
				empresa,
			}),
		[researchView, empresa],
	);

	const lastApplied = useRef<string | null>(null);
	const suggested = proposal.nicho?.valor ?? null;
	const current = state.organization.atuacaoNicho?.trim() || "";
	useEffect(() => {
		if (!suggested || current === suggested) return;
		if (current && current !== lastApplied.current) return;
		lastApplied.current = suggested;
		updateOrganization({ atuacaoNicho: suggested });
	}, [suggested, current, updateOrganization]);

	return { proposal, research, company, cnpjDigits: cnpj };
}
export type TUseSetupProposal = ReturnType<typeof useSetupProposal>;
