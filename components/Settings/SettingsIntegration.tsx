import { Button } from "@/components/ui/button";
import { ImportProgress } from "@/app/onboarding/_components/shared/ImportProgress";
import { useOnboardingReadiness } from "@/lib/queries/onboarding";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import type { TAuthSessionIntegrationSummary, TAuthUserSession } from "@/lib/authentication/types";
import { NATIVE_CUSTOM_FIELD_LIST } from "@/lib/custom-fields/native-catalog";
import { getErrorMessage } from "@/lib/errors";
import { createCustomField } from "@/lib/mutations/custom-fields";
import { deleteIntegration } from "@/lib/mutations/integrations";
import { updateOrganization } from "@/lib/mutations/organizations";
import { useMutation } from "@tanstack/react-query";
import { useCashbackProgram } from "@/lib/queries/cashback-programs";
import { useCustomFields } from "@/lib/queries/custom-fields";
import { AlertTriangle, Calendar, CheckCircle2, ChevronDown, ChevronUp, LinkIcon, Plus, RefreshCcw, Settings2, Unlink, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { resolvePoiIdentificationKey } from "@/lib/point-of-interaction/identification";
import type { TPoiIdentificationKeyEnum, TPoiRegistrationFlowEnum } from "@/schemas/enums";
import {
	CUSTOM_FIELD_TYPE_LABELS,
	POI_IDENTIFICATION_KEY_LABELS,
	POI_REGISTRATION_FLOW_LABELS,
	PoiIdentificationKeyEnum,
	PoiRegistrationFlowEnum,
} from "@/schemas/enums";
import type { TOrganizationPoiConfig, TStoredPoiRegistrationConfig } from "@/schemas/organizations";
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
	const permissions = membership.permissoes.empresa;
	const canEdit = permissions.editar;

	const { connect, reconnect, canManage, activeConnections, connectDialogs } = useDataSourceIntegrationConnect({ membership });

	const inactiveConnections = membership.organizacao.integracoes.filter(
		(integration) => !integration.ativo && isDataSourceIntegrationSummary(integration),
	);
	const poiSalesRegistrationEnabled = membership.organizacao.poiConfiguracao?.vendas.registroAtivo ?? activeConnections.length === 0;
	// Espelho somente-leitura da permissão de resgate pelo POI: ela pertence ao programa de cashback
	// (a atualização exige o payload inteiro do programa + recompensas), então aqui só informamos e
	// apontamos para o lugar certo de editar.
	const { data: cashbackProgram } = useCashbackProgram();
	const poiRedemptionEnabled = cashbackProgram?.resgatePermitirViaPontoIntegracao ?? null;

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

	// `poiConfiguracao` é gravada como jsonb inteiro (a rota não faz merge por chave), então toda
	// escrita parte da configuração atual e troca só a chave que mudou.
	const poiConfig = membership.organizacao.poiConfiguracao;
	const poiSalesConfig = poiConfig?.vendas;
	const poiSellerCollectionEnabled = poiSalesConfig?.coletaVendedor === true;
	const poiIdentificationKey = resolvePoiIdentificationKey(poiConfig);

	const enablePoiSalesRegistrationMutation = useMutation({
		mutationFn: async (registroAtivo: boolean) =>
			updateOrganization({
				organization: { poiConfiguracao: { ...poiConfig, vendas: { ...poiSalesConfig, registroAtivo } } },
			}),
		onSuccess: () => {
			toast.success("Configuração do Ponto de Interação atualizada com sucesso!");
			setTimeout(() => {
				window.location.reload();
			}, 1500);
		},
		onError: (error) => {
			toast.error(getErrorMessage(error));
		},
	});

	const enablePoiSellerCollectionMutation = useMutation({
		mutationFn: async (coletaVendedor: boolean) =>
			updateOrganization({
				organization: {
					poiConfiguracao: { ...poiConfig, vendas: { registroAtivo: poiSalesRegistrationEnabled, coletaVendedor } },
				},
			}),
		onSuccess: () => {
			toast.success("Configuração do Ponto de Interação atualizada com sucesso!");
			setTimeout(() => {
				window.location.reload();
			}, 1500);
		},
		onError: (error) => {
			toast.error(getErrorMessage(error));
		},
	});

	const updatePoiIdentificationKeyMutation = useMutation({
		mutationFn: async (chave: TPoiIdentificationKeyEnum) =>
			updateOrganization({
				organization: {
					poiConfiguracao: { ...poiConfig, vendas: { ...poiSalesConfig, registroAtivo: poiSalesRegistrationEnabled }, identificacao: { chave } },
				},
			}),
		onSuccess: () => {
			toast.success("Identificação do Ponto de Interação atualizada com sucesso!");
			setTimeout(() => {
				window.location.reload();
			}, 1500);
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
			? 'Tem certeza que deseja desconectar? Essa ação irá interromper a sincronização de dados.\n\nAtenção: esta é a última fonte de dados ativa e o registro de vendas pelo Ponto de Interação NÃO será reativado automaticamente — ative-o no bloco "Ponto de Interação" abaixo, se desejar.'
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
						Nenhum canal de vendas ativo: não há fonte de dados conectada e o registro de vendas pelo Ponto de Interação está desativado.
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

			{/* Ponto de Interação — registro de vendas explícito (D8): destrava o caso "fonte de dados
			ativa + coleta local de balcão via POI". */}
			<div className="flex w-full flex-col gap-2 rounded-xl border border-border bg-card px-3 py-4 shadow-2xs">
				<div className="flex items-center justify-between gap-3">
					<div className="space-y-1">
						<h3 className="font-semibold">Ponto de Interação — registro de vendas</h3>
						<p className="text-sm text-muted-foreground">
							Quando ativo, transações no Ponto de Interação criam vendas internas (com cashback, campanhas e métricas). Pode ficar ativo mesmo com
							integrações conectadas — ideal para registrar vendas de balcão.
						</p>
					</div>
					<Switch
						checked={poiSalesRegistrationEnabled}
						disabled={!canEdit || enablePoiSalesRegistrationMutation.isPending}
						onCheckedChange={(checked) => enablePoiSalesRegistrationMutation.mutate(checked)}
					/>
				</div>

				{/* Só faz sentido com venda registrada: sem venda, não há a quem creditar. */}
				{poiSalesRegistrationEnabled ? (
					<div className="flex items-center justify-between gap-3 border-t border-border pt-3">
						<div className="flex flex-col gap-1">
							<span className="text-sm font-semibold">Perguntar quem fez a venda</span>
							<p className="text-sm text-muted-foreground">
								Na confirmação da venda, o operador escolhe o vendedor pelo avatar antes de digitar a senha. A venda (metas, rankings) fica com o vendedor
								escolhido; a senha continua identificando quem fez a operação. Sem escolha, a venda fica com o operador.
							</p>
						</div>
						<Switch
							checked={poiSellerCollectionEnabled}
							disabled={!canEdit || enablePoiSellerCollectionMutation.isPending}
							onCheckedChange={(checked) => enablePoiSellerCollectionMutation.mutate(checked)}
						/>
					</div>
				) : null}

				<div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
					<div className="flex flex-col gap-1">
						<span className="text-sm font-semibold">Identificar o cliente por</span>
						<p className="text-sm text-muted-foreground">
							Vale para o totem, o celular e a nova transação do painel. Por CPF/CNPJ, o cliente digita o documento para entrar; o telefone continua
							obrigatório no cadastro, porque é por ele que o clube manda os avisos.
						</p>
					</div>
					<div className="flex items-center gap-1.5">
						{PoiIdentificationKeyEnum.options.map((chave) => (
							<Button
								key={chave}
								size="sm"
								variant={poiIdentificationKey === chave ? "default" : "outline"}
								disabled={!canEdit || updatePoiIdentificationKeyMutation.isPending}
								onClick={() => {
									if (chave !== poiIdentificationKey) updatePoiIdentificationKeyMutation.mutate(chave);
								}}
							>
								{POI_IDENTIFICATION_KEY_LABELS[chave].toUpperCase()}
							</Button>
						))}
					</div>
				</div>

				{poiRedemptionEnabled !== null ? (
					<div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
						<div className="flex flex-col gap-1">
							<div className="flex items-center gap-2">
								<span className="text-sm font-semibold">Resgates pelo Ponto de Interação</span>
								<Chip.Root variant={poiRedemptionEnabled ? "success" : "destructive"} size="sm">
									<Chip.Label>{poiRedemptionEnabled ? "PERMITIDOS" : "BLOQUEADOS"}</Chip.Label>
								</Chip.Root>
							</div>
							<p className="text-sm text-muted-foreground">
								Controla se o cliente pode usar o saldo como desconto ou trocar por recompensas direto no totem/celular. A configuração vive no programa de
								cashback.
							</p>
						</div>
						<Button variant="outline" size="sm" asChild>
							<Link href="/dashboard/growth/cashback">
								<Settings2 className="h-4 w-4 min-h-4 min-w-4" />
								AJUSTAR NO PROGRAMA
							</Link>
						</Button>
					</div>
				) : null}

				<PoiRegistrationSettings
					storedPoiConfig={poiConfig}
					salesRegistrationEnabled={poiSalesRegistrationEnabled}
					sellerCollectionEnabled={poiSellerCollectionEnabled}
					identificationKey={poiIdentificationKey}
					canEdit={canEdit}
				/>
			</div>

			{connectDialogs}
		</div>
	);
}

type TPoiRegistrationSurfaceKey = keyof TStoredPoiRegistrationConfig;

const POI_REGISTRATION_SURFACES: { key: TPoiRegistrationSurfaceKey; label: string; description: string }[] = [
	{ key: "mobile", label: "CELULAR", description: "Cliente lendo o QR Code no próprio aparelho." },
	{ key: "kiosk", label: "TOTEM", description: "Tela fixa no balcão, com o cliente de pé." },
];

/**
 * Configuração do cadastro do Ponto de Interação, por superfície.
 *
 * Edita um rascunho local e grava tudo de uma vez: reordenar campos é uma sequência de pequenos
 * ajustes, e salvar a cada clique transformaria um arraste mental em dez requisições. O `vendas`
 * atual entra no payload porque `poiConfiguracao` é gravada como jsonb inteiro.
 */
type PoiRegistrationSettingsProps = {
	storedPoiConfig: TOrganizationPoiConfig | null | undefined;
	salesRegistrationEnabled: boolean;
	sellerCollectionEnabled: boolean;
	identificationKey: TPoiIdentificationKeyEnum;
	canEdit: boolean;
};
function PoiRegistrationSettings({
	storedPoiConfig,
	salesRegistrationEnabled,
	sellerCollectionEnabled,
	identificationKey,
	canEdit,
}: PoiRegistrationSettingsProps) {
	const storedConfig = storedPoiConfig?.cadastro;
	// Sem `ativoOnly`: os inativos não podem ser adicionados, mas precisam ser conhecidos — um
	// campo nativo desativado ainda ocupa a chave, e oferecer "ativar" de novo daria erro.
	const { data: customFieldsResult, isLoading: customFieldsAreLoading, refetch: refetchCustomFields } = useCustomFields({ entidade: "CLIENTE" });
	const organizationCustomFields = customFieldsResult?.customFields ?? [];
	const activeCustomFields = organizationCustomFields.filter((customField) => customField.ativo);
	const takenNativeKeys = organizationCustomFields.map((customField) => customField.chaveNativa).filter(Boolean);
	const missingNativeFields = NATIVE_CUSTOM_FIELD_LIST.filter((nativeField) => !takenNativeKeys.includes(nativeField.chave));

	const [config, setConfig] = useState<TStoredPoiRegistrationConfig>(() => ({
		mobile: storedConfig?.mobile ?? { fluxo: "RAPIDO", campos: [] },
		kiosk: storedConfig?.kiosk ?? { fluxo: "RAPIDO", campos: [] },
	}));

	const setSurfaceFlow = (surface: TPoiRegistrationSurfaceKey, fluxo: TPoiRegistrationFlowEnum) => {
		setConfig((previous) => ({ ...previous, [surface]: { ...previous[surface], fluxo } }));
	};

	const addFieldToSurface = (surface: TPoiRegistrationSurfaceKey, campoId: string) => {
		setConfig((previous) => {
			const surfaceConfig = previous[surface];
			if (surfaceConfig.campos.some((campo) => campo.campoId === campoId)) return previous;
			return { ...previous, [surface]: { ...surfaceConfig, campos: [...surfaceConfig.campos, { campoId, obrigatorio: false }] } };
		});
	};

	const removeFieldFromSurface = (surface: TPoiRegistrationSurfaceKey, campoId: string) => {
		setConfig((previous) => ({
			...previous,
			[surface]: { ...previous[surface], campos: previous[surface].campos.filter((campo) => campo.campoId !== campoId) },
		}));
	};

	const setFieldRequired = (surface: TPoiRegistrationSurfaceKey, campoId: string, obrigatorio: boolean) => {
		setConfig((previous) => ({
			...previous,
			[surface]: {
				...previous[surface],
				campos: previous[surface].campos.map((campo) => (campo.campoId === campoId ? { ...campo, obrigatorio } : campo)),
			},
		}));
	};

	// A ordem do array É a ordem dos passos — mover é trocar de lugar com o vizinho.
	const moveFieldInSurface = (surface: TPoiRegistrationSurfaceKey, index: number, direction: -1 | 1) => {
		setConfig((previous) => {
			const campos = [...previous[surface].campos];
			const targetIndex = index + direction;
			const movedField = campos[index];
			const displacedField = campos[targetIndex];
			if (!movedField || !displacedField) return previous;
			campos[index] = displacedField;
			campos[targetIndex] = movedField;
			return { ...previous, [surface]: { ...previous[surface], campos } };
		});
	};

	const saveRegistrationConfigMutation = useMutation({
		mutationFn: async () =>
			updateOrganization({
				organization: {
					poiConfiguracao: {
						...storedPoiConfig,
						vendas: { registroAtivo: salesRegistrationEnabled, coletaVendedor: sellerCollectionEnabled },
						cadastro: config,
					},
				},
			}),
		onSuccess: () => {
			toast.success("Cadastro do Ponto de Interação atualizado com sucesso!");
			setTimeout(() => {
				window.location.reload();
			}, 1500);
		},
		onError: (error) => {
			toast.error(getErrorMessage(error));
		},
	});

	// Ativar um campo nativo cria a definição para a organização inteira (ela passa a existir no
	// CRM) e, por conveniência, já o coloca na superfície de onde o botão foi clicado.
	const enableNativeFieldMutation = useMutation({
		mutationFn: async ({ chave }: { chave: string; surface: TPoiRegistrationSurfaceKey }) =>
			createCustomField({
				customField: { entidade: "CLIENTE", chaveNativa: chave, titulo: null, tipo: null, descricao: null, opcoes: null, ativo: true },
			}),
		onSuccess: async (data, variables) => {
			toast.success(data.message);
			addFieldToSurface(variables.surface, data.data.insertedId);
			await refetchCustomFields();
		},
		onError: (error) => {
			toast.error(getErrorMessage(error));
		},
	});

	return (
		<div className="flex flex-col gap-3 border-t border-border pt-3">
			<div className="flex flex-col gap-1">
				<h4 className="text-sm font-semibold">CADASTRO NO PONTO DE INTERAÇÃO</h4>
				<p className="text-sm text-muted-foreground">
					No cadastro rápido o cliente informa apenas nome e telefone. No completo, o assistente pergunta também os campos escolhidos abaixo — na ordem em
					que eles aparecem aqui.
				</p>
				{identificationKey === "CPF_CNPJ" ? (
					<p className="text-xs text-muted-foreground">
						Identificando por CPF/CNPJ, o documento já vem da tela de identificação: o campo pronto &quot;CPF/CNPJ&quot;, se estiver na lista, não é
						perguntado de novo.
					</p>
				) : null}
			</div>

			{POI_REGISTRATION_SURFACES.map((surface) => {
				const surfaceConfig = config[surface.key];
				const availableCustomFields = activeCustomFields.filter((customField) => !surfaceConfig.campos.some((campo) => campo.campoId === customField.id));

				return (
					<div key={surface.key} className="flex w-full flex-col gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2">
						<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
							<div className="flex flex-col">
								<span className="text-sm font-semibold">{surface.label}</span>
								<span className="text-xs text-muted-foreground">{surface.description}</span>
							</div>
							<div className="flex items-center gap-1.5">
								{PoiRegistrationFlowEnum.options.map((fluxo) => (
									<Button
										key={fluxo}
										size="sm"
										variant={surfaceConfig.fluxo === fluxo ? "default" : "outline"}
										disabled={!canEdit}
										onClick={() => setSurfaceFlow(surface.key, fluxo)}
									>
										{POI_REGISTRATION_FLOW_LABELS[fluxo].toUpperCase()}
									</Button>
								))}
							</div>
						</div>

						{surfaceConfig.fluxo !== "COMPLETO" ? null : customFieldsAreLoading ? (
							<p className="text-xs text-muted-foreground italic">Carregando campos...</p>
						) : (
							<div className="flex w-full flex-col gap-2 border-t border-border pt-2">
								{surfaceConfig.campos.length === 0 ? (
									<p className="text-xs text-muted-foreground italic">Nenhum campo no cadastro desta superfície — o cliente vai ver o cadastro rápido.</p>
								) : (
									surfaceConfig.campos.map((campo, index) => {
										const definition = activeCustomFields.find((customField) => customField.id === campo.campoId);
										return (
											<div key={campo.campoId} className="flex w-full items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5">
												<div className="flex flex-col">
													<Button
														variant="ghost"
														size="fit"
														className="p-0.5"
														disabled={!canEdit || index === 0}
														onClick={() => moveFieldInSurface(surface.key, index, -1)}
													>
														<ChevronUp className="h-3.5 w-3.5 min-h-3.5 min-w-3.5" />
													</Button>
													<Button
														variant="ghost"
														size="fit"
														className="p-0.5"
														disabled={!canEdit || index === surfaceConfig.campos.length - 1}
														onClick={() => moveFieldInSurface(surface.key, index, 1)}
													>
														<ChevronDown className="h-3.5 w-3.5 min-h-3.5 min-w-3.5" />
													</Button>
												</div>
												<div className="flex grow flex-col">
													<span className="text-sm font-medium">
														{index + 1}. {definition?.titulo ?? "Campo indisponível"}
													</span>
													<span className="text-xs text-muted-foreground">
														{definition ? CUSTOM_FIELD_TYPE_LABELS[definition.tipo] : "O campo foi desativado — remova-o para limpar o cadastro."}
													</span>
												</div>
												<label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-muted-foreground">
													<Checkbox
														checked={campo.obrigatorio}
														disabled={!canEdit}
														onCheckedChange={(checked) => setFieldRequired(surface.key, campo.campoId, checked === true)}
													/>
													OBRIGATÓRIO
												</label>
												<Button
													variant="ghost-destructive"
													size="fit"
													className="p-1"
													disabled={!canEdit}
													onClick={() => removeFieldFromSurface(surface.key, campo.campoId)}
												>
													<X className="h-3.5 w-3.5 min-h-3.5 min-w-3.5" />
												</Button>
											</div>
										);
									})
								)}

								{availableCustomFields.length > 0 ? (
									<div className="flex w-full flex-wrap items-center gap-1.5">
										<span className="text-xs font-medium text-muted-foreground">ADICIONAR:</span>
										{availableCustomFields.map((customField) => (
											<Button
												key={customField.id}
												variant="outline"
												size="fit"
												className="gap-1 px-2 py-1 text-xs"
												disabled={!canEdit}
												onClick={() => addFieldToSurface(surface.key, customField.id)}
											>
												<Plus className="h-3 w-3 min-h-3 min-w-3" />
												{customField.titulo.toUpperCase()}
											</Button>
										))}
									</div>
								) : null}

								{missingNativeFields.length > 0 ? (
									<div className="flex w-full flex-wrap items-center gap-1.5">
										<span className="text-xs font-medium text-muted-foreground">ATIVAR CAMPO PRONTO:</span>
										{missingNativeFields.map((nativeField) => (
											<Button
												key={nativeField.chave}
												variant="outline"
												size="fit"
												className="gap-1 px-2 py-1 text-xs"
												disabled={!canEdit || enableNativeFieldMutation.isPending}
												onClick={() => enableNativeFieldMutation.mutate({ chave: nativeField.chave, surface: surface.key })}
											>
												<Plus className="h-3 w-3 min-h-3 min-w-3" />
												{nativeField.titulo.toUpperCase()}
											</Button>
										))}
									</div>
								) : null}
							</div>
						)}
					</div>
				);
			})}

			<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
				<p className="text-xs text-muted-foreground">
					Os campos prontos já são entendidos pela plataforma (segmentação e aniversariantes saem de graça). Campos próprios da organização são criados e
					editados em{" "}
					<Link href="/dashboard/settings?view=custom-fields" className="font-semibold text-primary hover:underline">
						Campos personalizados
					</Link>{" "}
					e aparecem na lista acima.
				</p>
				<Button size="sm" disabled={!canEdit || saveRegistrationConfigMutation.isPending} onClick={() => saveRegistrationConfigMutation.mutate()}>
					SALVAR CADASTRO
				</Button>
			</div>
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
