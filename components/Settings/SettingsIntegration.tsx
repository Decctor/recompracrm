import { Button } from "@/components/ui/button";
import { ImportProgress } from "@/app/onboarding/_components/shared/ImportProgress";
import { useOnboardingReadiness } from "@/lib/queries/onboarding";
import type { TAuthSessionIntegrationSummary, TAuthUserSession } from "@/lib/authentication/types";
import { getErrorMessage } from "@/lib/errors";
import { deleteIntegration } from "@/lib/mutations/integrations";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, Calendar, CheckCircle2, LinkIcon, RefreshCcw, Settings2, Store, Unlink } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "sonner";

import { appRoutes } from "@/lib/navigation/routes";
import { formatDateAsLocale } from "@/lib/formatting";
import { DATA_SOURCE_INTEGRATION_PROVIDERS, type TDataSourceIntegrationProvider } from "@/lib/integrations/data-source-providers";
import { isDataSourceIntegrationSummary, useDataSourceIntegrationConnect } from "@/lib/integrations/use-data-source-integration-connect";
import { cn } from "@/lib/utils";
import { Chip } from "../ui/chip";

const INTEGRATIONS = DATA_SOURCE_INTEGRATION_PROVIDERS;

type SettingsIntegrationProps = {
	user: TAuthUserSession["user"];
	membership: NonNullable<TAuthUserSession["membership"]>;
};

