"use client";

import type { TGetOrganizationCandidatesOutput } from "@/app/api/onboarding/research/candidates/route";
import type { TStartBusinessResearchInput } from "@/app/api/onboarding/research/route";
import TextInput from "@/components/Inputs/TextInput";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { getErrorMessage } from "@/lib/errors";
import { createResearchLogo, startBusinessResearch } from "@/lib/mutations/onboarding-research";
import { normalizeCnpj, titleCase } from "@/lib/onboarding/research/cnpj-company";
import { parseOwnLink } from "@/lib/onboarding/research/own-link";
import type { TResearchProgressEvent } from "@/lib/onboarding/research/research-organization";
import type { TProposalField, TProposalSource } from "@/lib/onboarding/research/setup-proposal";
import { normalizeText } from "@/lib/onboarding/research/text";
import { type useCnpjCompany, useOrganizationCandidates } from "@/lib/queries/onboarding-research";
import { cn } from "@/lib/utils";
import type { TOrganizationResearchStageEnum } from "@/schemas/enums";
import type { TUseOrganizationOnboardingState } from "@/state-hooks/use-organization-onboarding-state";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert, Globe, Loader2, MapPin, Search, Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FaInstagram } from "react-icons/fa";
import { SiGooglemaps } from "react-icons/si";
import { toast } from "sonner";
import type { TUseSetupProposal } from "./use-setup-proposal";

type TCandidate = TGetOrganizationCandidatesOutput["data"]["candidatos"][number];
type TState = TUseOrganizationOnboardingState["state"];
type TResearchInput = TStartBusinessResearchInput["research"];

const SOURCE_LABEL: Record<TProposalSource, string> = {
	GOOGLE_MAPS: "Google Maps",
	INSTAGRAM: "Instagram",
	SITE: "site da empresa",
	RECEITA: "Receita Federal",
	MODELO: "sugestão automática",
};

/** "Encontrado no Google Maps" sob um campo, enquanto ele ainda guarda o valor sugerido. */
export function SourceHint({ field, value }: { field: TProposalField<string> | null; value: string | null | undefined }) {
	if (!field || !value || field.valor !== value) return null;
	const label =
		field.fonte === "MODELO"
			? "Sugestão automática pelo que encontramos"
			: `Encontrado ${field.fonte === "RECEITA" ? "na" : "no"} ${SOURCE_LABEL[field.fonte]}`;
	return (
		<p className="flex items-center gap-1 text-xs text-muted-foreground">
			<Check className="size-3 text-success" />
			{field.fonteUrl ? (
				<a href={field.fonteUrl} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">
					{label}
				</a>
			) : (
				label
			)}
			. Confira e ajuste se precisar.
		</p>
	);
}

/**
 * O que a pesquisa precisa saber da loja, tirado da etapa Empresa. A cidade vem da lista ("SÃO
 * PAULO") e vai para a busca como se escreve ("São Paulo"). O @ informado (opcional) começa a ser
 * lido junto com o Google Maps.
 */
export function companyResearchInput(state: TState, extra: Partial<TResearchInput> = {}): TResearchInput | null {
	const organization = state.organization;
	const nome = organization.nome.trim();
	const cidade = organization.localizacaoCidade?.trim();
	if (!nome || !cidade) return null;
	return {
		nome,
		localizacao: { cidade: titleCase(cidade), estado: organization.localizacaoEstado ?? null, pais: "Brasil" },
		telefone: organization.telefone?.trim() || null,
		cnpj: normalizeCnpj(organization.cnpj ?? ""),
		...parseOwnLink(state.instagram),
		...extra,
	};
}

// ------------------------------------------------------------------ sua loja

const STAGE_LABEL: Partial<Record<TOrganizationResearchStageEnum, string>> = {
	GOOGLE_MAPS: "Google Maps",
	INSTAGRAM: "Instagram",
	SITE: "Site",
	DETALHES: "Detalhes",
};

function lastStageStatus(etapas: TResearchProgressEvent[]) {
	const byStage = new Map<TOrganizationResearchStageEnum, TResearchProgressEvent["status"]>();
	for (const event of etapas) byStage.set(event.etapa, event.status);
	return byStage;
}

type StoreMatchProps = {
	state: TState;
	updateOnboarding: TUseOrganizationOnboardingState["updateOnboarding"];
	research: TUseSetupProposal["research"];
	/** Logo, endereço e links achados, sob a confirmação. */
	children?: React.ReactNode;
};

