"use client";

import type { TSalesOperationPermissions } from "@/lib/permissions/sales";
import type { TGetSalesSessionsOutputDefault } from "@/app/api/pos/sales-sessions/route";
import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import CloseSalesSession from "@/components/Modals/Internal/SalesSessions/CloseSalesSession";
import OpenSalesSession from "@/components/Modals/Internal/SalesSessions/OpenSalesSession";
import RegisterMovement from "@/components/Modals/Internal/SalesSessions/RegisterMovement";
import SalesSessionDetail from "@/components/Modals/Internal/SalesSessions/SalesSessionDetail";
import { Button } from "@/components/ui/button";
import { Chip, type ChipSize } from "@/components/ui/chip";
import { InteractiveFilter, type InteractiveFilterOption } from "@/components/ui/interactive-filter";
import { getErrorMessage } from "@/lib/errors";
import { formatToMoney } from "@/lib/formatting";
import { useSalesSessions } from "@/lib/queries/sales-sessions";
import { cn } from "@/lib/utils";
import dayjs from "dayjs";
import {
	ArrowRightLeft,
	CheckCircle2,
	ChevronLeft,
	ChevronRight,
	CircleCheckBig,
	CircleOff,
	ListFilter,
	LockKeyhole,
	Wallet,
} from "lucide-react";
import { useMemo, useState } from "react";

type SalesSessionRow = TGetSalesSessionsOutputDefault["sessions"][number];
type StatusFilter = "TODAS" | "ABERTA" | "FECHADA" | "CONFERIDA" | "CANCELADA";
type ActiveStatusFilter = Exclude<StatusFilter, "TODAS">;

type CashSessionsPageProps = {
	sessionsConfig: { requireOpeningFloat: boolean; blindCount: boolean };
	cashPermissions: TSalesOperationPermissions;
};

const STATUS_FILTER_META: Record<ActiveStatusFilter, { label: string; optionLabel: string }> = {
	ABERTA: { label: "ABERTA", optionLabel: "Abertas" },
	FECHADA: { label: "FECHADA", optionLabel: "Fechadas" },
	CONFERIDA: { label: "CONFERIDA", optionLabel: "Conferidas" },
	CANCELADA: { label: "CANCELADA", optionLabel: "Canceladas" },
};

function renderSessionStatusIcon(status: SalesSessionRow["status"], className?: string) {
	switch (status) {
		case "ABERTA":
			return <CheckCircle2 className={className} />;
		case "FECHADA":
			return <LockKeyhole className={className} />;
		case "CONFERIDA":
			return <CircleCheckBig className={className} />;
		case "CANCELADA":
			return <CircleOff className={className} />;
	}
}

const SESSION_STATUS_VARIANT: Record<SalesSessionRow["status"], "success" | "info" | "muted"> = {
	ABERTA: "success",
	FECHADA: "info",
	CONFERIDA: "success",
	CANCELADA: "muted",
};

function StatusBadge({ status, size = "md" }: { status: SalesSessionRow["status"]; size?: ChipSize }) {
	return (
		<Chip.Root variant={SESSION_STATUS_VARIANT[status] ?? "muted"} size={size} shape="xl" className={size === "sm" ? "py-1" : undefined}>
			<Chip.Icon>{renderSessionStatusIcon(status)}</Chip.Icon>
			<Chip.Label caps weight="bold">
				{status}
			</Chip.Label>
		</Chip.Root>
	);
}

type ActiveModal = { type: "open" } | { type: "movement" | "close" | "detail"; sessionId: string } | null;

