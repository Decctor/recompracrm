import CheckboxInput from "@/components/Inputs/CheckboxInput";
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
import { AiAgentHandoffSubjectEnum, type TAiAgentHandoffDistributionEnum, type TAiAgentHandoffSubjectEnum } from "@/schemas/enums";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";

type HandoffBlockProps = {
	state: TUseInternalAiAgentState["state"];
	updateHandoffSettings: TUseInternalAiAgentState["updateHandoffSettings"];
};

const DISTRIBUTION_OPTIONS: Array<{ id: TAiAgentHandoffDistributionEnum; value: TAiAgentHandoffDistributionEnum; label: string }> = [
	{ id: "MENOS_ABERTOS", value: "MENOS_ABERTOS", label: "Quem tem menos conversas abertas" },
	{ id: "RODIZIO", value: "RODIZIO", label: "Rodízio, um de cada vez" },
];

const DISTRIBUTION_DESCRIPTIONS: Record<TAiAgentHandoffDistributionEnum, string> = {
	MENOS_ABERTOS: "A conversa vai para quem está com menos atendimentos em andamento. Bom quando a equipe tem ritmos diferentes.",
	RODIZIO: "Cada conversa vai para quem recebeu da IA há mais tempo, para dividir por igual, mesmo que alguém esteja mais ocupado.",
};

const HANDOFF_SUBJECT_LABEL: Record<TAiAgentHandoffSubjectEnum, string> = {
	RECLAMACAO: "Reclamação",
	ORCAMENTO_OU_PEDIDO: "Orçamento ou pedido",
	NEGOCIACAO: "Negociação de preço",
	PEDIU_ATENDENTE: "Cliente pediu um atendente",
	OUTRO: "Outros assuntos",
};

const USERS_SETTINGS_HREF = "/dashboard/settings?view=users";

/**
 * Para quem o agente passa a conversa. A permissão "Receber transferências de atendimentos" de cada
 * usuário continua sendo a fronteira de quem pode receber; aqui a organização escolhe dentro dela,
 * por isso quem não tem a permissão aparece apagado, com o caminho para concedê-la.
 */