/**
 * "Sua loja": a pesquisa começou ao sair da etapa Empresa, com CNPJ, nome, cidade e telefone. Aqui
 * a pessoa vê o andamento e, quando acaba, confere o que achamos. Se não é a loja dela (ou não
 * achamos nada), escolhe entre os lugares do Google com esse nome na cidade, ou informa o @ do
 * Instagram ou o site. Tudo opcional: o segmento e o resto da etapa seguem sem isso.
 */
export function StoreMatch({ state, updateOnboarding, research, children }: StoreMatchProps) {
	const queryClient = useQueryClient();
	const view = research.data ?? null;
	const [picking, setPicking] = useState(false);
	const [ownLink, setOwnLink] = useState("");

	const start = useMutation({
		mutationKey: ["start-business-research"],
		mutationFn: startBusinessResearch,
		onSuccess: (result) => {
			queryClient.setQueryData(["business-research-by-id", result.data.id], result.data);
			updateOnboarding({ negocioPesquisadoId: result.data.id });
			setPicking(false);
			setOwnLink("");
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	const restart = (extra: Partial<TResearchInput> = {}) => {
		const input = companyResearchInput(state, extra);
		if (!input) {
			toast.error("Preencha o nome e a cidade da empresa na etapa anterior.");
			return;
		}
		start.mutate({ research: input });
	};

	const applyOwnLink = () => {
		const parsed = parseOwnLink(ownLink);
		if (!parsed) {
			toast.error("Informe o @ do Instagram ou o endereço do site.");
			return;
		}
		restart(parsed);
	};

	const cidade = state.organization.localizacaoCidade ? titleCase(state.organization.localizacaoCidade) : "";
	const nome = state.organization.nome.trim();
	const candidates = useOrganizationCandidates({ nome: picking ? nome : "", cidade: picking ? cidade : "" });

	let body: React.ReactNode;
	if (picking) {
		body = (
			<div className="flex flex-col gap-3">
				{start.isPending ? (
					<p className="flex items-center gap-2 text-sm text-muted-foreground">
						<Loader2 className="size-4 animate-spin" />
						Começando a pesquisa…
					</p>
				) : null}
				<CandidateList
					isLoading={candidates.isFetching && !candidates.data}
					isError={candidates.isError}
					candidatos={candidates.data?.candidatos ?? null}
					cidade={cidade}
					disabled={start.isPending}
					onSelect={(candidate) => restart({ googlePlaceId: candidate.googlePlaceId })}
				/>
				<div className="flex flex-col gap-2 sm:flex-row sm:items-end">
					<div className="grow">
						<TextInput value={ownLink} label="Ou informe o Instagram ou o site" placeholder="@sualoja ou sualoja.com.br" handleChange={setOwnLink} />
					</div>
					<Button type="button" size="sm" className="font-bold" disabled={start.isPending || !ownLink.trim()} onClick={applyOwnLink}>
						PESQUISAR
					</Button>
				</div>
				{view ? (
					<button
						type="button"
						className="self-start text-xs font-semibold text-muted-foreground underline-offset-4 hover:underline"
						onClick={() => setPicking(false)}
					>
						Voltar ao que encontramos
					</button>
				) : null}
			</div>
		);
	} else if (!state.negocioPesquisadoId) {
		body = (
			<div className="flex flex-wrap items-center justify-between gap-3">
				<p className="text-sm text-muted-foreground">Ainda não procuramos sua loja no Google Maps e no Instagram.</p>
				<Button type="button" size="sm" variant="outline" className="font-bold" disabled={start.isPending} onClick={() => restart()}>
					{start.isPending ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
					PROCURAR
				</Button>
			</div>
		);
	} else if (!view) {
		body = research.isError ? (
			<p className="text-sm text-muted-foreground">Não foi possível carregar a pesquisa. Siga normalmente.</p>
		) : (
			<p className="flex items-center gap-2 text-sm text-muted-foreground">
				<Loader2 className="size-4 animate-spin" />
				Carregando…
			</p>
		);
	} else {
		body = (
			<>
				<ResearchStatus view={view} cidade={cidade} onPick={() => setPicking(true)} />
				{children}
			</>
		);
	}

	return (
		<section className="flex flex-col gap-3">
			<p className="text-[11px] font-extrabold tracking-[0.08em] text-muted-foreground uppercase">Sua loja</p>
			<div className="flex flex-col gap-4 rounded-xl border border-border p-4">{body}</div>
		</section>
	);
}

function ResearchStatus({ view, cidade, onPick }: { view: NonNullable<TUseSetupProposal["research"]["data"]>; cidade: string; onPick: () => void }) {
	const statuses = lastStageStatus(view.etapas);
	const stages = (Object.keys(STAGE_LABEL) as TOrganizationResearchStageEnum[]).filter((stage) => statuses.has(stage));
	const perfil = view.resultado?.identidadeConfirmada ? view.resultado.perfil : null;
	const failed = view.status === "FALHOU" && !view.resultado;

	let title: string;
	let message: string;
	let pickLabel: string;
	if (view.emAndamento) {
		title = "Procurando sua loja…";
		message = "No Google Maps e no Instagram. Pode seguir respondendo abaixo; o que acharmos aparece aqui.";
		pickLabel = "Escolher eu mesmo";
	} else if (perfil) {
		title = perfil.nome?.valor ?? view.nome;
		message = perfil.categoria?.valor ? `${perfil.categoria.valor}. É a sua loja?` : "É a sua loja?";
		pickLabel = "Não é a minha loja";
	} else if (failed) {
		title = "Não conseguimos procurar agora";
		message = "Siga normalmente. Dá para tentar de novo.";
		pickLabel = "Procurar de novo";
	} else if (statuses.get("GOOGLE_MAPS") === "FALHOU") {
		// O Maps não respondeu: "não encontramos" afirmaria que a loja não existe lá.
		title = "O Google Maps não respondeu agora";
		message = "Siga normalmente. Dá para procurar de novo ou indicar o Instagram ou o site da loja.";
		pickLabel = "Procurar de novo";
	} else {
		title = "Não encontramos sua loja";
		message = `Nada com esse nome ou telefone no Google Maps${cidade ? ` em ${cidade}` : ""}.`;
		pickLabel = "Procurar de novo";
	}

	return (
		<div className="flex flex-col gap-2">
			<div className="flex items-start gap-3">
				<span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted">
					{view.emAndamento ? (
						<Loader2 className="size-4 animate-spin text-muted-foreground" />
					) : perfil ? (
						<Check className="size-4 text-success" />
					) : (
						<MapPin className="size-4 text-muted-foreground" />
					)}
				</span>
				<div className="flex min-w-0 grow flex-col gap-0.5">
					<span className="truncate text-sm font-bold">{title}</span>
					<span className="text-sm text-muted-foreground">{message}</span>
				</div>
			</div>
			{stages.length && view.emAndamento ? (
				<ul className="flex flex-wrap gap-2">
					{stages.map((stage) => {
						const status = statuses.get(stage);
						return (
							<li
								key={stage}
								className={cn(
									"flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs",
									status === "CONCLUIDA" ? "text-foreground" : "text-muted-foreground",
								)}
							>
								{status === "INICIADA" ? (
									<Loader2 className="size-3 animate-spin" />
								) : status === "CONCLUIDA" ? (
									<Check className="size-3 text-success" />
								) : status === "FALHOU" ? (
									<CircleAlert className="size-3" />
								) : (
									<X className="size-3" />
								)}
								{STAGE_LABEL[stage]}
							</li>
						);
					})}
				</ul>
			) : null}
			<button type="button" className="self-start text-xs font-semibold text-muted-foreground underline-offset-4 hover:underline" onClick={onPick}>
				{pickLabel}
			</button>
		</div>
	);
}

function CandidateList({
	isLoading,
	isError,
	candidatos,
	cidade,
	disabled,
	onSelect,
}: {
	isLoading: boolean;
	isError: boolean;
	candidatos: TCandidate[] | null;
	cidade: string;
	disabled: boolean;
	onSelect: (candidate: TCandidate) => void;
}) {
	if (isLoading)
		return (
			<p className="flex items-center gap-2 text-sm text-muted-foreground">
				<Loader2 className="size-4 animate-spin" />
				Buscando no Google Maps…
			</p>
		);
	if (isError) return <p className="text-sm text-muted-foreground">Não foi possível buscar no Google Maps agora.</p>;
	if (!candidatos) return null;
	if (candidatos.length === 0)
		return <p className="text-sm text-muted-foreground">Nenhuma empresa com esse nome{cidade ? ` em ${cidade}` : ""} no Google Maps.</p>;
	return (
		<div className="flex flex-col gap-2">
			<p className="text-xs font-semibold text-muted-foreground">É uma destas?</p>
			<ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
				{candidatos.map((candidate) => (
					<li key={candidate.googlePlaceId}>
						<button
							type="button"
							disabled={disabled}
							onClick={() => onSelect(candidate)}
							className="flex w-full items-center gap-3 p-3 text-left transition-colors hover:bg-muted/50 disabled:opacity-60"
						>
							<span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
								{candidate.fotoUrl ? (
									// eslint-disable-next-line @next/next/no-img-element -- foto externa do Google, sem domínio fixo para o next/image
									<img src={candidate.fotoUrl} alt="" className="size-full object-cover" referrerPolicy="no-referrer" />
								) : (
									<MapPin className="size-4 text-muted-foreground" />
								)}
							</span>
							<span className="flex min-w-0 grow flex-col">
								<span className="truncate text-sm font-bold">{candidate.nome}</span>
								<span className="truncate text-xs text-muted-foreground">{[candidate.categoria, candidate.endereco].filter(Boolean).join(" · ")}</span>
							</span>
							{candidate.nota !== null ? (
								<span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
									<Star className="size-3 fill-current" />
									{candidate.nota.toLocaleString("pt-BR")}
								</span>
							) : null}
						</button>
					</li>
				))}
			</ul>
		</div>
	);
}

// ------------------------------------------------------------------ CNPJ

/** Situação na Receita sob o campo de CNPJ (a consulta só sai com os dígitos conferidos). */
export function CnpjLookupLine({ company, cnpjDigits }: { company: ReturnType<typeof useCnpjCompany>; cnpjDigits: string | null }) {
	if (!cnpjDigits) return null;
	if (company.isLoading)
		return (
			<p className="flex items-center gap-1 text-xs text-muted-foreground">
				<Loader2 className="size-3 animate-spin" />
				Consultando a Receita Federal…
			</p>
		);
	if (company.isError)
		return (
			<p className="flex items-center gap-1 text-xs text-muted-foreground">
				<CircleAlert className="size-3 text-warning" />
				Não conseguimos consultar a Receita agora. Preencha os campos abaixo e siga.
			</p>
		);
	const empresa = company.data?.empresa;
	if (company.isSuccess && !empresa)
		return (
			<p className="flex items-center gap-1 text-xs text-muted-foreground">
				<CircleAlert className="size-3 text-warning" />
				CNPJ não encontrado na Receita Federal. Confira os números.
			</p>
		);
	if (!empresa) return null;
	const active = empresa.situacao?.toUpperCase() === "ATIVA";
	return (
		<p className="flex items-center gap-1 text-xs text-muted-foreground">
			{active ? <Check className="size-3 text-success" /> : <CircleAlert className="size-3 text-warning" />}
			<span className="truncate">
				{empresa.razaoSocial}
				{empresa.situacao ? ` · ${active ? "Ativa" : `Situação: ${empresa.situacao.toLowerCase()}`}` : ""}
			</span>
		</p>
	);
}

// ------------------------------------------------------------------ achados

type ResearchFindingsProps = {
	state: TState;
	updateOrganization: TUseOrganizationOnboardingState["updateOrganization"];
	proposal: TUseSetupProposal["proposal"];
	researchId: string | null;
};

/** Rua, número e o resto: a cidade e a UF vieram da etapa Empresa e ficam como estão. */
const EMPTY_STREET = {
	localizacaoCep: null,
	localizacaoBairro: null,
	localizacaoLogradouro: null,
	localizacaoNumero: null,
	localizacaoComplemento: null,
};

function formatAddress(address: NonNullable<TUseSetupProposal["proposal"]["endereco"]>["valor"]) {
	const street = [address.logradouro, address.numero].filter(Boolean).join(", ");
	const city = [address.cidade, address.estado].filter(Boolean).join(" - ");
	return [street, address.bairro, city, address.cep].filter(Boolean).join(" · ");
}

const sameCity = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && normalizeText(a).trim() === normalizeText(b).trim();

/**
 * Logo e endereço achados: entram sozinhos quando o cadastro ainda não tem os seus (o endereço, só
 * se for da cidade informada), e a pessoa desliga o que não quiser. O logo é copiado para o nosso
 * Storage antes de entrar (a URL achada expira) e traz a cor da marca.
 */
export function ResearchFindings({ state, updateOrganization, proposal, researchId }: ResearchFindingsProps) {
	const { endereco, logo, instagram, site } = proposal;
	const addressApplied = !!endereco?.valor.logradouro && state.organization.localizacaoLogradouro === endereco.valor.logradouro;
	const [logoUrlApplied, setLogoUrlApplied] = useState<string | null>(null);
	const logoApplied = !!logoUrlApplied && state.organization.logoUrl === logoUrlApplied;
	const dismissed = useRef<{ endereco: boolean; logo: string | null }>({ endereco: false, logo: null });

	const copyLogo = useMutation({
		mutationKey: ["create-research-logo"],
		mutationFn: createResearchLogo,
		onSuccess: (result) => {
			setLogoUrlApplied(result.data.logoUrl);
			updateOrganization({ logoUrl: result.data.logoUrl, ...result.data.cores });
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	const applyAddress = (on: boolean) => {
		if (!endereco) return;
		dismissed.current.endereco = !on;
		const value = endereco.valor;
		updateOrganization(
			on
				? {
						localizacaoCep: value.cep,
						localizacaoBairro: value.bairro,
						localizacaoLogradouro: value.logradouro,
						localizacaoNumero: value.numero,
						localizacaoComplemento: value.complemento,
					}
				: EMPTY_STREET,
		);
	};

	const applyLogo = (on: boolean) => {
		if (!researchId) return;
		if (on) {
			dismissed.current.logo = null;
			copyLogo.mutate({ researchId });
			return;
		}
		dismissed.current.logo = researchId;
		updateOrganization({ logoUrl: null, corPrimaria: null, corPrimariaForeground: null });
	};

	// Entram sozinhos só onde o cadastro ainda está vazio, e uma vez: desligar vale até a próxima pesquisa.
	useEffect(() => {
		if (!endereco || dismissed.current.endereco || state.organization.localizacaoLogradouro) return;
		if (sameCity(endereco.valor.cidade, state.organization.localizacaoCidade)) applyAddress(true);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [endereco]);
	const logoTriedFor = useRef<string | null>(null);
	useEffect(() => {
		if (!logo || !researchId || logoTriedFor.current === researchId || dismissed.current.logo === researchId) return;
		if (state.organization.logoUrl || state.organizationLogoHolder.file) return;
		logoTriedFor.current = researchId;
		copyLogo.mutate({ researchId });
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [logo, researchId]);

	if (!endereco && !logo && !instagram && !site) return null;

	return (
		<ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
			{logo ? (
				<li className="flex items-center gap-3 p-3">
					<span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-background">
						{/* eslint-disable-next-line @next/next/no-img-element -- logo externo (pré-visualização) ou do nosso Storage */}
						<img
							src={logoApplied && state.organization.logoUrl ? state.organization.logoUrl : logo.valor}
							alt="Logo encontrado"
							className="size-full object-contain"
							referrerPolicy="no-referrer"
						/>
					</span>
					<span className="flex min-w-0 grow flex-col gap-0.5">
						<span className="text-sm font-bold">Logo</span>
						<span className="flex items-center gap-2 text-xs text-muted-foreground">
							Do {SOURCE_LABEL[logo.fonte]}
							{logoApplied && state.organization.corPrimaria ? (
								<>
									<span>· cor da marca</span>
									<span className="inline-block size-3 rounded-full border border-border" style={{ backgroundColor: state.organization.corPrimaria }} />
								</>
							) : null}
						</span>
					</span>
					{copyLogo.isPending ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : null}
					<Switch checked={logoApplied} disabled={copyLogo.isPending} onCheckedChange={applyLogo} aria-label="Usar este logo" />
				</li>
			) : null}
			{endereco ? (
				<li className="flex items-center gap-3 p-3">
					<span className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted">
						<SiGooglemaps className="size-5 text-muted-foreground" />
					</span>
					<span className="flex min-w-0 grow flex-col gap-0.5">
						<span className="text-sm font-bold">Endereço</span>
						<span className="text-xs text-muted-foreground">{formatAddress(endereco.valor)}</span>
					</span>
					<Switch checked={addressApplied} disabled={!endereco.valor.logradouro} onCheckedChange={applyAddress} aria-label="Usar este endereço" />
				</li>
			) : null}
			{instagram || site ? (
				<li className="flex flex-wrap items-center gap-x-4 gap-y-1 p-3 text-sm">
					{instagram ? (
						<a
							href={`https://instagram.com/${instagram.valor}`}
							target="_blank"
							rel="noreferrer"
							className="flex items-center gap-1.5 font-semibold underline-offset-4 hover:underline"
						>
							<FaInstagram className="size-4" />@{instagram.valor}
						</a>
					) : null}
					{site ? (
						<a
							href={site.valor}
							target="_blank"
							rel="noreferrer"
							className="flex min-w-0 items-center gap-1.5 font-semibold underline-offset-4 hover:underline"
						>
							<Globe className="size-4 shrink-0" />
							<span className="truncate">{site.valor.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</span>
						</a>
					) : null}
				</li>
			) : null}
		</ul>
	);
}
