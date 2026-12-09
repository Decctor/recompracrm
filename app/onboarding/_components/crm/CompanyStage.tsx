"use client";

import SelectInput from "@/components/Inputs/SelectInput";
import TextInput from "@/components/Inputs/TextInput";
import { OrganizationSlugFeedback } from "@/components/Organizations/OrganizationSlugFeedback";
import { Checkbox } from "@/components/ui/checkbox";
import { AppSubscriptionPlans } from "@/config";
import { OrganizationNicheOptions } from "@/config/onboarding";
import { formatToCPForCNPJ, formatToPhone } from "@/lib/formatting";
import { cnpjDisplayName } from "@/lib/onboarding/research/cnpj-company";
import { slugifyOrganizationName } from "@/lib/organizations/slug";
import { useAvailableDealLicense } from "@/lib/queries/deals";
import type { TUseOrganizationOnboardingState } from "@/state-hooks/use-organization-onboarding-state";
import { BrazilianCitiesOptionsFromUF, BrazilianStatesOptions } from "@/utils/states-cities";
import { BadgeCheck, Check, ImagePlus } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { ChoiceList } from "../shared/ChoiceList";
import { CnpjLookupLine } from "./CompanyResearch";
import { useCnpjPrefill } from "./use-setup-proposal";

type CompanyStageProps = {
	state: TUseOrganizationOnboardingState["state"];
	updateOrganization: TUseOrganizationOnboardingState["updateOrganization"];
	updateOrganizationLogoHolder: TUseOrganizationOnboardingState["updateOrganizationLogoHolder"];
	updateOnboarding: TUseOrganizationOnboardingState["updateOnboarding"];
	/** Organização já existe: a etapa vira edição e os termos já foram aceitos. */
	isEditing: boolean;
	/**
	 * Jornada da etapa. No CRM ficam só os dados que identificam a loja (CNPJ, nome, cidade, telefone):
	 * com eles a pesquisa procura a loja em segundo plano, e o segmento e a intenção vêm na etapa
	 * Negócio, já com o que ela achou. No ERP, a loja digital usa o endereço e a logo, e o segmento
	 * continua aqui.
	 */
	produto: "CRM" | "ERP";
	/** Servidor com a pesquisa configurada (`MONID_API_KEY`): a etapa avisa que vamos procurar a loja. */
	researchAvailable: boolean;
};

/** Nome do plano para quem lê ("CRM + ERP"), não a chave ("CRM_ERP"); chave desconhecida passa como veio. */
function planName(planKey: string) {
	return planKey in AppSubscriptionPlans ? AppSubscriptionPlans[planKey as keyof typeof AppSubscriptionPlans].name : planKey;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
	return <p className="text-[11px] font-extrabold tracking-[0.08em] text-muted-foreground uppercase">{children}</p>;
}

export function CompanyStage({
	state,
	updateOrganization,
	updateOrganizationLogoHolder,
	updateOnboarding,
	isEditing,
	produto,
	researchAvailable,
}: CompanyStageProps) {
	const isCrm = produto === "CRM";
	// Licença de deal (venda B2B multi-licença): org ativada sem trial e sem checkout.
	const { data: dealLicense } = useAvailableDealLicense();

	return (
		<div className="flex w-full max-w-[640px] flex-col gap-8">
			{dealLicense?.available && !isEditing ? (
				<div className="flex items-start gap-3 rounded-xl border border-border p-4">
					<BadgeCheck className="mt-0.5 size-4 shrink-0 text-success" />
					<div className="flex flex-col gap-0.5">
						<p className="text-sm font-bold">Você possui licenças disponíveis</p>
						<p className="text-sm text-muted-foreground">
							{dealLicense.licencasUtilizadas} de {dealLicense.deal.quantidadeLicencas} licenças do seu plano estão em uso. Esta organização será ativada no
							plano {planName(dealLicense.deal.planoBase)}, sem período de teste e sem checkout.
						</p>
					</div>
				</div>
			) : null}

			{isCrm ? (
				<CrmIdentity state={state} updateOrganization={updateOrganization} updateOnboarding={updateOnboarding} researchAvailable={researchAvailable} />
			) : (
				<ErpIdentity state={state} updateOrganization={updateOrganization} updateOrganizationLogoHolder={updateOrganizationLogoHolder} />
			)}

			{!isEditing ? (
				<div className="flex items-start gap-2">
					<Checkbox
						id="terms-consent"
						checked={state.termsAccepted}
						onCheckedChange={(checked) => updateOnboarding({ termsAccepted: checked === true })}
						className="mt-0.5"
					/>
					<label htmlFor="terms-consent" className="cursor-pointer text-sm leading-relaxed text-muted-foreground">
						Li e concordo com os{" "}
						<Link href="/legal" target="_blank" className="font-semibold text-foreground underline-offset-4 hover:underline">
							Termos de Uso e Política de Privacidade
						</Link>{" "}
						da plataforma RecompraCRM.
					</label>
				</div>
			) : null}
		</div>
	);
}