export default function CashSessionsPage({ sessionsConfig, cashPermissions }: CashSessionsPageProps) {
	const [modal, setModal] = useState<ActiveModal>(null);

	const openSessions = useSalesSessions({ initialParams: { status: "ABERTA" } });
	const history = useSalesSessions();
	const statusFilter: StatusFilter = history.params.status ?? "TODAS";

	function applyStatus(value: StatusFilter) {
		history.updateParams({ status: value === "TODAS" ? null : value, page: 1 });
	}

	const statusFilterOptions = useMemo<InteractiveFilterOption<ActiveStatusFilter>[]>(
		() => [
			{
				id: "ABERTA",
				value: "ABERTA",
				label: STATUS_FILTER_META.ABERTA.optionLabel,
				startContent: renderSessionStatusIcon("ABERTA", "size-4 text-success-surface-foreground"),
			},
			{
				id: "FECHADA",
				value: "FECHADA",
				label: STATUS_FILTER_META.FECHADA.optionLabel,
				startContent: renderSessionStatusIcon("FECHADA", "size-4 text-info-surface-foreground"),
			},
			{
				id: "CONFERIDA",
				value: "CONFERIDA",
				label: STATUS_FILTER_META.CONFERIDA.optionLabel,
				startContent: renderSessionStatusIcon("CONFERIDA", "size-4 text-success-surface-foreground"),
			},
			{
				id: "CANCELADA",
				value: "CANCELADA",
				label: STATUS_FILTER_META.CANCELADA.optionLabel,
				startContent: renderSessionStatusIcon("CANCELADA", "size-4 text-muted-foreground"),
			},
		],
		[],
	);

	const openList = openSessions.data?.sessions ?? [];

	return (
		<div className="text-numeric flex w-full flex-col gap-6 p-1">
			{cashPermissions.operarCaixa ? (
				<div className="flex items-center justify-end">
					<Button onClick={() => setModal({ type: "open" })} className="gap-1.5">
						<Wallet className="h-4 w-4" />
						ABRIR CAIXA
					</Button>
				</div>
			) : null}

			{/* Caixas abertos */}
			<section className="flex flex-col gap-3">
				<span className="text-label text-muted-foreground">Caixas abertos</span>
				{openSessions.isLoading ? (
					<LoadingComponent />
				) : openList.length === 0 ? (
					<div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
						Nenhum caixa aberto no momento.
					</div>
				) : (
					<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
						{openList.map((session) => (
							<div key={session.id} className="flex flex-col gap-3 rounded-2xl border border-primary/25 bg-primary/[0.05] p-4">
								<div className="flex items-center justify-between gap-2">
									<span className="truncate font-bold text-sm">{session.vendedorPadrao?.nome ?? "Sem vendedor padrão"}</span>
									<StatusBadge status={session.status} />
								</div>
								<div className="flex flex-col gap-0.5 text-xs text-muted-foreground">
									<span>Aberto em {dayjs(session.dataAbertura).format("DD/MM HH:mm")}</span>
									<span>Fundo de troco {formatToMoney(session.saldoInicial)}</span>
								</div>
								{cashPermissions.movimentarCaixa || cashPermissions.operarCaixa ? (
									<div className="flex items-center gap-2">
										{cashPermissions.movimentarCaixa ? (
											<Button variant="ghost" size="sm" className="flex-1 gap-1.5" onClick={() => setModal({ type: "movement", sessionId: session.id })}>
												<ArrowRightLeft className="h-4 w-4" />
												MOVIMENTO
											</Button>
										) : null}
										{cashPermissions.operarCaixa ? (
											<Button size="sm" className="flex-1 gap-1.5" onClick={() => setModal({ type: "close", sessionId: session.id })}>
												<LockKeyhole className="h-4 w-4" />
												FECHAR CAIXA
											</Button>
										) : null}
									</div>
								) : null}
							</div>
						))}
					</div>
				)}
			</section>

			{/* Histórico */}
			<section className="flex flex-col gap-3">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<span className="text-label text-muted-foreground">Histórico</span>
					<InteractiveFilter.Root className="w-fit">
						<InteractiveFilter.Trigger>
							<InteractiveFilter.Icon>
								<ListFilter className="h-4 w-4 min-h-4 min-w-4" />
								<InteractiveFilter.Label>SITUAÇÃO</InteractiveFilter.Label>
							</InteractiveFilter.Icon>
							<InteractiveFilter.Value>
								{statusFilter !== "TODAS" ? (
									<strong>{STATUS_FILTER_META[statusFilter].optionLabel.toUpperCase()}</strong>
								) : (
									<span>TODAS</span>
								)}
							</InteractiveFilter.Value>
							{statusFilter !== "TODAS" ? <InteractiveFilter.Clear onClear={() => applyStatus("TODAS")} /> : null}
						</InteractiveFilter.Trigger>
						<InteractiveFilter.Content className="w-64 p-0" align="end">
							<InteractiveFilter.SingleContent
								options={statusFilterOptions}
								value={statusFilter === "TODAS" ? null : statusFilter}
								onChange={(nextStatus) => applyStatus(nextStatus)}
								onClear={() => applyStatus("TODAS")}
								isCleared={statusFilter === "TODAS"}
								clearLabel="Todas"
								searchPlaceholder="Buscar situação..."
								emptyLabel="Nenhuma situação encontrada."
							/>
						</InteractiveFilter.Content>
					</InteractiveFilter.Root>
				</div>

				{history.isLoading ? (
					<LoadingComponent />
				) : history.isError ? (
					<ErrorComponent msg={getErrorMessage(history.error)} />
				) : (history.data?.sessions.length ?? 0) === 0 ? (
					<div className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Nenhuma sessão encontrada.</div>
				) : (
					<div className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl border border-border">
						{history.data?.sessions.map((session) => (
							<button
								key={session.id}
								type="button"
								onClick={() => setModal({ type: "detail", sessionId: session.id })}
								className="flex items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-muted/50"
							>
								<div className="flex min-w-0 flex-col">
									<span className="truncate font-semibold text-sm">{session.vendedorPadrao?.nome ?? "Sem vendedor padrão"}</span>
									<span className="text-[11px] text-muted-foreground">
										{dayjs(session.dataAbertura).format("DD/MM HH:mm")}
										{session.dataFechamento ? ` → ${dayjs(session.dataFechamento).format("DD/MM HH:mm")}` : ""}
									</span>
								</div>
								<div className="flex items-center gap-4">
									{session.diferencaTotal !== null && session.diferencaTotal !== undefined ? (
										<span
											className={cn(
												"font-bold text-xs",
												session.diferencaTotal === 0
													? "text-muted-foreground"
													: session.diferencaTotal > 0
														? "text-success-surface-foreground"
														: "text-destructive-surface-foreground",
											)}
										>
											{session.diferencaTotal > 0 ? "+" : ""}
											{formatToMoney(session.diferencaTotal)}
										</span>
									) : null}
									<StatusBadge status={session.status} size="sm" />
								</div>
							</button>
						))}
					</div>
				)}

				{(history.data?.totalPages ?? 0) > 1 ? (
					<div className="flex items-center justify-center gap-3">
						<Button
							variant="outline"
							size="sm"
							disabled={history.params.page <= 1}
							onClick={() => history.updateParams({ page: Math.max(1, history.params.page - 1) })}
						>
							<ChevronLeft className="h-4 w-4" />
						</Button>
						<span className="text-xs text-muted-foreground">
							{history.params.page} / {history.data?.totalPages}
						</span>
						<Button
							variant="outline"
							size="sm"
							disabled={history.params.page >= (history.data?.totalPages ?? 1)}
							onClick={() => history.updateParams({ page: Math.min(history.data?.totalPages ?? 1, history.params.page + 1) })}
						>
							<ChevronRight className="h-4 w-4" />
						</Button>
					</div>
				) : null}
			</section>

			{modal?.type === "open" ? <OpenSalesSession closeModal={() => setModal(null)} requireOpeningFloat={sessionsConfig.requireOpeningFloat} /> : null}
			{modal?.type === "movement" ? <RegisterMovement sessionId={modal.sessionId} closeModal={() => setModal(null)} /> : null}
			{modal?.type === "close" ? (
				<CloseSalesSession sessionId={modal.sessionId} closeModal={() => setModal(null)} blindCount={sessionsConfig.blindCount} />
			) : null}
			{modal?.type === "detail" ? (
				<SalesSessionDetail sessionId={modal.sessionId} closeModal={() => setModal(null)} canReview={cashPermissions.conferirCaixa} />
			) : null}
		</div>
	);
}