export default function SettingsIntegration({ membership }: SettingsIntegrationProps) {
	const { data: onboardingReadiness } = useOnboardingReadiness();

	const { connect, reconnect, canManage, activeConnections, connectDialogs } = useDataSourceIntegrationConnect({ membership });

	const inactiveConnections = membership.organizacao.integracoes.filter(
		(integration) => !integration.ativo && isDataSourceIntegrationSummary(integration),
	);
	const poiSalesRegistrationEnabled = membership.organizacao.poiConfiguracao?.vendas.registroAtivo ?? activeConnections.length === 0;

	// Disconnect Mutation — soft delete por conexão (D9). A linha permanece como identidade
	// histórica da conta e proveniência das vendas.
	const disconnectIntegrationMutation = useMutation({
		mutationFn: async (integrationId: string) => deleteIntegration({ id: integrationId }),
		onSuccess: () => {
			toast.success("Integração desconectada com sucesso!");
			setTimeout(() => {
				window.location.reload();
			}, 2000);
		},
		onError: (error) => {
			toast.error(getErrorMessage(error));
		},
	});

	const handleDisconnect = (integration: TAuthSessionIntegrationSummary) => {
		const isLastActiveDataSource = activeConnections.length === 1;
		// R12: desconectar a última fonte NÃO religa o registro de vendas do POI automaticamente
		// (D8) — o operador precisa saber e decidir.
		const warning = isLastActiveDataSource
			? "Tem certeza que deseja desconectar? Essa ação irá interromper a sincronização de dados.\n\nAtenção: esta é a última fonte de dados ativa e o registro de vendas pelo Ponto de Interação NÃO será reativado automaticamente — ative-o nas Regras do ponto, no hub do Ponto de Interação, se desejar."
			: "Tem certeza que deseja desconectar? Essa ação irá interromper a sincronização de dados desta conexão.";
		if (confirm(warning)) {
			disconnectIntegrationMutation.mutate(integration.id);
		}
	};

	return (
		<div className="flex w-full flex-col gap-3">
			{onboardingReadiness ? <ImportProgress integrations={onboardingReadiness.fonteDados.integracoes} /> : null}
			{/* Header Section */}
			<div className="flex flex-col lg:flex-row items-center justify-between border-b pb-4">
				<div className="space-y-1">
					<h2 className="text-xl font-semibold tracking-tight">Configuração de Integração</h2>
					<p className="text-sm text-muted-foreground">Conecte uma ou mais fontes de dados — inclusive mais de uma conta do mesmo provedor.</p>
				</div>
			</div>

			{activeConnections.length > 0 ? (
				<div className="flex w-full flex-col gap-3">
					{activeConnections.map((connection) => {
						const integrationDetails = INTEGRATIONS.find((item) => item.id === connection.tipo);
						if (!integrationDetails) return null;
						return (
							<ActiveIntegrationCard
								key={connection.id}
								connection={connection}
								integrationDetails={integrationDetails}
								handleDisconnect={() => handleDisconnect(connection)}
								disconnectIsLoading={disconnectIntegrationMutation.isPending}
							/>
						);
					})}
				</div>
			) : null}

			{activeConnections.length === 0 && !poiSalesRegistrationEnabled ? (
				<div className="flex w-full items-center gap-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2">
					<AlertTriangle className="h-4 w-4 min-w-4 text-amber-600" />
					<p className="text-sm text-amber-700 dark:text-amber-400">
						Nenhum canal de vendas ativo: não há fonte de dados conectada e o registro de vendas pelo Ponto de Interação está desativado.{" "}
						<Link href={appRoutes.sales.pointOfInteractionRules()} className="font-semibold underline">
							Ativar nas Regras do ponto
						</Link>
					</p>
				</div>
			) : null}

			<div className="w-full flex items-center flex-wrap gap-x-6 gap-y-4">
				{INTEGRATIONS.map((integration) => {
					const brandColor = integration.brandColor;
					const activeCount = activeConnections.filter((connection) => connection.tipo === integration.id).length;

					return (
						<div
							key={integration.id}
							role="button"
							tabIndex={0}
							className="w-[450px] cursor-pointer bg-card border border-border flex flex-col gap-3 px-3 py-4 rounded-xl shadow-2xs"
							onClick={() => connect(integration.id)}
							onKeyDown={(e) => {
								if (e.key === "Enter" || e.key === " ") {
									e.preventDefault();
									connect(integration.id);
								}
							}}
						>
							<div className="mb-6 flex items-start justify-between">
								<div className="relative h-12 w-32">
									{integration.logo ? (
										<Image src={integration.logo} alt={integration.nome} fill className="object-contain object-left" />
									) : (
										<div className="flex h-12 w-12 items-center justify-center rounded-lg text-lg font-bold text-white" style={{ backgroundColor: brandColor }}>
											{integration.nome.slice(0, 2)}
										</div>
									)}
								</div>
								{activeCount > 0 ? (
									<Chip.Root variant="success" size="sm">
										<Chip.Label>{activeCount > 1 ? `${activeCount} CONEXÕES ATIVAS` : "1 CONEXÃO ATIVA"}</Chip.Label>
									</Chip.Root>
								) : null}
							</div>
							<div className="w-full flex flex-col gap-1.5">
								<h3 className="w-full text-start font-semibold text-lg">{integration.nome}</h3>
								<p className="text-sm text-muted-foreground leading-relaxed">{integration.descricao}</p>
								<Button
									variant="default"
									size="fit"
									className={cn("flex items-center gap-1.5 px-3 py-2 rounded-xl self-end font-bold", integration.brandClassName)}
									onClick={(e) => {
										e.stopPropagation();
										connect(integration.id);
									}}
								>
									<LinkIcon className="h-4 w-4" />
									{activeCount > 0 ? "CONECTAR OUTRA CONTA" : integration.buttonText}
								</Button>
							</div>
						</div>
					);
				})}
			</div>

			{inactiveConnections.length > 0 ? (
				<div className="flex w-full flex-col gap-2">
					<h3 className="text-sm font-semibold text-muted-foreground">Conexões desativadas</h3>
					{inactiveConnections.map((connection) => {
						const integrationDetails = INTEGRATIONS.find((item) => item.id === connection.tipo);
						if (!integrationDetails) return null;
						const connectionLabel = connection.apelido ?? (connection.refExterno ? `Conta ${connection.refExterno}` : null);
						return (
							<div key={connection.id} className="flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2">
								<div className="flex items-center gap-2">
									<span className="text-sm font-semibold">{integrationDetails.nome}</span>
									{connectionLabel ? <span className="text-sm text-muted-foreground">— {connectionLabel}</span> : null}
								</div>
								<Button variant="outline" size="sm" disabled={!canManage} onClick={() => reconnect(connection)}>
									<RefreshCcw className="h-4 w-4 min-h-4 min-w-4" />
									RECONECTAR
								</Button>
							</div>
						);
					})}
					<p className="text-xs text-muted-foreground">
						Reconectar reativa a mesma conexão — as vendas já importadas continuam vinculadas a ela. Conectar pela lista acima cria uma conexão nova.
					</p>
				</div>
			) : null}

			{/* As regras do ponto (registro de vendas, identificação, cadastro) moram no hub do ponto, ao
			lado de onde o efeito aparece. Aqui fica só o estado do registro de vendas — ele é um canal de
			vendas, como as integrações acima — e o caminho até lá. */}
			<div className="flex w-full flex-col gap-3 rounded-xl border border-border bg-card px-3 py-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
				<div className="flex items-start gap-3">
					<span aria-hidden="true" className="flex h-9 w-9 min-w-9 items-center justify-center rounded-xl bg-info-surface text-info-surface-foreground">
						<Store className="h-4.5 w-4.5" />
					</span>
					<div className="flex flex-col gap-1">
						<div className="flex flex-wrap items-center gap-2">
							<h3 className="font-semibold">Ponto de Interação</h3>
							<Chip.Root variant={poiSalesRegistrationEnabled ? "success" : "muted"} size="sm">
								<Chip.Label>{poiSalesRegistrationEnabled ? "REGISTRA VENDAS" : "SÓ CASHBACK"}</Chip.Label>
							</Chip.Root>
						</div>
						<p className="text-sm text-muted-foreground">
							O registro de vendas de balcão, a identificação do cliente e o cadastro no totem e no celular ficam nas Regras do ponto, no hub do Ponto de
							Interação.
						</p>
					</div>
				</div>
				<Button variant="outline" size="sm" className="shrink-0" asChild>
					<Link href={appRoutes.sales.pointOfInteractionRules()}>
						<Settings2 className="h-4 w-4 min-h-4 min-w-4" />
						REGRAS DO PONTO
					</Link>
				</Button>
			</div>

			{connectDialogs}
		</div>
	);
}