/**
 * CNPJ primeiro: a Receita (BrasilAPI, menos de um segundo) devolve nome, UF e cidade, e a pessoa só
 * confere. O telefone é obrigatório porque é o que reconhece a loja no Google Maps sem perguntar. O
 * Instagram é opcional: com ele, o perfil é lido junto com o Maps e a pesquisa não depende só do
 * Google para achar a loja.
 */
function CrmIdentity({
	state,
	updateOrganization,
	updateOnboarding,
	researchAvailable,
}: Pick<CompanyStageProps, "state" | "updateOrganization" | "updateOnboarding" | "researchAvailable">) {
	const { company, cnpjDigits, empresa } = useCnpjPrefill({ state, updateOrganization, enabled: true });
	const organization = state.organization;
	const nameFromReceita = !!empresa && organization.nome === cnpjDisplayName(empresa);

	return (
		<section className="flex flex-col gap-4">
			<SectionLabel>Identificação</SectionLabel>
			<div className="flex flex-col gap-1">
				<TextInput
					value={organization.cnpj || ""}
					label="CNPJ"
					placeholder="00.000.000/0000-00"
					handleChange={(value) => updateOrganization({ cnpj: formatToCPForCNPJ(value) })}
					required
				/>
				<CnpjLookupLine company={company} cnpjDigits={cnpjDigits} />
			</div>
			<div className="flex flex-col gap-1">
				<TextInput
					value={organization.nome}
					label="Nome da empresa"
					placeholder="Como sua loja é conhecida"
					handleChange={(value) => updateOrganization({ nome: value })}
					required
				/>
				{nameFromReceita ? (
					<p className="flex items-center gap-1 text-xs text-muted-foreground">
						<Check className="size-3 text-success" />
						Da Receita Federal. Use o nome que seus clientes conhecem.
					</p>
				) : null}
			</div>
			<div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,9rem)_minmax(0,1fr)]">
				<SelectInput
					label="Estado"
					value={organization.localizacaoEstado ?? null}
					options={BrazilianStatesOptions}
					handleChange={(value) => updateOrganization({ localizacaoEstado: value, localizacaoCidade: null })}
					onReset={() => updateOrganization({ localizacaoEstado: null, localizacaoCidade: null })}
					resetOptionLabel="NÃO DEFINIDO"
					required
				/>
				<SelectInput
					label="Cidade"
					value={organization.localizacaoCidade ?? null}
					options={BrazilianCitiesOptionsFromUF(organization.localizacaoEstado ?? null)}
					handleChange={(value) => updateOrganization({ localizacaoCidade: value || null })}
					onReset={() => updateOrganization({ localizacaoCidade: null })}
					resetOptionLabel="NÃO DEFINIDO"
					editable={!!organization.localizacaoEstado}
					required
				/>
			</div>
			<TextInput
				value={organization.telefone || ""}
				label="Telefone ou WhatsApp da loja"
				placeholder="(00) 00000-0000"
				inputType="tel"
				handleChange={(value) => updateOrganization({ telefone: formatToPhone(value) })}
				required
			/>
			{researchAvailable ? (
				<div className="flex flex-col gap-1">
					<TextInput
						value={state.instagram}
						label="Instagram da loja (opcional)"
						placeholder="@sualoja"
						handleChange={(value) => updateOnboarding({ instagram: value })}
					/>
					<p className="text-xs text-muted-foreground">Com o @, achamos sua loja mais rápido e trazemos logo, fotos e produtos.</p>
				</div>
			) : null}
			{researchAvailable ? (
				<p className="text-sm text-muted-foreground">
					Ao continuar, procuramos sua loja no Google Maps e no Instagram para preencher o resto. Você segue respondendo enquanto isso.
				</p>
			) : null}
		</section>
	);
}

