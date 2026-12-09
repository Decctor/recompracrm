"use client";

import { Button } from "@/components/ui/button";
import type { TOnboardingReadiness } from "@/lib/onboarding/readiness";
import type { TOnboardingSetupProposal } from "@/lib/onboarding/research/setup-proposal";
import type { TOrganizationIntegrationTypeEnum } from "@/schemas/enums";
import BlingLogo from "@/utils/images/integrations/bling-logo.png";
import CardapioWebLogo from "@/utils/images/integrations/cardapio-web.png";
import IfoodLogo from "@/utils/images/integrations/ifood-logo.png";
import NuvemshopLogo from "@/utils/images/integrations/nuvemshop-logo.png";
import { Plug, Sparkles, Store } from "lucide-react";
import Image, { type StaticImageData } from "next/image";
import { ChoiceList } from "../shared/ChoiceList";
import { ReadinessPill } from "../shared/ReadinessPill";

type TDataSourceMode = "INTEGRACAO" | "POI" | "DEPOIS";

type DataSourceStageProps = {
	mode: TDataSourceMode | null;
	onChangeMode: (mode: TDataSourceMode) => void;
	readiness: TOnboardingReadiness | null;
	/** Plataformas vistas nos links que a empresa publicou (pesquisa da etapa Empresa). */
	researchedPlatforms?: TOnboardingSetupProposal["plataformas"];
};

const OAUTH_INTEGRATIONS: { key: string; nome: string; descricao: string; logo: StaticImageData; authUrl: string }[] = [
	{
		key: "BLING",
		nome: "Bling",
		descricao: "ERP para varejo e e-commerce. Vendas e clientes entram automaticamente.",
		logo: BlingLogo,
		authUrl: "/api/integrations/bling/auth?redirectTo=/onboarding",
	},
	{
		key: "NUVEM-SHOP",
		nome: "Nuvemshop",
		descricao: "Loja online. Pedidos e clientes da sua loja entram automaticamente.",
		logo: NuvemshopLogo,
		authUrl: "/api/integrations/nuvemshop/auth?redirectTo=/onboarding",
	},
];

const INTEGRATION_STATUS_LABEL = { CONECTADO: "Conectada", EXPIRADO: "Expirada", ERRO: "Com erro" } as const;

/** Plataformas que a pesquisa reconhece. As de OAuth conectam daqui; as demais, em Integrações. */
const RESEARCHED_PLATFORMS: Partial<Record<TOrganizationIntegrationTypeEnum, { nome: string; logo: StaticImageData }>> = {
	"NUVEM-SHOP": { nome: "Nuvemshop", logo: NuvemshopLogo },
	IFOOD: { nome: "iFood", logo: IfoodLogo },
	"CARDAPIO-WEB": { nome: "Cardápio Web", logo: CardapioWebLogo },
};

function ResearchedPlatformsNotice({
	platforms,
	connectedTypes,
	onChangeMode,
}: {
	platforms: TOnboardingSetupProposal["plataformas"];
	connectedTypes: Set<string>;
	onChangeMode: (mode: TDataSourceMode) => void;
}) {
	const pending = platforms.filter((platform) => RESEARCHED_PLATFORMS[platform.tipo] && !connectedTypes.has(platform.tipo));
	if (!pending.length) return null;
	return (
		<section className="flex flex-col gap-3 rounded-xl border border-border p-4">
			<p className="flex items-center gap-2 text-sm font-bold">
				<Sparkles className="size-4" />
				Encontramos sua loja {pending.length > 1 ? "nestas plataformas" : "nesta plataforma"}
			</p>
			<ul className="flex flex-col gap-3">
				{pending.map((platform) => {
					const info = RESEARCHED_PLATFORMS[platform.tipo]!;
					const oauth = OAUTH_INTEGRATIONS.find((integration) => integration.key === platform.tipo);
					return (
						<li key={platform.tipo} className="flex items-center gap-4">
							<span className="relative flex h-10 w-16 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
								<Image src={info.logo} alt={info.nome} fill className="object-contain p-1.5" />
							</span>
							<span className="flex min-w-0 grow flex-col gap-0.5">
								<a href={platform.url} target="_blank" rel="noreferrer" className="text-sm font-bold underline-offset-4 hover:underline">
									{info.nome}
								</a>
								<span className="text-sm leading-snug text-muted-foreground">
									{oauth ? "Conecte para os pedidos e clientes entrarem sozinhos." : "Dá para conectar depois, em Integrações, sem perder nada."}
								</span>
							</span>
							{oauth ? (
								<Button asChild size="sm" className="shrink-0 font-bold" onClick={() => onChangeMode("INTEGRACAO")}>
									<a href={oauth.authUrl}>Conectar</a>
								</Button>
							) : null}
						</li>
					);
				})}
			</ul>
		</section>
	);
}

