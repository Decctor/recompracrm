"use client";

import { ReviewAgentApproval } from "@/components/Modals/ActionApprovals/ReviewAgentApproval";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ACTION_APPROVAL_EXPIRATION_MINUTES } from "@/lib/action-approvals/constants";
import { isAutomaticAgentExecution } from "@/lib/action-approvals/agent-status";
import { getErrorMessage } from "@/lib/errors";
import { formatDateAsLocale } from "@/lib/formatting";
import { useDebounceMemo } from "@/lib/hooks/use-debounce";
import { useActionApprovalsRealtime } from "@/lib/hooks/use-supabase-realtime";
import { agentApprovalsKey, useAgentApprovals, usePendingAgentCount, type TAgentApproval } from "@/lib/queries/agent-approvals";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { Bot, ChevronLeft, ChevronRight, History, Inbox, Megaphone, MessageSquareText, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";
import { AgentApprovalStatus } from "./AgentApprovalStatus";

const filters = [
	{ value: null, label: "Todas" },
	{ value: "AGENTE_ATIVAR_CAMPANHA", label: "Campanhas" },
	{ value: "AGENTE_SUBMETER_TEMPLATE", label: "Templates" },
] as const;

export function AgentApprovalsQueue({ orgId }: { orgId: string }) {
	const queryClient = useQueryClient();
	const { data: count } = usePendingAgentCount(orgId);
	const [history, setHistory] = useState(false);
	const [page, setPage] = useState(1);
	const [tipo, setType] = useState<(typeof filters)[number]["value"]>(null);
	const [search, setSearch] = useState("");
	const [selected, setSelected] = useState<TAgentApproval | null>(null);
	const [now, setNow] = useState(Date.now);
	const debounced = useDebounceMemo({ search: search.trim() }, 300);
	const query = useAgentApprovals(orgId, { history, tipo, page, search: debounced.search });
	const key = agentApprovalsKey(orgId);
	useActionApprovalsRealtime({ orgId, queryKey: key });
	const refresh = () => queryClient.invalidateQueries({ queryKey: key });
	const requests = query.data?.requests ?? [];
	const current = requests.find((request) => request.id === selected?.id);
	const filtered = !!tipo || !!debounced.search;

	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 5000);
		return () => clearInterval(timer);
	}, []);

	function clearFilters() {
		setSearch("");
		setType(null);
		setPage(1);
	}

	return (
		<div className="text-numeric mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-5">
			<header className="flex items-start justify-between gap-3">
				<div className="space-y-1.5">
					<p className="text-label flex items-center gap-1.5 text-muted-foreground">
						<Bot className="size-4" /> Agentes MCP
					</p>
					<h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Aprovações de agentes</h1>
					<p className="max-w-prose text-sm text-muted-foreground">
						Revise ativações de campanhas e envios de templates à Meta. Depois da aprovação, o agente tem {ACTION_APPROVAL_EXPIRATION_MINUTES} minutos
						para executar a ação. Execuções automáticas configuradas por conexão ficam auditadas no histórico.
					</p>
				</div>
				<Button variant="outline" onClick={refresh} disabled={query.isFetching} aria-label="Atualizar solicitações">
					<RefreshCw className={cn(query.isFetching && "animate-spin")} />
					<span className="hidden sm:inline">Atualizar</span>
				</Button>
			</header>
			<Tabs
				value={history ? "history" : "pending"}
				onValueChange={(value) => {
					setHistory(value === "history");
					setPage(1);
				}}
				className="gap-4"
			>
				<TabsList variant="page" aria-label="Fila de agentes">
					<TabsTrigger value="pending">
						<Inbox />
						Pendentes{count != null && <span className="rounded-md bg-warning-surface px-1.5 text-xs text-warning-surface-foreground">{count}</span>}
					</TabsTrigger>
					<TabsTrigger value="history">
						<History />
						Histórico
					</TabsTrigger>
				</TabsList>
				<TabsContent value={history ? "history" : "pending"}>
					<Section.Root>
						<Section.Header className="gap-3 pb-4">
							<div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filtrar por ação">
								{filters.map((item) => (
									<Button
										key={item.label}
										size="sm"
										variant={tipo === item.value ? "default" : "ghost"}
										aria-pressed={tipo === item.value}
										onClick={() => {
											setType(item.value);
											setPage(1);
										}}
									>
										{item.label}
									</Button>
								))}
							</div>
							<div className="relative w-full md:ml-auto md:max-w-xs">
								<Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
								<Input
									type="search"
									aria-label="Buscar por nome, responsável ou ID"
									className="px-9"
									placeholder="Nome, responsável ou ID"
									value={search}
									onChange={(event) => {
										setSearch(event.target.value);
										setPage(1);
									}}
								/>
								{search && (
									<Button
										className="absolute top-1/2 right-1 -translate-y-1/2"
										size="icon-xs"
										variant="ghost"
										aria-label="Limpar busca"
										onClick={() => {
											setSearch("");
											setPage(1);
										}}
									>
										<X />
									</Button>
								)}
							</div>
						</Section.Header>
						<Section.Bleed className="divide-y divide-border">
							{query.isError ? (
								<div role="alert" className="flex flex-col items-center gap-3 p-10 text-center">
									<p>{getErrorMessage(query.error)}</p>
									<Button variant="outline" onClick={refresh}>
										Tentar novamente
									</Button>
								</div>
							) : query.isPending ? (
								<div role="status" className="space-y-4 p-5 motion-safe:animate-pulse">
									<span className="sr-only">Carregando solicitações</span>
									{[1, 2, 3].map((n) => (
										<div key={n} className="h-16 rounded-lg bg-muted" />
									))}
								</div>
							) : !requests.length ? (
								<div role="status" className="flex flex-col items-center gap-2 px-5 py-14 text-center">
									<ShieldCheck className="mb-2 size-9 text-muted-foreground" strokeWidth={1.5} />
									<h2 className="text-lg font-bold">
										{page > 1
											? "Fim da lista"
											: filtered
												? "Nenhuma solicitação encontrada"
												: history
													? "Nenhuma decisão registrada"
													: "Nenhuma solicitação pendente"}
									</h2>
									{filtered || page > 1 ? (
										<Button onClick={clearFilters} variant="outline">
											{filtered ? "Limpar filtros" : "Voltar ao início"}
										</Button>
									) : (
										<p className="max-w-sm text-muted-foreground">
											{history
												? "As decisões, execuções manuais, execuções automáticas e solicitações vencidas aparecerão aqui."
												: "Novos pedidos dos agentes MCP aparecerão aqui automaticamente."}
										</p>
									)}
								</div>
							) : (
								requests.map((request) => <ApprovalRow key={request.id} request={request} now={now} onClick={() => setSelected(request)} />)
							)}
							{(page > 1 || query.data?.hasMore) && (
								<div className="flex items-center justify-end gap-3 px-4 py-3">
									<Button size="icon-sm" variant="outline" aria-label="Página anterior" disabled={page === 1} onClick={() => setPage(page - 1)}>
										<ChevronLeft />
									</Button>
									Página {page}
									<Button
										size="icon-sm"
										variant="outline"
										aria-label="Próxima página"
										disabled={!query.data?.hasMore}
										onClick={() => setPage(page + 1)}
									>
										<ChevronRight />
									</Button>
								</div>
							)}
						</Section.Bleed>
					</Section.Root>
				</TabsContent>
			</Tabs>
			{selected && (
				<ReviewAgentApproval
					orgId={orgId}
					request={current ?? selected}
					stale={!current || query.isError}
					now={now}
					closeModal={() => setSelected(null)}
				/>
			)}
		</div>
	);
}

