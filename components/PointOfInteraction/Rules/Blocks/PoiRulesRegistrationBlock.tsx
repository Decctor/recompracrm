"use client";

import { ChoiceTiles } from "@/components/Inputs/ChoiceTiles";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { listNativeCustomFields } from "@/lib/custom-fields/native-catalog";
import { getErrorMessage } from "@/lib/errors";
import { createCustomField } from "@/lib/mutations/custom-fields";
import { appRoutes } from "@/lib/navigation/routes";
import type { TPoiRegistrationSurfaceKey, TPoiRules } from "@/lib/point-of-interaction/rules";
import { useCustomFields } from "@/lib/queries/custom-fields";
import { cn } from "@/lib/utils";
import { CUSTOM_FIELD_TYPE_LABELS, type TPoiIdentificationKeyEnum } from "@/schemas/enums";
import type { TPoiRegistrationSurfaceConfig } from "@/schemas/organizations";
import type { TUseInternalPoiRulesState } from "@/state-hooks/use-internal-poi-rules-state";
import { useMutation } from "@tanstack/react-query";
import {
	ArrowDown,
	ArrowUp,
	Asterisk,
	Copy,
	ListChecks,
	type LucideIcon,
	Plus,
	Smartphone,
	Sparkles,
	Tablet,
	Trash2,
	UserPlus,
	Zap,
} from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { toast } from "sonner";
import { PoiRulesQuestion, PoiRulesSection } from "../PoiRulesSection";

const SURFACES: { key: TPoiRegistrationSurfaceKey; label: string; description: string; icon: LucideIcon }[] = [
	{ key: "mobile", label: "Celular", description: "O cliente lê o QR Code e se cadastra no próprio aparelho.", icon: Smartphone },
	{ key: "kiosk", label: "Totem", description: "Tela fixa no balcão, com o cliente de pé — quanto menos passos, melhor.", icon: Tablet },
];

function describeSurfaceFlow(config: TPoiRegistrationSurfaceConfig) {
	if (config.fluxo === "RAPIDO") return "Rápido";
	const count = config.campos.length;
	return `Completo · ${count} ${count === 1 ? "campo" : "campos"}`;
}

type PoiRulesRegistrationBlockProps = {
	cadastro: TPoiRules["cadastro"];
	identificationKey: TPoiIdentificationKeyEnum;
	stateHook: Pick<
		TUseInternalPoiRulesState,
		| "updateSurfaceFlow"
		| "addRegistrationFieldToSurface"
		| "removeRegistrationFieldFromSurface"
		| "setRegistrationFieldRequiredInSurface"
		| "moveRegistrationFieldInSurface"
		| "copySurface"
	>;
	disabled: boolean;
};

/**
 * O cadastro de cliente novo, por superfície. A ordem dos campos é a ordem dos passos do assistente.
 * Ativar um campo pronto cria a definição para a organização na hora (ele passa a existir no CRM) e
 * já o coloca no rascunho; o resto só vai para o servidor no "salvar" do painel.
 */