/** Jornada ERP: o formulário de sempre, com logo, endereço da loja online e segmento. */
function ErpIdentity({
	state,
	updateOrganization,
	updateOrganizationLogoHolder,
}: Pick<CompanyStageProps, "state" | "updateOrganization" | "updateOrganizationLogoHolder">) {
	// O endereço acompanha o nome até o usuário mexer nele.
	const [slugEdited, setSlugEdited] = useState(() => Boolean(state.organization.slug));
	const previewUrl = state.organizationLogoHolder.previewUrl ?? state.organization.logoUrl ?? null;

	const handleNomeChange = (value: string) => {
		updateOrganization(slugEdited ? { nome: value } : { nome: value, slug: slugifyOrganizationName(value) });
	};

	const handleSlugChange = (value: string) => {
		const typed = value
			.toLowerCase()
			.replace(/\s+/g, "-")
			.replace(/[^a-z0-9-]/g, "");
		setSlugEdited(typed.length > 0);
		updateOrganization({ slug: typed || slugifyOrganizationName(state.organization.nome) });
	};

	return (
		<>
			<section className="flex flex-col gap-4">
				<SectionLabel>Identificação</SectionLabel>
				<div className="flex flex-col gap-4 sm:flex-row sm:items-start">
					<label
						htmlFor="onboarding-logo"
						className="relative flex size-28 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-muted/40 text-muted-foreground transition-colors hover:bg-muted/70"
					>
						{previewUrl ? (
							<Image alt="Logo da organização" fill className="object-cover" src={previewUrl} />
						) : (
							<span className="flex flex-col items-center gap-1 text-center">
								<ImagePlus className="size-5" />
								<span className="text-[11px] font-semibold">Logo</span>
							</span>
						)}
						<input
							id="onboarding-logo"
							type="file"
							accept=".png,.jpeg,.jpg"
							className="absolute inset-0 cursor-pointer opacity-0"
							onChange={(event) => {
								const file = event.target.files?.[0] ?? null;
								updateOrganizationLogoHolder({ file, previewUrl: file ? URL.createObjectURL(file) : null });
							}}
						/>
					</label>
					<div className="flex w-full flex-col gap-3">
						<TextInput
							value={state.organization.nome}
							label="Nome da empresa"
							placeholder="Como sua loja é conhecida"
							handleChange={handleNomeChange}
							required
						/>
						<div className="flex flex-col gap-1">
							<TextInput
								value={state.organization.slug}
								label="Endereço da loja online"
								placeholder="endereco-da-sua-loja"
								handleChange={handleSlugChange}
								handleOnBlur={() => updateOrganization({ slug: slugifyOrganizationName(state.organization.slug) })}
							/>
							<OrganizationSlugFeedback slug={state.organization.slug} onApplySuggestion={(suggestion) => updateOrganization({ slug: suggestion })} />
						</div>
						<TextInput
							value={state.organization.cnpj || ""}
							label="CNPJ"
							placeholder="00.000.000/0000-00"
							handleChange={(value) => updateOrganization({ cnpj: formatToCPForCNPJ(value) })}
							required
						/>
						<div className="grid gap-3 sm:grid-cols-2">
							<TextInput
								value={state.organization.email || ""}
								label="E-mail corporativo"
								placeholder="contato@sualoja.com.br"
								handleChange={(value) => updateOrganization({ email: value })}
							/>
							<TextInput
								value={state.organization.telefone || ""}
								label="Telefone ou WhatsApp"
								placeholder="(00) 00000-0000"
								inputType="tel"
								handleChange={(value) => updateOrganization({ telefone: formatToPhone(value) })}
							/>
						</div>
					</div>
				</div>
			</section>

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
			</section>
		</>
	);
}