export function DataSourceStage({ mode, onChangeMode, readiness, researchedPlatforms = [] }: DataSourceStageProps) {
	const integrations = readiness?.fonteDados.integracoes ?? [];
	const connectedTypes = new Set(integrations.map((integration) => integration.tipo));

	return (
		<div className="flex w-full max-w-[640px] flex-col gap-6">
			<ResearchedPlatformsNotice platforms={researchedPlatforms} connectedTypes={connectedTypes} onChangeMode={onChangeMode} />
			<ChoiceList<TDataSourceMode>
				label="Fonte de vendas"
				value={mode}
				onChange={onChangeMode}
				options={[
					{
						value: "INTEGRACAO",
						titulo: "Conectar o sistema que já uso",
						descricao: "ERP ou loja online. O histórico recente é importado em segundo plano e as novas vendas chegam sozinhas.",
						icon: <Plug />,
					},
					{
						value: "POI",
						titulo: "Registrar no balcão",
						descricao: "Pelo Ponto de Interação, no tablet ou celular, a partir do telefone do cliente. Sem integração agora.",
						icon: <Store />,
					},
				]}
			/>

			{mode === "INTEGRACAO" ? (
				<section className="flex flex-col gap-3">
					<p className="text-[11px] font-extrabold tracking-[0.08em] text-muted-foreground uppercase">Sistemas disponíveis</p>
					<ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
						{OAUTH_INTEGRATIONS.map((integration) => {
							const connected = integrations.find((row) => row.tipo === integration.key);
							return (
								<li key={integration.key} className="flex items-center gap-4 p-4">
									<span className="relative flex h-10 w-16 shrink-0 items-center justify-center rounded-lg border border-border bg-background p-1.5">
										<Image src={integration.logo} alt={integration.nome} fill className="object-contain p-1.5" />
									</span>
									<span className="flex min-w-0 grow flex-col gap-0.5">
										<span className="flex items-center gap-2">
											<span className="text-sm font-bold">{integration.nome}</span>
											{connected ? (
												<ReadinessPill tone={connected.status === "CONECTADO" ? "ok" : "falhou"}>{INTEGRATION_STATUS_LABEL[connected.status]}</ReadinessPill>
											) : null}
										</span>
										<span className="text-sm leading-snug text-muted-foreground">{integration.descricao}</span>
									</span>
									<Button asChild size="sm" variant={connected ? "outline" : "default"} className="shrink-0 font-bold">
										<a href={integration.authUrl}>{connected ? "Reconectar" : "Conectar"}</a>
									</Button>
								</li>
							);
						})}
					</ul>
					<p className="text-xs text-muted-foreground">
						Online Software, Cardápio Web, iFood e ERP Flex podem ser conectados depois, em Configurações.
						{connectedTypes.size > 0 ? " Você pode continuar enquanto a importação anda." : ""}
					</p>
				</section>
			) : null}

			{mode === "POI" ? (
				<div className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
					<p>
						Você registra vendas e cashback no balcão, começando pelo telefone do cliente. O QR Code de acesso do Ponto de Interação já fica pronto no
						painel. Se conectar um sistema depois, as duas fontes convivem.
					</p>
				</div>
			) : null}
		</div>
	);
}