export function PoiRulesRegistrationBlock({ cadastro, identificationKey, stateHook, disabled }: PoiRulesRegistrationBlockProps) {
	const baseId = useId();
	const [activeSurface, setActiveSurface] = useState<TPoiRegistrationSurfaceKey>("mobile");
	const surface = SURFACES.find((item) => item.key === activeSurface) ?? SURFACES[0];
	const otherSurface = SURFACES.find((item) => item.key !== activeSurface) ?? SURFACES[1];
	const surfaceConfig = cadastro[surface.key];
	const surfacesDiffer = JSON.stringify(cadastro.mobile) !== JSON.stringify(cadastro.kiosk);

	// Sem `ativoOnly`: os inativos não podem ser adicionados, mas precisam ser conhecidos — um campo
	// nativo desativado ainda ocupa a chave, e oferecer "ativar" de novo daria erro.
	const { data: customFieldsResult, isLoading: customFieldsAreLoading, refetch: refetchCustomFields } = useCustomFields({ entidade: "CLIENTE" });
	const organizationCustomFields = customFieldsResult?.customFields ?? [];
	const activeCustomFields = organizationCustomFields.filter((customField) => customField.ativo);
	const takenNativeKeys = organizationCustomFields.map((customField) => customField.chaveNativa).filter(Boolean);
	const missingNativeFields = listNativeCustomFields("CLIENTE").filter((nativeField) => !takenNativeKeys.includes(nativeField.chave));
	const availableCustomFields = activeCustomFields.filter((customField) => !surfaceConfig.campos.some((campo) => campo.campoId === customField.id));

	const enableNativeFieldMutation = useMutation({
		mutationFn: async ({ chave }: { chave: string; surface: TPoiRegistrationSurfaceKey }) =>
			createCustomField({
				customField: { entidade: "CLIENTE", chaveNativa: chave, titulo: null, tipo: null, descricao: null, opcoes: null, ativo: true },
			}),
		onSuccess: async (data, variables) => {
			toast.success(data.message);
			stateHook.addRegistrationFieldToSurface(variables.surface, data.data.insertedId);
			await refetchCustomFields();
		},
		onError: (error) => {
			toast.error(getErrorMessage(error));
		},
	});

	return (
		<PoiRulesSection icon={UserPlus} tone="success" title="Cadastro de cliente novo" description="O que o ponto pergunta a quem ainda não é do clube.">
			<div role="tablist" aria-label="Onde o cliente se cadastra" className="grid w-full grid-cols-2 gap-1 rounded-2xl bg-muted/70 p-1">
				{SURFACES.map((item) => {
					const selected = item.key === activeSurface;
					const Icon = item.icon;
					return (
						<button
							key={item.key}
							type="button"
							role="tab"
							id={`${baseId}-tab-${item.key}`}
							aria-selected={selected}
							aria-controls={`${baseId}-panel`}
							onClick={() => setActiveSurface(item.key)}
							className={cn(
								"flex min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
								selected ? "bg-card text-foreground shadow-sm" : "cursor-pointer text-muted-foreground hover:text-foreground",
							)}
						>
							<Icon aria-hidden="true" className="h-4 w-4 min-w-4" />
							<span className="flex min-w-0 flex-col leading-tight">
								<span className="text-sm font-bold">{item.label}</span>
								<span className="truncate text-micro text-muted-foreground">{describeSurfaceFlow(cadastro[item.key])}</span>
							</span>
						</button>
					);
				})}
			</div>

			<div role="tabpanel" id={`${baseId}-panel`} aria-labelledby={`${baseId}-tab-${surface.key}`} className="flex w-full flex-col gap-4">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<p className="text-xs text-muted-foreground">{surface.description}</p>
					{surfacesDiffer ? (
						<Button
							variant="ghost"
							size="sm"
							className="h-8 gap-1.5 px-2.5 text-xs"
							disabled={disabled}
							onClick={() => {
								stateHook.copySurface(surface.key, otherSurface.key);
								toast.success(`O ${otherSurface.label.toLowerCase()} agora pergunta o mesmo que o ${surface.label.toLowerCase()}.`);
							}}
						>
							<Copy className="h-3.5 w-3.5" />
							USAR NO {otherSurface.label.toUpperCase()} TAMBÉM
						</Button>
					) : null}
				</div>

				<PoiRulesQuestion label="Tipo de cadastro">
					<ChoiceTiles
						aria-label={`Tipo de cadastro no ${surface.label.toLowerCase()}`}
						value={surfaceConfig.fluxo}
						disabled={disabled}
						onChange={(fluxo) => stateHook.updateSurfaceFlow(surface.key, fluxo)}
						options={[
							{ value: "RAPIDO", label: "Rápido", description: "Só nome e telefone. O cliente entra em segundos.", icon: Zap },
							{ value: "COMPLETO", label: "Completo", description: "Nome, telefone e os campos que você escolher, na ordem abaixo.", icon: ListChecks },
						]}
					/>
				</PoiRulesQuestion>

				{surfaceConfig.fluxo === "COMPLETO" ? (
					<PoiRulesQuestion label="Perguntas, nesta ordem">
						{customFieldsAreLoading ? (
							<p className="text-xs text-muted-foreground italic">Carregando campos...</p>
						) : (
							<div className="flex w-full flex-col gap-2">
								{surfaceConfig.campos.length === 0 ? (
									<p className="rounded-2xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
										Nenhuma pergunta ainda. Sem perguntas, o cliente vê o cadastro rápido.
									</p>
								) : (
									<ol className="flex w-full flex-col gap-1.5">
										{surfaceConfig.campos.map((campo, index) => {
											const definition = activeCustomFields.find((customField) => customField.id === campo.campoId);
											return (
												<li
													key={campo.campoId}
													className={cn(
														"flex w-full flex-wrap items-center gap-x-2.5 gap-y-1.5 rounded-2xl border bg-card py-2 pr-2 pl-3",
														definition ? "border-border" : "border-destructive/40",
													)}
												>
													<span
														aria-hidden="true"
														className="flex h-6 w-6 min-w-6 items-center justify-center rounded-full bg-muted text-xs font-bold text-muted-foreground"
													>
														{index + 1}
													</span>
													<div className="flex min-w-0 grow basis-40 flex-col leading-tight">
														<span className="truncate text-sm font-semibold">{definition?.titulo ?? "Campo indisponível"}</span>
														<span className={cn("text-xs", definition ? "text-muted-foreground" : "text-destructive")}>
															{definition ? CUSTOM_FIELD_TYPE_LABELS[definition.tipo] : "Foi desativado — remova para limpar o cadastro."}
														</span>
													</div>
													<div className="ml-auto flex items-center gap-1">
														<button
															type="button"
															aria-pressed={campo.obrigatorio}
															disabled={disabled || !definition}
															onClick={() => stateHook.setRegistrationFieldRequiredInSurface(surface.key, campo.campoId, !campo.obrigatorio)}
															title={campo.obrigatorio ? "O cliente precisa responder. Toque para tornar opcional." : "O cliente pode pular. Toque para exigir."}
															className={cn(
																"flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold tracking-tight transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50",
																campo.obrigatorio
																	? "border-primary bg-primary/10 text-primary dark:bg-primary/20"
																	: "cursor-pointer border-border text-muted-foreground hover:text-foreground",
															)}
														>
															<Asterisk aria-hidden="true" className="h-3.5 w-3.5" />
															{campo.obrigatorio ? "OBRIGATÓRIO" : "OPCIONAL"}
														</button>
														<Button
															variant="ghost"
															size="icon-sm"
															aria-label={`Perguntar "${definition?.titulo ?? "campo"}" antes`}
															disabled={disabled || index === 0}
															onClick={() => stateHook.moveRegistrationFieldInSurface(surface.key, index, -1)}
														>
															<ArrowUp className="h-4 w-4" />
														</Button>
														<Button
															variant="ghost"
															size="icon-sm"
															aria-label={`Perguntar "${definition?.titulo ?? "campo"}" depois`}
															disabled={disabled || index === surfaceConfig.campos.length - 1}
															onClick={() => stateHook.moveRegistrationFieldInSurface(surface.key, index, 1)}
														>
															<ArrowDown className="h-4 w-4" />
														</Button>
														<Button
															variant="ghost-destructive"
															size="icon-sm"
															aria-label={`Tirar "${definition?.titulo ?? "campo"}" do cadastro`}
															disabled={disabled}
															onClick={() => stateHook.removeRegistrationFieldFromSurface(surface.key, campo.campoId)}
														>
															<Trash2 className="h-4 w-4" />
														</Button>
													</div>
												</li>
											);
										})}
									</ol>
								)}

								{availableCustomFields.length > 0 || missingNativeFields.length > 0 ? (
									<DropdownMenu>
										<DropdownMenuTrigger
											render={
												<Button variant="outline" size="sm" className="w-fit gap-1.5" disabled={disabled || enableNativeFieldMutation.isPending}>
													<Plus className="h-4 w-4" />
													ADICIONAR PERGUNTA
												</Button>
											}
										/>
										<DropdownMenuContent align="start" className="max-h-80 min-w-64">
											{availableCustomFields.length > 0 ? (
												<DropdownMenuGroup>
													<DropdownMenuLabel>Campos da loja</DropdownMenuLabel>
													{availableCustomFields.map((customField) => (
														<DropdownMenuItem key={customField.id} onClick={() => stateHook.addRegistrationFieldToSurface(surface.key, customField.id)}>
															<Plus />
															<span className="flex min-w-0 grow flex-col leading-tight">
																<span className="truncate">{customField.titulo}</span>
																<span className="text-xs text-muted-foreground">{CUSTOM_FIELD_TYPE_LABELS[customField.tipo]}</span>
															</span>
														</DropdownMenuItem>
													))}
												</DropdownMenuGroup>
											) : null}
											{availableCustomFields.length > 0 && missingNativeFields.length > 0 ? <DropdownMenuSeparator /> : null}
											{missingNativeFields.length > 0 ? (
												<DropdownMenuGroup>
													<DropdownMenuLabel>Campos prontos — ativa no CRM e adiciona</DropdownMenuLabel>
													{missingNativeFields.map((nativeField) => (
														<DropdownMenuItem
															key={nativeField.chave}
															onClick={() => enableNativeFieldMutation.mutate({ chave: nativeField.chave, surface: surface.key })}
														>
															<Sparkles />
															<span className="flex min-w-0 grow flex-col leading-tight">
																<span className="truncate">{nativeField.titulo}</span>
																<span className="text-xs text-muted-foreground">{CUSTOM_FIELD_TYPE_LABELS[nativeField.tipo]}</span>
															</span>
														</DropdownMenuItem>
													))}
												</DropdownMenuGroup>
											) : null}
										</DropdownMenuContent>
									</DropdownMenu>
								) : null}

								{identificationKey === "CPF_CNPJ" ? (
									<p className="text-xs text-muted-foreground">
										Identificando por CPF/CNPJ, o documento já vem da tela de entrada: o campo pronto &quot;CPF/CNPJ&quot;, se estiver na lista, não é
										perguntado de novo.
									</p>
								) : null}
								<p className="text-xs text-muted-foreground">
									Campos prontos já são entendidos pela plataforma (segmentação e aniversariantes saem de graça). Os da loja são criados em{" "}
									<Link href={`${appRoutes.settings()}?view=custom-fields`} className="font-semibold text-primary hover:underline">
										Campos personalizados
									</Link>
									.
								</p>
							</div>
						)}
					</PoiRulesQuestion>
				) : null}
			</div>
		</PoiRulesSection>
	);
}
