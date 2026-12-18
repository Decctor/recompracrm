"use client";

import { AgentApprovalStatus } from "@/components/ActionApprovals/AgentApprovalStatus";
import { ResponsiveMenu } from "@/components/Utils/ResponsiveMenu";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { getAgentApprovalStatus, isAutomaticAgentExecution } from "@/lib/action-approvals/agent-status";
import { ACTION_APPROVAL_EXPIRATION_MINUTES } from "@/lib/action-approvals/constants";
import { formatDateAsLocale } from "@/lib/formatting";
import type { TAgentApproval } from "@/lib/queries/agent-approvals";
import { useAgentApprovalDecision } from "@/state-hooks/use-agent-approval-decision";
import { Check, Copy, Megaphone, MessageSquareText, X, Zap } from "lucide-react";
import { toast } from "sonner";

type Props = {
	orgId: string;
	request: TAgentApproval;
	stale: boolean;
	now: number;
	closeModal: () => void;
};

export function ReviewAgentApproval({ orgId, request, stale, now, closeModal }: Props) {
	const { decisao, setDecision, motivo, setReason, confirm, isPending } = useAgentApprovalDecision({ orgId, id: request.id, closeModal });
	const review = request.resumo.agente;
	const { payload } = request;
	const campaign = payload.tipo === "AGENTE_ATIVAR_CAMPANHA";
	const Icon = campaign ? Megaphone : MessageSquareText;
	const { actionable } = getAgentApprovalStatus(request, now);
	const automatic = isAutomaticAgentExecution(request);
	const canDecide = actionable && !stale;
	const rejecting = decisao === "REJEITAR";
	const action = campaign ? "ativar a campanha" : "enviar o template para análise da Meta";
	const targetId = campaign ? payload.campanhaId : payload.tipo === "AGENTE_SUBMETER_TEMPLATE" ? payload.messageTemplateId : null;

	return (
		<ResponsiveMenu.Root
			open
			onOpenChange={(open) => {
				if (!open) closeModal();
			}}
			lockClose={isPending}
		>
			<ResponsiveMenu.Content dialogClassName="sm:max-w-xl" drawerVariant="full" className="text-numeric">
				<ResponsiveMenu.Header className="gap-2 md:pr-8">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<p className="text-label flex items-center gap-2 text-muted-foreground">
							<Icon className="size-4" />
							{campaign ? "Ativar campanha" : "Enviar template à Meta"}
						</p>
						<AgentApprovalStatus request={request} now={now} />
					</div>
					<ResponsiveMenu.Title className="line-clamp-2 text-xl font-bold [overflow-wrap:anywhere]">
						{review?.nome || request.resumo.titulo}
					</ResponsiveMenu.Title>
					<ResponsiveMenu.Description>
						{campaign
							? "A campanha poderá disparar mensagens conforme as regras configuradas."
							: "A Meta analisará o template. Esta ação não envia mensagens aos clientes."}
					</ResponsiveMenu.Description>
				</ResponsiveMenu.Header>
				<ResponsiveMenu.Body className="gap-4 text-sm [overflow-wrap:anywhere] [overflow-anchor:none] [&>*]:shrink-0">
					{stale && actionable && <p role="alert">O pedido saiu da fila ou não pôde ser atualizado. Feche e atualize a lista.</p>}
					{automatic && (
						<div className="flex items-start gap-2.5 rounded-lg bg-info-surface p-3 text-info-surface-foreground">
							<Zap className="mt-0.5 size-4 shrink-0" />
							<p>
								Operação executada automaticamente conforme a política de autonomia configurada nesta conexão MCP. Não houve aprovação humana individual.
							</p>
						</div>
					)}
					{!review && (
						<p className="rounded-lg bg-warning-surface p-3 text-warning-surface-foreground">
							Este pedido é anterior à prévia. Confira os identificadores antes de decidir.
						</p>
					)}
					<dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
						<Field label="Conexão MCP" value={review?.conexao ?? ("principalId" in payload ? payload.principalId : null)} />
						<Field label="Responsável" value={request.solicitante?.nome} />
						<Field label={automatic ? "Registrada em" : "Solicitada em"} value={formatDateAsLocale(request.dataInsercao, true)} />
						<Field label="WhatsApp" value={review?.telefone ?? (payload.tipo === "AGENTE_SUBMETER_TEMPLATE" ? payload.telefoneId : null)} />
						{Object.entries(review?.detalhes ?? {}).map(([label, value]) => (
							<Field key={label} label={label} value={value} />
						))}
					</dl>
					{review?.mensagem && (
						<div className="space-y-2">
							<h3 className="text-label text-muted-foreground">Mensagem no momento do pedido</h3>
							<div className="divide-y overflow-hidden rounded-xl border bg-muted/30">
								<p className="whitespace-pre-wrap p-3 leading-relaxed">{review.mensagem}</p>
								{review.botoes.map((button, index) => (
									<p className="px-3 py-2 font-medium" key={`${index}-${button}`}>
										{button}
									</p>
								))}
							</div>
						</div>
					)}
					<dl className="space-y-2 border-t pt-3">
						{automatic ? (
							<Field label="Modo de execução" value="Automática (política da conexão MCP, sem aprovação humana)" />
						) : (
							request.dataDecisao && (
								<Field
									label={request.status === "REJEITADA" ? "Rejeitada por" : request.status === "CANCELADA" ? "Cancelada em" : "Aprovada por"}
									value={[request.decididaPor?.nome, formatDateAsLocale(request.dataDecisao, true)].filter(Boolean).join(" · ")}
								/>
							)
						)}
						{request.motivoDecisao && <Field label="Motivo" value={request.motivoDecisao} />}
						{request.dataConsumo ? (
							<Field label={automatic ? "Executada automaticamente em" : "Executada em"} value={formatDateAsLocale(request.dataConsumo, true)} />
						) : (
							request.status !== "REJEITADA" &&
							request.status !== "CANCELADA" && (
								<Field
									label={request.status === "APROVADA" ? "Prazo para execução pelo agente" : "Prazo para decisão"}
									value={formatDateAsLocale(request.dataExpiracao, true)}
								/>
							)
						)}
						<Field label={campaign ? "ID da campanha" : "ID do template"} value={targetId} />
						<div className="flex items-center justify-between gap-2">
							<Field label={automatic ? "ID do registro" : "ID da solicitação"} value={request.id} />
							<Button
								size="icon-sm"
								variant="outline"
								aria-label="Copiar ID da solicitação"
								onClick={async () => {
									try {
										await navigator.clipboard.writeText(request.id);
										toast.success("ID da solicitação copiado.");
									} catch {
										toast.error("Não foi possível copiar o ID.");
									}
								}}
							>
								<Copy />
							</Button>
						</div>
					</dl>
				</ResponsiveMenu.Body>
				<ResponsiveMenu.Footer className="flex-col gap-3 sm:flex-col">
					{canDecide &&
						decisao &&
						(rejecting ? (
							<label className="flex flex-col gap-1 text-sm font-medium">
								Motivo da rejeição (opcional)
								<Textarea value={motivo} onChange={(event) => setReason(event.target.value)} disabled={isPending} rows={2} className="min-h-16" />
							</label>
						) : (
							<p className="rounded-lg bg-info-surface p-3 text-sm text-info-surface-foreground">
								O agente terá {ACTION_APPROVAL_EXPIRATION_MINUTES} minutos para {action} uma única vez. A aprovação por si só não executa a ação.
							</p>
						))}
					<div className="flex flex-wrap justify-end gap-2">
						{!canDecide ? (
							<ResponsiveMenu.Close variant="outline">Fechar</ResponsiveMenu.Close>
						) : decisao ? (
							<>
								<Button variant="ghost" disabled={isPending} onClick={() => setDecision(null)}>
									Voltar
								</Button>
								<Button variant={rejecting ? "destructive" : "brand"} disabled={isPending} onClick={confirm}>
									{isPending ? "Salvando…" : rejecting ? "Confirmar rejeição" : "Confirmar aprovação"}
								</Button>
							</>
						) : (
							<>
								<Button variant="outline" className="text-destructive" onClick={() => setDecision("REJEITAR")}>
									<X />
									Rejeitar
								</Button>
								<Button variant="brand" onClick={() => setDecision("APROVAR")}>
									<Check />
									Aprovar
								</Button>
							</>
						)}
					</div>
				</ResponsiveMenu.Footer>
			</ResponsiveMenu.Content>
		</ResponsiveMenu.Root>
	);
}

function Field({ label, value }: { label: string; value?: string | null }) {
	return (
		<div className="min-w-0">
			<dt className="text-xs text-muted-foreground">{label}</dt>
			<dd className="font-medium">{value || "—"}</dd>
		</div>
	);
}
