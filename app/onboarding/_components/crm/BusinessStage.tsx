"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { OrganizationNicheOptions } from "@/config/onboarding";
import { MAIN_PAIN_OPTIONS, TRIAL_GOAL_TARGET } from "@/lib/onboarding/main-pain";
import type { TOnboardingMainPainEnum } from "@/schemas/enums";
import type { TUseOrganizationOnboardingState } from "@/state-hooks/use-organization-onboarding-state";
import { ChoiceList } from "../shared/ChoiceList";
import { ResearchFindings, SourceHint, StoreMatch } from "./CompanyResearch";
import { useSetupProposal } from "./use-setup-proposal";

type BusinessStageProps = {
	state: TUseOrganizationOnboardingState["state"];
	updateOrganization: TUseOrganizationOnboardingState["updateOrganization"];
	updateOnboarding: TUseOrganizationOnboardingState["updateOnboarding"];
	/** Servidor com a pesquisa configurada (`MONID_API_KEY`). Sem ela, só o segmento pelo CNPJ e as perguntas. */
	researchAvailable: boolean;
};

function SectionLabel({ children }: { children: React.ReactNode }) {
	return <p className="text-[11px] font-extrabold tracking-[0.08em] text-muted-foreground uppercase">{children}</p>;
}

/**
 * Etapa Negócio (jornada CRM): a loja já existe e a pesquisa roda desde a etapa Empresa. Aqui ficam
 * o que ela achou (para conferir), o segmento, já sugerido pelo CNPJ e depois pelo Google, e a
 * pergunta de intenção. Nada espera a pesquisa: a pessoa responde enquanto ela termina.
 */
export function BusinessStage({ state, updateOrganization, updateOnboarding, researchAvailable }: BusinessStageProps) {
	const { proposal, research } = useSetupProposal({ state, updateOrganization, enabled: researchAvailable });

	return (
		<div className="flex w-full max-w-[640px] flex-col gap-8">
			{researchAvailable ? (
				<StoreMatch state={state} updateOnboarding={updateOnboarding} research={research}>
					<ResearchFindings state={state} updateOrganization={updateOrganization} proposal={proposal} researchId={state.negocioPesquisadoId} />
				</StoreMatch>
			) : null}

			<section className="flex flex-col gap-3">
				<div className="flex flex-col gap-1">
					<SectionLabel>Segmento</SectionLabel>
					<p className="text-sm text-muted-foreground">Escolha o mais próximo do seu negócio. Ele define a sugestão de cashback e de campanhas.</p>
				</div>
				<ChoiceList
					label="Segmento de atuação"
					columns={3}
					dense
					value={state.organization.atuacaoNicho || null}
					onChange={(value) => updateOrganization({ atuacaoNicho: value })}
					options={OrganizationNicheOptions.map((niche) => ({ value: niche.value, titulo: niche.label, icon: niche.renderIcon("size-4") }))}
				/>
				<SourceHint field={proposal.nicho} value={state.organization.atuacaoNicho} />
			</section>

			<section className="flex flex-col gap-3">
				<div className="flex flex-col gap-1">
					<SectionLabel>O que mais te incomoda hoje?</SectionLabel>
					<p className="text-sm text-muted-foreground">Opcional. A resposta escolhe a campanha que sugerimos primeiro.</p>
				</div>
				<ChoiceList<TOnboardingMainPainEnum>
					label="O que mais te incomoda hoje"
					value={state.dorPrincipal}
					onChange={(value) => updateOnboarding({ dorPrincipal: value })}
					options={MAIN_PAIN_OPTIONS.map((option) => ({ value: option.value, titulo: option.titulo, descricao: option.descricao }))}
				/>
				{state.dorPrincipal ? (
					<div className="flex items-start gap-2 rounded-xl border border-border p-4">
						<Checkbox
							id="trial-goal"
							checked={state.metaTesteAceita}
							onCheckedChange={(checked) => updateOnboarding({ metaTesteAceita: checked === true })}
							className="mt-0.5"
						/>
						<label htmlFor="trial-goal" className="flex cursor-pointer flex-col gap-0.5">
							<span className="text-sm font-bold">Meta do teste: {TRIAL_GOAL_TARGET} clientes de volta</span>
							<span className="text-sm text-muted-foreground">
								Clientes que voltam a comprar depois de receber uma campanha, até o fim do teste. Acompanhe no painel.
							</span>
						</label>
					</div>
				) : null}
			</section>
		</div>
	);
}
