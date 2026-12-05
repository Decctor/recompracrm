"use client";

import SelectInput from "@/components/Inputs/SelectInput";
import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Switch } from "@/components/ui/switch";
import { getErrorMessage } from "@/lib/errors";
import { formatNameAsInitials } from "@/lib/formatting";
import { useAiAgentHandoffRecipients } from "@/lib/queries/ai-agents";
import { cn } from "@/lib/utils";
import { AiAgentHandoffSubjectEnum, type TAiAgentHandoffSubjectEnum } from "@/schemas/enums";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import {
	AgentDisclosure,
	AgentEditDialog,
	AgentNote,
	AgentOptionRows,
	AgentSection,
	AgentToggleItem,
	type TAgentEditDialogControls,
} from "../design/agent-ui";
import { AtIcon, BellIcon, ExchangeIcon, HistoryIcon, NoteIcon, PersonRouteIcon, ScaleIcon } from "../design/icons";
import { HANDOFF_SUBJECT_LABEL } from "./handoff-summary";

const USERS_SETTINGS_HREF = "/dashboard/settings?view=users";

/**
 * "Para quem ele passa". A permissão "Receber transferências de atendimentos" de cada usuário
 * continua sendo a fronteira de quem pode receber; aqui a loja escolhe dentro dela, por isso quem não
 * tem a permissão aparece apagado, com o caminho para concedê-la.
 */