function ApprovalRow({ request, now, onClick }: { request: TAgentApproval; now: number; onClick: () => void }) {
	const review = request.resumo.agente;
	const campaign = request.tipo === "AGENTE_ATIVAR_CAMPANHA";
	const automatic = isAutomaticAgentExecution(request);
	const Icon = campaign ? Megaphone : MessageSquareText;
	return (
		<button
			type="button"
			onClick={onClick}
			className="group flex w-full items-center gap-3 px-4 py-4 text-left transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:gap-4 sm:px-5"
		>
			<span
				className={cn(
					"hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex",
					campaign ? "bg-info-surface text-info-surface-foreground" : "bg-success-surface text-success-surface-foreground",
				)}
			>
				<Icon className="size-5" />
			</span>
			<span className="grid min-w-0 flex-1 items-center gap-2 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_auto] lg:gap-5">
				<span className="flex min-w-0 flex-col gap-1">
					<span className="text-micro uppercase tracking-wide text-muted-foreground">{campaign ? "Ativar campanha" : "Enviar template à Meta"}</span>
					<span className="truncate text-base font-bold">{review?.nome || request.resumo.descricao}</span>
				</span>
				<span className="flex min-w-0 flex-col gap-0.5">
					<span className="truncate font-medium">
						{review?.conexao ?? "Agente MCP"} · {request.solicitante?.nome ?? "Sem responsável"}
					</span>
					<span className="text-xs text-muted-foreground">
						{automatic
							? `Executada automaticamente em ${formatDateAsLocale(request.dataConsumo ?? request.dataInsercao, true)}`
							: `Solicitada em ${formatDateAsLocale(request.dataInsercao, true)}`}
					</span>
				</span>
				<AgentApprovalStatus request={request} now={now} />
			</span>
			<ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
		</button>
	);
}