export default function HandoffBlock({ state, updateHandoffSettings }: HandoffBlockProps) {
	const { transferencia, ferramentas } = state.agente.capacidades;
	const transferEnabled = ferramentas["atendimento.transferir_para_humano"]?.habilitada === true;
	const { data: usuarios, isLoading, isError, error } = useAiAgentHandoffRecipients();

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;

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
		<div className="flex w-full flex-col gap-4">
			{!transferEnabled ? (
				<p className="text-xs text-muted-foreground">
					A transferência para atendente está desligada em "O que o agente pode fazer". A configuração abaixo só vale quando ela estiver habilitada.
				</p>
			) : null}

			<div className="flex w-full flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3">
				<div className="flex flex-col gap-1">
					<h3 className="text-xs font-bold uppercase tracking-tight">QUEM RECEBE AS CONVERSAS</h3>
					<p className="text-xs text-muted-foreground">
						Desligue quem não deve receber conversas do agente, como o dono ou o financeiro. A pessoa continua podendo receber transferências da equipe.
					</p>
				</div>

				{eligible.length > 0 ? (
					<div className="flex flex-col divide-y divide-border">
						{eligible.map((usuario) => {
							const receives = !excluded.has(usuario.id);
							return (
								<div key={usuario.id} className="flex items-center gap-3 py-2">
									<Avatar size="sm">
										{usuario.avatarUrl ? <AvatarImage src={usuario.avatarUrl} alt={usuario.nome} /> : null}
										<AvatarFallback className="text-[0.6rem]">{formatNameAsInitials(usuario.nome)}</AvatarFallback>
									</Avatar>
									<div className="flex min-w-0 grow flex-col">
										<span className="truncate text-sm font-medium">{usuario.nome}</span>
										<span className="text-xs text-muted-foreground">
											{usuario.atendimentosAbertos} conversa{usuario.atendimentosAbertos === 1 ? "" : "s"} aberta{usuario.atendimentosAbertos === 1 ? "" : "s"}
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
					</div>
				) : null}

				{inList.length === 0 ? (
					<Callout.Root tone="warning">
						<Callout.Title>
							<TriangleAlert className="size-3.5" />
							Ninguém na lista
						</Callout.Title>
						<Callout.Description>
							Quando o agente transferir, a conversa vai para a fila da equipe, sem responsável, e o cliente é avisado de que alguém vai continuar o
							atendimento.
						</Callout.Description>
					</Callout.Root>
				) : null}

				{withoutPermission.length > 0 ? (
					<div className="flex flex-col gap-1 border-t pt-3">
						<p className="text-xs text-muted-foreground">
							Sem a permissão "Receber transferências de atendimentos": {withoutPermission.map((usuario) => usuario.nome).join(", ")}.{" "}
							<Link href={USERS_SETTINGS_HREF} className="font-medium underline underline-offset-2">
								Conceder em Usuários
							</Link>
							.
						</p>
					</div>
				) : null}
			</div>

			<div className="flex w-full flex-col gap-4 rounded-lg border border-border bg-card px-4 py-3">
				<div className="flex flex-col gap-1">
					<SelectInput
						label="COMO DIVIDIR ENTRE A LISTA"
						value={transferencia.distribuicao}
						resetOptionLabel="Selecione uma opção"
						options={DISTRIBUTION_OPTIONS}
						handleChange={(value) => updateHandoffSettings({ distribuicao: value as TAiAgentHandoffDistributionEnum })}
						onReset={() => updateHandoffSettings({ distribuicao: "MENOS_ABERTOS" })}
					/>
					<p className="text-xs text-muted-foreground">{DISTRIBUTION_DESCRIPTIONS[transferencia.distribuicao]}</p>
				</div>
				<div className="flex flex-col gap-1">
					<CheckboxInput
						checked={transferencia.preferirUltimoResponsavel}
						labelTrue="DEVOLVER A QUEM JÁ ATENDEU O CLIENTE"
						labelFalse="DEVOLVER A QUEM JÁ ATENDEU O CLIENTE"
						handleChange={(value) => updateHandoffSettings({ preferirUltimoResponsavel: value })}
					/>
					<p className="text-xs text-muted-foreground">Se alguém da lista atendeu este cliente nos últimos 30 dias, a conversa volta para essa pessoa.</p>
				</div>
				<div className="flex flex-col gap-1">
					<CheckboxInput
						checked={transferencia.pedidoPorNome}
						labelTrue="ATENDER PEDIDO POR NOME"
						labelFalse="ATENDER PEDIDO POR NOME"
						handleChange={(value) => updateHandoffSettings({ pedidoPorNome: value })}
					/>
					<p className="text-xs text-muted-foreground">
						Quando o cliente pede alguém da equipe pelo nome ("quero falar com a Juliana"), a conversa vai para essa pessoa, mesmo fora da lista, desde que
						ela tenha a permissão de receber.
					</p>
				</div>
			</div>

			<div className="flex w-full flex-col gap-3 rounded-lg border border-border bg-card px-4 py-3">
				<div className="flex flex-col gap-1">
					<h3 className="text-xs font-bold uppercase tracking-tight">REGRAS POR ASSUNTO</h3>
					<p className="text-xs text-muted-foreground">
						Opcional. Um assunto com regra vai sempre para a pessoa escolhida, antes da divisão acima. Quem perder a permissão de receber deixa de valer na
						regra.
					</p>
				</div>

				{transferencia.regras.map((regra, index) => {
					const subjectOptions = AiAgentHandoffSubjectEnum.options
						.filter((assunto) => assunto === regra.assunto || !usedSubjects.has(assunto))
						.map((assunto) => ({ id: assunto, value: assunto, label: HANDOFF_SUBJECT_LABEL[assunto] }));
					const targetMissing = !eligible.some((usuario) => usuario.id === regra.usuarioId);
					return (
						<div key={`${regra.assunto}-${index}`} className="flex flex-col gap-1 border-t pt-3">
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
										handleChange={(value) => updateRule(index, { usuarioId: value as string })}
										onReset={() => removeRule(index)}
									/>
								</div>
								<Button variant="ghost" size="icon" className="shrink-0 self-end" onClick={() => removeRule(index)} aria-label="Remover regra">
									<Trash2 className="h-4 w-4" />
								</Button>
							</div>
							{targetMissing ? (
								<p className="text-xs text-destructive">A pessoa desta regra não pode mais receber transferências. Escolha outra ou remova a regra.</p>
							) : null}
						</div>
					);
				})}

				{nextFreeSubject && eligible.length > 0 ? (
					<Button variant="outline" size="sm" className="flex w-fit items-center gap-1" onClick={addRule}>
						<Plus className="h-4 w-4" />
						ADICIONAR REGRA
					</Button>
				) : null}
			</div>
		</div>
	);
}