export function TransfersEditor({ agent, controls }: { agent: TUseInternalAiAgentState; controls: TAgentEditDialogControls }) {
	const { state, updateHandoffSettings } = agent;
	const { transferencia, ferramentas } = state.agente.capacidades;
	const transferEnabled = ferramentas["atendimento.transferir_para_humano"]?.habilitada === true;
	const { data: usuarios, isLoading, isError, error } = useAiAgentHandoffRecipients();

	const team = usuarios ?? [];
	const eligible = team.filter((usuario) => usuario.podeReceber);
	const withoutPermission = team.filter((usuario) => !usuario.podeReceber);
	const excluded = new Set(transferencia.usuarioIdsExcluidos);
	const inList = eligible.filter((usuario) => !excluded.has(usuario.id));

	function toggleMember(usuarioId: string, receives: boolean) {
		const next = receives ? transferencia.usuarioIdsExcluidos.filter((id) => id !== usuarioId) : [...transferencia.usuarioIdsExcluidos, usuarioId];
		updateHandoffSettings({ usuarioIdsExcluidos: next });
	}

	const usedSubjects = new Set(transferencia.regras.map((regra) => regra.assunto));
	const nextFreeSubject = AiAgentHandoffSubjectEnum.options.find((assunto) => !usedSubjects.has(assunto));

	function addRule() {
		if (!nextFreeSubject || eligible.length === 0) return;
		updateHandoffSettings({ regras: [...transferencia.regras, { assunto: nextFreeSubject, usuarioId: eligible[0].id }] });
	}

	function updateRule(index: number, patch: Partial<(typeof transferencia.regras)[number]>) {
		updateHandoffSettings({ regras: transferencia.regras.map((regra, i) => (i === index ? { ...regra, ...patch } : regra)) });
	}

	function removeRule(index: number) {
		updateHandoffSettings({ regras: transferencia.regras.filter((_, i) => i !== index) });
	}

	return (
		<AgentEditDialog
			icon={PersonRouteIcon}
			tone="neutral"
			title="Para quem o agente passa"
			description="Quem recebe as conversas que ele não deve ou não consegue resolver."
			{...controls}
		>
			{!transferEnabled ? (
				<Callout.Root tone="neutral">
					<Callout.Description>
						“Passar para a equipe” está desligado em O que o agente pode fazer. O que você escolher aqui vale quando ele for ligado.
					</Callout.Description>
				</Callout.Root>
			) : null}

			{isLoading ? <LoadingComponent /> : null}
			{isError ? <ErrorComponent msg={getErrorMessage(error)} /> : null}

			{usuarios ? (
				<AgentSection label="QUEM RECEBE" aside={`${inList.length} de ${eligible.length}`}>
					<div className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
						{eligible.map((usuario) => {
							const receives = !excluded.has(usuario.id);
							return (
								<div key={usuario.id} className="flex items-center gap-3 px-4 py-2.5">
									<Avatar size="sm" className={cn(!receives && "opacity-50")}>
										{usuario.avatarUrl ? <AvatarImage src={usuario.avatarUrl} alt={usuario.nome} /> : null}
										<AvatarFallback className="text-[0.6rem]">{formatNameAsInitials(usuario.nome)}</AvatarFallback>
									</Avatar>
									<div className="flex min-w-0 grow flex-col">
										<span className={cn("truncate text-sm font-medium", !receives && "text-muted-foreground")}>{usuario.nome}</span>
										<span className="text-xs text-muted-foreground">
											{usuario.atendimentosAbertos === 0
												? "nenhuma conversa aberta"
												: `${usuario.atendimentosAbertos} conversa${usuario.atendimentosAbertos === 1 ? "" : "s"} aberta${usuario.atendimentosAbertos === 1 ? "" : "s"}`}
										</span>
									</div>
									<Switch
										checked={receives}
										onCheckedChange={(value) => toggleMember(usuario.id, value)}
										aria-label={`${usuario.nome} recebe conversas do agente`}
									/>
								</div>
							);
						})}
						{withoutPermission.map((usuario) => (
							<div key={usuario.id} className="flex items-center gap-3 bg-muted/30 px-4 py-2.5">
								<Avatar size="sm" className="opacity-50">
									{usuario.avatarUrl ? <AvatarImage src={usuario.avatarUrl} alt={usuario.nome} /> : null}
									<AvatarFallback className="text-[0.6rem]">{formatNameAsInitials(usuario.nome)}</AvatarFallback>
								</Avatar>
								<div className="flex min-w-0 grow flex-col">
									<span className="truncate text-sm font-medium text-muted-foreground">{usuario.nome}</span>
									<span className="text-xs text-muted-foreground">sem permissão para receber transferências</span>
								</div>
								<Link href={USERS_SETTINGS_HREF} className="shrink-0 text-xs font-medium text-primary underline-offset-2 hover:underline">
									Dar permissão ↗
								</Link>
							</div>
						))}
					</div>

					{inList.length === 0 ? (
						<Callout.Root tone="warning">
							<Callout.Title>
								<TriangleAlert className="size-3.5" />
								NINGUÉM NA LISTA
							</Callout.Title>
							<Callout.Description>As conversas que ele passar ficam na fila, sem responsável, até alguém da equipe assumir.</Callout.Description>
						</Callout.Root>
					) : null}

					<p className="text-xs leading-relaxed text-muted-foreground">
						Aparece aqui quem tem a permissão “Receber transferências de atendimentos” em Usuários. Tirar alguém desta lista não muda as transferências
						feitas entre pessoas.
					</p>
				</AgentSection>
			) : null}

			<AgentSection label="COMO ELE ESCOLHE">
				<AgentOptionRows
					label="Como o agente escolhe quem recebe"
					value={transferencia.distribuicao}
					onChange={(distribuicao) => updateHandoffSettings({ distribuicao })}
					options={[
						{
							value: "MENOS_ABERTOS",
							label: "Quem tem menos conversas abertas",
							description: "Divide o trabalho pelo que cada um tem em andamento.",
							icon: ScaleIcon,
							tone: "neutral",
						},
						{
							value: "RODIZIO",
							label: "Um de cada vez, em rodízio",
							description: "Vai para quem recebeu dele há mais tempo, sem pular ninguém.",
							icon: ExchangeIcon,
							tone: "neutral",
						},
					]}
				/>
				<AgentToggleItem
					icon={AtIcon}
					tone="neutral"
					title="Cliente pediu alguém pelo nome"
					quote="Quero falar com o Roberto."
					description="Vai para essa pessoa, mesmo fora da lista, se ela puder receber."
					checked={transferencia.pedidoPorNome}
					onCheckedChange={(pedidoPorNome) => updateHandoffSettings({ pedidoPorNome })}
				/>
				<AgentToggleItem
					icon={HistoryIcon}
					tone="neutral"
					title="Preferir quem atendeu o cliente da última vez"
					description="Se essa pessoa estiver na lista e o último atendimento for dos últimos 30 dias."
					checked={transferencia.preferirUltimoResponsavel}
					onCheckedChange={(preferirUltimoResponsavel) => updateHandoffSettings({ preferirUltimoResponsavel })}
				/>
			</AgentSection>

			<AgentDisclosure title={`Regras por assunto · ${transferencia.regras.length}`} icon={NoteIcon} defaultOpen={transferencia.regras.length > 0}>
				{transferencia.regras.map((regra, index) => {
					const subjectOptions = AiAgentHandoffSubjectEnum.options
						.filter((assunto) => assunto === regra.assunto || !usedSubjects.has(assunto))
						.map((assunto) => ({ id: assunto, value: assunto, label: HANDOFF_SUBJECT_LABEL[assunto] }));
					const targetMissing = usuarios !== undefined && !eligible.some((usuario) => usuario.id === regra.usuarioId);
					return (
						<div key={`${regra.assunto}-${index}`} className="flex flex-col gap-1">
							<div className="flex flex-col gap-2 sm:flex-row sm:items-end">
								<div className="w-full sm:w-1/2">
									<SelectInput
										label="QUANDO FOR"
										value={regra.assunto}
										resetOptionLabel="Selecione o assunto"
										options={subjectOptions}
										handleChange={(value) => updateRule(index, { assunto: value as TAiAgentHandoffSubjectEnum })}
										onReset={() => removeRule(index)}
									/>
								</div>
								<div className="w-full sm:w-1/2">
									<SelectInput
										label="PASSAR PARA"
										value={targetMissing ? null : regra.usuarioId}
										resetOptionLabel="Selecione a pessoa"
										options={eligible.map((usuario) => ({ id: usuario.id, value: usuario.id, label: usuario.nome }))}
										handleChange={(value) => updateRule(index, { usuarioId: value })}
										onReset={() => removeRule(index)}
									/>
								</div>
								<Button type="button" variant="ghost" size="icon" className="shrink-0 self-end" onClick={() => removeRule(index)} aria-label="Remover regra">
									<Trash2 className="size-4" />
								</Button>
							</div>
							{targetMissing ? (
								<p className="text-xs text-destructive">A pessoa desta regra não pode mais receber transferências. Escolha outra ou remova a regra.</p>
							) : null}
						</div>
					);
				})}
				{nextFreeSubject && eligible.length > 0 ? (
					<Button type="button" variant="outline" size="sm" className="w-fit" onClick={addRule}>
						<Plus className="size-4" />
						NOVA REGRA
					</Button>
				) : null}
				<p className="text-xs text-muted-foreground">Uma regra vale antes da lista. Quando nenhuma serve, ele escolhe pela lista acima.</p>
			</AgentDisclosure>

			<AgentNote icon={BellIcon}>
				Quem recebe ganha um aviso no WhatsApp com o resumo da conversa, como numa transferência feita por uma pessoa.
			</AgentNote>
		</AgentEditDialog>
	);
}
