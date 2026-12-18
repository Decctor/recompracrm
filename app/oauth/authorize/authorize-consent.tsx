"use client";

import type { TApproveOauthAuthorizationInput, TApproveOauthAuthorizationOutput } from "@/app/api/oauth/authorize/route";
import { AgentAutonomyOperationCard } from "@/components/Access/AgentAutonomyPolicyControl";
import { BrandLogo } from "@/components/Brand/BrandLogo";
import { ConnectorMark } from "@/components/Brand/ConnectorMark";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
	DEFAULT_AGENT_AUTONOMY_POLICY,
	OAUTH_ORG_MUTATION_OPTIONS,
	sanitizeAutonomyPolicyOnScopeRevocation,
	type TAgentAutonomyOperationKey,
} from "@/lib/access/agent-autonomy";
import { getErrorMessage } from "@/lib/errors";
import type { TAgentAutonomyPolicy } from "@/schemas/access";
import type { TAccessScopeEnum, TAgentAutonomyModeEnum } from "@/schemas/enums";
import { useMutation } from "@tanstack/react-query";
import axios from "axios";
import { CircleCheck, Globe, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

type TScopeDescriptor = { scope: string; label: string; description: string };

type TEligibleOrganization = {
	id: string;
	nome: string;
	permissoesAutonomia: Record<TAgentAutonomyOperationKey, boolean>;
};

// Valor sentinela do Select para o consentimento de plataforma — vira organizationId nulo no
// POST. Ids de organização são UUIDs, então não há colisão possível.
const PLATFORM_ACCESS_VALUE = "__PLATFORM__";

type AuthorizeConsentProps = {
	clientName: string;
	connectorCode: string;
	userName: string;
	organizations: TEligibleOrganization[];
	defaultOrganizationId: string | null;
	organizationScopeDescriptors: TScopeDescriptor[];
	availableOrgMutationScopes: TAccessScopeEnum[];
	organizationMutationScopeDescriptors: TScopeDescriptor[];
	// Nulo quando o usuário não é admin ou a aplicação não comporta platform:* — a opção some.
	platformScopeDescriptors: TScopeDescriptor[] | null;
	// Conjunto do acesso geral COM gestão assistida. Nulo quando a aplicação não comporta mutação.
	platformMutationScopeDescriptors: TScopeDescriptor[] | null;
	authorizationParams: Omit<TApproveOauthAuthorizationInput, "organizationId" | "platformMutations" | "selectedMutationScopes" | "politicaAutonomia">;
};

export function AuthorizeConsent({
	clientName,
	connectorCode,
	userName,
	organizations,
	defaultOrganizationId,
	organizationScopeDescriptors,
	availableOrgMutationScopes,
	organizationMutationScopeDescriptors,
	platformScopeDescriptors,
	platformMutationScopeDescriptors,
	authorizationParams,
}: AuthorizeConsentProps) {
	const [selectedTarget, setSelectedTarget] = useState<string>(defaultOrganizationId ?? (platformScopeDescriptors ? PLATFORM_ACCESS_VALUE : ""));
	// Desligado por padrão: gestão assistida é decisão consciente, nunca herdada do silêncio.
	const [platformMutations, setPlatformMutations] = useState(false);
	// Opt-in explícito de mutações na organização: começa vazio (nada concedido silenciosamente).
	const [selectedMutationScopes, setSelectedMutationScopes] = useState<TAccessScopeEnum[]>([]);
	const [autonomyPolicy, setAutonomyPolicy] = useState<TAgentAutonomyPolicy>({ ...DEFAULT_AGENT_AUTONOMY_POLICY });

	const isPlatformSelected = selectedTarget === PLATFORM_ACCESS_VALUE;
	const selectedOrganization = useMemo(
		() => (isPlatformSelected ? null : (organizations.find((organization) => organization.id === selectedTarget) ?? null)),
		[isPlatformSelected, organizations, selectedTarget],
	);

	const baseOrgScopeSet = useMemo(() => new Set(organizationScopeDescriptors.map((item) => item.scope)), [organizationScopeDescriptors]);
	const availableOrgMutationScopeSet = useMemo(() => new Set<string>(availableOrgMutationScopes), [availableOrgMutationScopes]);
	const effectiveOrgScopeSet = useMemo(
		() => new Set<string>([...baseOrgScopeSet, ...selectedMutationScopes]),
		[baseOrgScopeSet, selectedMutationScopes],
	);

	const availableOrgMutationOptions = useMemo(
		() => OAUTH_ORG_MUTATION_OPTIONS.filter((option) => option.scopes.every((scope) => availableOrgMutationScopeSet.has(scope))),
		[availableOrgMutationScopeSet],
	);

	const effectiveOrgScopeDescriptors = useMemo(() => {
		const extraDescriptors = organizationMutationScopeDescriptors.filter(
			(descriptor) => selectedMutationScopes.includes(descriptor.scope as TAccessScopeEnum) && !baseOrgScopeSet.has(descriptor.scope),
		);
		return [...organizationScopeDescriptors, ...extraDescriptors];
	}, [organizationScopeDescriptors, organizationMutationScopeDescriptors, selectedMutationScopes, baseOrgScopeSet]);

	const scopeDescriptors = isPlatformSelected
		? platformMutations && platformMutationScopeDescriptors
			? platformMutationScopeDescriptors
			: (platformScopeDescriptors ?? organizationScopeDescriptors)
		: effectiveOrgScopeDescriptors;

	// Escrita e autonomia são decididas para uma organização específica: trocar o destino zera tudo,
	// para que nada escolhido para uma empresa seja concedido em outra sem o usuário ver.
	function handleSelectTarget(nextTarget: string) {
		if (nextTarget === selectedTarget) return;
		setSelectedTarget(nextTarget);
		setSelectedMutationScopes([]);
		setPlatformMutations(false);
		setAutonomyPolicy({ ...DEFAULT_AGENT_AUTONOMY_POLICY });
	}

	function handleToggleMutationOption(optionScopes: TAccessScopeEnum[], checked: boolean) {
		if (checked) {
			setSelectedMutationScopes((current) => Array.from(new Set([...current, ...optionScopes])));
			return;
		}
		setSelectedMutationScopes((current) => current.filter((scope) => !optionScopes.includes(scope)));
		setAutonomyPolicy((current) => optionScopes.reduce((policy, scope) => sanitizeAutonomyPolicyOnScopeRevocation(policy, scope).nextPolicy, current));
	}

	function handleChangeAutonomy(operation: TAgentAutonomyOperationKey, mode: TAgentAutonomyModeEnum) {
		setAutonomyPolicy((current) => ({ ...current, [operation]: mode }));
	}

	const { mutate: approve, isPending } = useMutation({
		mutationKey: ["approve-oauth-authorization"],
		mutationFn: async (input: TApproveOauthAuthorizationInput) => {
			const { data } = await axios.post<TApproveOauthAuthorizationOutput>("/api/oauth/authorize", input);
			return data;
		},
		onSuccess: (data) => {
			window.location.assign(data.data.redirectUrl);
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	// Negar não passa pelo servidor: nenhum estado foi criado, só devolve o erro padrão ao cliente.
	function deny() {
		const denyRedirect = new URL(authorizationParams.redirectUri);
		denyRedirect.searchParams.set("error", "access_denied");
		denyRedirect.searchParams.set("error_description", "O usuário negou a autorização.");
		if (authorizationParams.state) denyRedirect.searchParams.set("state", authorizationParams.state);
		window.location.assign(denyRedirect.href);
	}

	return (
		<div className="bg-muted flex min-h-svh flex-col items-center justify-center p-6">
			<div className="flex w-full max-w-lg flex-col gap-6">
				<div className="flex justify-center">
					<BrandLogo lockup="horizontal-badge" tone="color-on-light" className="h-10 w-auto object-contain" />
				</div>
				<Card>
					<CardContent className="flex flex-col gap-6 p-6 sm:p-8">
						<div className="flex flex-col items-center gap-3 text-center">
							<ConnectorMark connectorCode={connectorCode} className="h-10 w-10 text-foreground" />
							<h1 className="text-xl font-semibold text-foreground">Autorizar {clientName}?</h1>
							<p className="text-sm text-muted-foreground">
								As ações desta conexão ficarão registradas sob a responsabilidade de <span className="font-medium text-foreground">{userName}</span>.
							</p>
						</div>

						<div className="flex flex-col gap-2">
							<p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Conectar à organização</p>
							<Select
								items={[
									...organizations.map((organization) => ({ value: organization.id, label: organization.nome })),
									...(platformScopeDescriptors
										? [
												{
													value: PLATFORM_ACCESS_VALUE,
													label: (
														<>
															<span className="flex items-center gap-2">
																<Globe className="h-4 w-4" />
																Acesso geral (plataforma)
															</span>
														</>
													),
												},
											]
										: []),
								]}
								value={selectedTarget}
								onValueChange={(value) => {
									if (value !== null) handleSelectTarget(value);
								}}
								disabled={isPending}
							>
								<SelectTrigger className="w-full">
									<SelectValue placeholder="Escolha a organização" />
								</SelectTrigger>
								<SelectContent>
									<SelectGroup>
										{organizations.map((organization) => (
											<SelectItem key={organization.id} value={organization.id}>
												{organization.nome}
											</SelectItem>
										))}
										{platformScopeDescriptors ? (
											<SelectItem value={PLATFORM_ACCESS_VALUE}>
												<span className="flex items-center gap-2">
													<Globe className="h-4 w-4" />
													Acesso geral (plataforma)
												</span>
											</SelectItem>
										) : null}
									</SelectGroup>
								</SelectContent>
							</Select>
						</div>

						{isPlatformSelected ? (
							<div className="flex flex-col gap-3">
								<div className="flex items-start gap-2 rounded-md border border-amber-500/60 bg-amber-500/10 p-3">
									<TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
									<p className="text-xs text-foreground">
										<span className="font-semibold">Acesso de plataforma:</span> esta conexão enxerga{" "}
										<span className="font-semibold">todas as organizações da base</span>
										{platformMutations ? " e pode gerenciar campanhas nas contas sob gestão assistida" : ", em modo somente leitura"}. Use apenas para operação
										interna.
									</p>
								</div>
								{platformMutationScopeDescriptors ? (
									<label className="flex items-start gap-3 rounded-md border border-border p-3">
										<Checkbox
											checked={platformMutations}
											onCheckedChange={(checked) => setPlatformMutations(checked === true)}
											disabled={isPending}
											className="mt-0.5"
										/>
										<span className="flex flex-col gap-1">
											<span className="text-sm font-medium text-foreground">Gerenciar campanhas das contas gerenciadas</span>
											<span className="text-xs text-muted-foreground">
												Permite criar e ajustar campanhas e templates. Vale apenas para organizações com consultoria ativa e onde você é membro; ativação de
												campanha e envio à Meta continuam exigindo aprovação humana em cada organização.
											</span>
										</span>
									</label>
								) : null}
							</div>
						) : availableOrgMutationOptions.length > 0 && selectedOrganization ? (
							<div className="flex flex-col gap-3">
								<div className="flex flex-col gap-1">
									<p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Ações opcionais (campanhas e templates)</p>
									<p className="text-xs text-muted-foreground">
										Por padrão, esta conexão recebe apenas permissões de leitura. Marque explicitamente as ações de criação, ativação ou envio à Meta que deseja
										liberar.
									</p>
								</div>
								<div className="flex flex-col gap-2.5">
									{availableOrgMutationOptions.map((option) => {
										const includedInBase = option.scopes.every((scope) => baseOrgScopeSet.has(scope));
										const checked = includedInBase || option.scopes.every((scope) => selectedMutationScopes.includes(scope));
										return (
											<div key={option.id} className="flex flex-col gap-2.5 rounded-xl border border-border p-3">
												<label className="flex cursor-pointer items-start gap-3">
													<Checkbox
														checked={checked}
														disabled={isPending || includedInBase}
														onCheckedChange={(next) => handleToggleMutationOption(option.scopes, next === true)}
														className="mt-0.5"
													/>
													<span className="flex flex-col gap-0.5">
														<span className="text-sm font-medium text-foreground">{option.label}</span>
														<span className="text-xs text-muted-foreground">{option.description}</span>
													</span>
												</label>
												{option.autonomyOperation && checked ? (
													<AgentAutonomyOperationCard
														operation={option.autonomyOperation}
														value={autonomyPolicy[option.autonomyOperation]}
														hasScope={effectiveOrgScopeSet.has(option.scopes[0])}
														canEnableAutomatic={selectedOrganization.permissoesAutonomia[option.autonomyOperation]}
														disabled={isPending}
														compact
														onChange={(mode) => handleChangeAutonomy(option.autonomyOperation!, mode)}
													/>
												) : null}
											</div>
										);
									})}
								</div>
							</div>
						) : null}

						<div className="flex flex-col gap-3">
							<p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">A aplicação poderá</p>
							<ul className="flex flex-col gap-2">
								{scopeDescriptors.map((descriptor) => (
									<li key={descriptor.scope} className="flex items-start gap-2">
										<CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#24549C]" />
										<div className="flex flex-col">
											<span className="text-sm font-medium text-foreground">{descriptor.label}</span>
											<span className="text-xs text-muted-foreground">{descriptor.description}</span>
										</div>
									</li>
								))}
							</ul>
						</div>

						<div className="flex flex-col gap-2">
							<Button
								className="bg-[#24549C] text-white hover:bg-[#1e4682]"
								disabled={isPending || !selectedTarget}
								onClick={() =>
									approve({
										...authorizationParams,
										organizationId: isPlatformSelected ? null : selectedTarget,
										platformMutations: isPlatformSelected && platformMutations,
										selectedMutationScopes: isPlatformSelected ? [] : selectedMutationScopes,
										politicaAutonomia: isPlatformSelected || availableOrgMutationOptions.length === 0 ? null : autonomyPolicy,
									})
								}
							>
								{isPending ? "Autorizando..." : "Autorizar"}
							</Button>
							<Button variant="outline" disabled={isPending} onClick={deny}>
								Cancelar
							</Button>
						</div>
						<p className="text-center text-xs text-muted-foreground">
							Você pode ajustar permissões, autonomia ou revogar esta conexão a qualquer momento no painel, em conexões de IA.
						</p>
					</CardContent>
				</Card>
			</div>
		</div>
	);
}