type ActiveIntegrationCardProps = {
	connection: TAuthSessionIntegrationSummary;
	integrationDetails: TDataSourceIntegrationProvider;
	handleDisconnect: () => void;
	disconnectIsLoading: boolean;
};
function ActiveIntegrationCard({ connection, integrationDetails, handleDisconnect, disconnectIsLoading }: ActiveIntegrationCardProps) {
	const connectionLabel = connection.apelido ?? (connection.refExterno ? `Conta ${connection.refExterno}` : null);
	return (
		<div className="bg-card border-border flex w-full flex-col sm:flex-row gap-3 rounded-xl border px-3 py-4 shadow-2xs h-full">
			<div className="flex items-center justify-center">
				<div className="relative w-20 h-20 lg:h-20 lg:w-20 lg:min-h-20 lg:min-w-20 overflow-hidden rounded-lg">
					{integrationDetails.logo ? (
						<Image src={integrationDetails.logo} alt={integrationDetails.nome} fill={true} objectFit="contain" />
					) : (
						<div
							className="flex h-full w-full items-center justify-center rounded-lg text-lg font-bold text-white"
							style={{ backgroundColor: integrationDetails.brandColor }}
						>
							{integrationDetails.nome.slice(0, 2)}
						</div>
					)}
				</div>
			</div>
			<div className="flex h-full grow flex-col gap-1.5">
				<div className="w-full flex items-center justify-between gap-2 flex-col lg:flex-row">
					<div className="flex items-center gap-2">
						<h1 className="text-sm font-bold">{integrationDetails.nome}</h1>
						{connectionLabel ? <span className="text-sm text-muted-foreground">— {connectionLabel}</span> : null}
					</div>
					<div className="flex items-center gap-3">
						{connection.status === "CONECTADO" ? (
							<Chip.Root variant="success" size="md">
								<Chip.Icon>
									<CheckCircle2 className="w-4 h-4 min-w-4 min-h-4" />
								</Chip.Icon>
								<Chip.Label>CONECTADO</Chip.Label>
							</Chip.Root>
						) : (
							<Chip.Root variant="destructive" size="md">
								<Chip.Icon>
									<AlertTriangle className="w-4 h-4 min-w-4 min-h-4" />
								</Chip.Icon>
								<Chip.Label>{connection.status}</Chip.Label>
							</Chip.Root>
						)}

						<Button variant="ghost-destructive" size="sm" onClick={handleDisconnect} disabled={disconnectIsLoading}>
							<Unlink className="w-4 h-4 min-w-4 min-h-4" />
						</Button>
					</div>
				</div>
				<div className="grow w-full flex flex-col gap-1.5">
					<p className="text-sm text-foreground/80">{integrationDetails.descricao}</p>
				</div>
				<div className="w-full flex items-center justify-end gap-2 flex-col lg:flex-row">
					<div className="flex items-center gap-1.5">
						<Calendar className="w-4 h-4 min-w-4 min-h-4" />
						<p className="text-sm tracking-tight">
							{connection.dataUltimaSincronizacao
								? `Última sincronização: ${formatDateAsLocale(connection.dataUltimaSincronizacao)}`
								: "Nenhuma sincronização recente"}
						</p>
					</div>
				</div>
			</div>
		</div>
	);
}
