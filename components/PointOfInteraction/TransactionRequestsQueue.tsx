"use client";

import type { TGetPoiTransactionRequestsOutput } from "@/app/api/point-of-interaction/transaction-requests/management/route";
import { ApproveTransaction } from "@/components/Modals/TransactionRequests/ApproveTransaction";
import { RejectTransaction } from "@/components/Modals/TransactionRequests/RejectTransaction";
import { PoiOperationBadge, POI_OPERATION_KINDS, type TPoiOperationKind } from "@/components/PointOfInteraction/operation-kinds";
import { Button } from "@/components/ui/button";
import { formatCashbackValue, formatDateAsLocale, formatToMoney, formatToPhone } from "@/lib/formatting";
import { usePoiTransactionRequestsRealtime } from "@/lib/hooks/use-supabase-realtime";
import { readPoiSummaryPrizes, type TPoiTransactionRequestSummary } from "@/lib/point-of-interaction/transaction-requests";
import { usePoiTransactionRequests } from "@/lib/queries/poi-transaction-requests";
import { cn } from "@/lib/utils";
import type { TCashbackProgramTerminologyEnum } from "@/schemas/enums";
import { useQueryClient } from "@tanstack/react-query";
import { BadgePercent, CheckCheck, Clock3, Gift, GitPullRequestArrow, Phone, RefreshCcw, X } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

// Acima disso, um pedido pendente fica vermelho: o cliente está esperando no balcão.
const PENDING_WARNING_MINUTES = 5;

type PointOfInteractionTransactionRequestsQueueProps = {
	orgId: string;
	usuarioVendedorId: string | null;
	poiConfirmacaoValorObrigatoria: boolean;
	/** Pergunta quem fez a venda na aprovação, à parte do operador. */
	poiColetaVendedor: boolean;
};

type TQueueRequest = TGetPoiTransactionRequestsOutput["data"]["requests"][number];

type TApprovalCoupon = {
	cupomId: string;
	valorDesconto: number | null;
	titulo: string | null;
	codigo: string | null;
	validacaoModo: string | null;
	condicoesTexto: string | null;
};

type TApprovalFreeFormReward = {
	descricao: string;
	valor: number | null;
	saldoDisponivel: number | null;
	terminologia: TCashbackProgramTerminologyEnum;
};

type ApprovalTarget = {
	requestId: string;
	kind: TPoiOperationKind;
	clientDisplayName: string;
	valorBruto: number;
	valorFinal: number;
	valorResgate: number;
	requiresSaleValueConfirmation: boolean;
	coupon: TApprovalCoupon | null;
	freeFormReward: TApprovalFreeFormReward | null;
};

type RejectionTarget = {
	requestId: string;
	clientDisplayName: string;
	summary: { kind: TPoiOperationKind; title: string; details: string | null };
};

/** Relógio que avança sozinho, para o "há X min" da fila não congelar enquanto a tela fica aberta. */
function useNow(intervalMs: number) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
		return () => window.clearInterval(timer);
	}, [intervalMs]);
	return now;
}

function formatWaitingTime(minutes: number) {
	if (minutes < 1) return "agora";
	if (minutes < 60) return `há ${minutes} min`;
	const hours = Math.floor(minutes / 60);
	return `há ${hours} h`;
}

export function PointOfInteractionTransactionRequestsQueue({
	orgId,
	usuarioVendedorId,
	poiConfirmacaoValorObrigatoria,
	poiColetaVendedor,
}: PointOfInteractionTransactionRequestsQueueProps) {
	const queryClient = useQueryClient();
	const { data: requests = [], isLoading, queryKey } = usePoiTransactionRequests();
	const [approvalTarget, setApprovalTarget] = useState<ApprovalTarget | null>(null);
	const [rejectionTarget, setRejectionTarget] = useState<RejectionTarget | null>(null);
	const now = useNow(30_000);

	usePoiTransactionRequestsRealtime({
		orgId,
		queryKey,
	});

	const hasLinkedSeller = !!usuarioVendedorId;
	// Quem espera há mais tempo primeiro.
	const sortedRequests = [...requests].sort((a, b) => new Date(a.dataInsercao).getTime() - new Date(b.dataInsercao).getTime());
	const pendingCount = requests.filter((request) => request.status === "PENDENTE").length;

	return (
		<div className="bg-card border-border flex w-full flex-col gap-1 rounded-xl border px-3 py-4 shadow-2xs">
			<div className="flex flex-col">
				<div className="flex items-center justify-between">
					<div className="flex items-center gap-2">
						<h1 className="text-xs font-medium tracking-tight uppercase">SOLICITAÇÕES</h1>
						{pendingCount > 0 ? (
							<span className="rounded-full bg-brand px-2 py-0.5 text-[0.65rem] font-bold text-brand-foreground">
								{pendingCount} {pendingCount === 1 ? "pendente" : "pendentes"}
							</span>
						) : null}
					</div>
					<GitPullRequestArrow className="w-4 h-4 min-w-4 min-h-4" />
				</div>
				<p className="text-[0.65rem] text-muted-foreground">
					Solicitações enviadas pelo ponto de interação. Atualiza em tempo real; as mais antigas primeiro.
				</p>
			</div>

			{isLoading ? (
				<div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
					<RefreshCcw className="h-4 w-4 animate-spin" /> Carregando solicitações...
				</div>
			) : sortedRequests.length === 0 ? (
				<p className="py-4 text-sm text-muted-foreground">Nenhuma solicitação pendente no momento.</p>
			) : (
				// A linha se organiza pela largura da fila, não da tela: a sidebar e o hub decidem quanto
				// sobra, e no monitor do balcão (1024–1366px) o "lg" já cabia na tela mas não no cartão.
				<div className="@container mt-4 flex flex-col gap-2">
					{sortedRequests.map((request) => (
						<PoiTransactionRequestCard
							key={request.id}
							request={request}
							now={now}
							onApprove={(target) =>
								setApprovalTarget({
									...target,
									requestId: request.id,
									requiresSaleValueConfirmation: poiConfirmacaoValorObrigatoria && target.kind !== "prize" && target.kind !== "free-form",
								})
							}
							onReject={(target) => setRejectionTarget({ ...target, requestId: request.id })}
						/>
					))}
				</div>
			)}

			{approvalTarget ? (
				<ApproveTransaction
					orgId={orgId}
					requestId={approvalTarget.requestId}
					kind={approvalTarget.kind}
					clientDisplayName={approvalTarget.clientDisplayName}
					valorBruto={approvalTarget.valorBruto}
					valorFinal={approvalTarget.valorFinal}
					valorResgate={approvalTarget.valorResgate}
					coupon={approvalTarget.coupon}
					freeFormReward={approvalTarget.freeFormReward}
					hasLinkedSeller={hasLinkedSeller}
					requiresOperatorPassword={poiConfirmacaoValorObrigatoria}
					requiresSaleValueConfirmation={approvalTarget.requiresSaleValueConfirmation}
					// Recompensa avulsa não cria venda: não há a quem creditar.
					collectsSaleSeller={poiColetaVendedor && approvalTarget.kind !== "free-form"}
					closeModal={() => setApprovalTarget(null)}
					callbacks={{
						onSuccess: () => {
							queryClient.invalidateQueries({ queryKey });
							queryClient.invalidateQueries({ queryKey: ["sales"] });
							// O hub mostra a venda aprovada no histórico e na contagem do operador.
							queryClient.invalidateQueries({ queryKey: ["poi-hub-history"] });
							queryClient.invalidateQueries({ queryKey: ["poi-hub-summary"] });
						},
					}}
				/>
			) : null}

			{rejectionTarget ? (
				<RejectTransaction
					requestId={rejectionTarget.requestId}
					clientDisplayName={rejectionTarget.clientDisplayName}
					summary={rejectionTarget.summary}
					closeModal={() => setRejectionTarget(null)}
					callbacks={{
						onSuccess: () => {
							queryClient.invalidateQueries({ queryKey });
							queryClient.invalidateQueries({ queryKey: ["poi-hub-history"] });
						},
					}}
				/>
			) : null}
		</div>
	);
}

/** O tipo da operação pedida, pelo resumo gravado na solicitação. */
function resolveRequestKind(resumo: Partial<TPoiTransactionRequestSummary> | null): TPoiOperationKind {
	if (resumo?.recompensaAvulsa) return "free-form";
	if (resumo?.venda?.modo === "RECOMPENSA") return "prize";
	if ((resumo?.venda?.valorResgate ?? 0) > 0) return "discount";
	return "sale-only";
}

function RequestValue({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
	return (
		<span className="flex min-w-0 flex-col">
			<span className="text-[0.65rem] font-semibold uppercase text-muted-foreground">{label}</span>
			<span className={cn("truncate text-xs font-semibold", className)}>{value}</span>
		</span>
	);
}

function PoiTransactionRequestCard({
	request,
	now,
	onApprove,
	onReject,
}: {
	request: TQueueRequest;
	now: number;
	onApprove: (data: Omit<ApprovalTarget, "requestId" | "requiresSaleValueConfirmation">) => void;
	onReject: (data: Omit<RejectionTarget, "requestId">) => void;
}) {
	// `resumoSolicitacao` é jsonb sem tipo no Drizzle; o formato persistido é o do builder.
	const resumo = request.resumoSolicitacao as Partial<TPoiTransactionRequestSummary> | null;
	const kind = resolveRequestKind(resumo);
	const kindMeta = POI_OPERATION_KINDS[kind];
	const clientName = request.cliente?.nome ?? resumo?.cliente?.nome ?? "Cliente não identificado";
	const clientPhone = request.cliente?.telefone ?? resumo?.cliente?.telefone ?? null;
	const requestCoupon: TApprovalCoupon | null = resumo?.cupom
		? {
				cupomId: resumo.cupom.cupomId,
				valorDesconto: resumo.cupom.valorDesconto ?? null,
				titulo: resumo.cupom.titulo ?? null,
				codigo: resumo.cupom.codigo ?? null,
				validacaoModo: resumo.cupom.validacaoModo ?? null,
				condicoesTexto: resumo.cupom.condicoesTexto ?? null,
			}
		: null;
	// Saldo e moeda do programa do cliente: o operador define o débito da recompensa avulsa contra eles.
	const clientBalance = request.cliente?.saldos?.[0] ?? null;
	const terminology = clientBalance?.programa?.terminologia ?? "DINHEIRO";
	const freeFormReward: TApprovalFreeFormReward | null = resumo?.recompensaAvulsa
		? {
				descricao: resumo.recompensaAvulsa.descricao,
				valor: resumo.recompensaAvulsa.valor ?? null,
				saldoDisponivel: clientBalance?.saldoValorDisponivel ?? null,
				terminologia: terminology,
			}
		: null;

	// Uma linha por recompensa (formato atual ou legado singular, via helper). `transacaoResgate`
	// aponta para UMA recompensa (FK única): serve só de fallback para a primeira linha quando o
	// resumo não gravou título/imagem.
	const summaryPrizes = readPoiSummaryPrizes(resumo ? { recompensas: resumo.recompensas ?? [], recompensa: resumo.recompensa } : null);
	const linkedPrize = request.transacaoResgate?.resgateRecompensa ?? null;
	const prizeRows = summaryPrizes.map((prize, index) => ({
		prizeId: prize.prizeId,
		quantity: prize.quantity,
		valueTotal: prize.prizeValue * prize.quantity,
		titulo: prize.prizeTitulo ?? (index === 0 ? (linkedPrize?.descricao ?? null) : null),
		imageUrl: prize.prizeImageUrl ?? (index === 0 ? (linkedPrize?.imagemCapaUrl ?? null) : null),
	}));
	// Solicitação antiga sem recompensas no resumo mas com a transação de resgate vinculada.
	if (prizeRows.length === 0 && linkedPrize && (linkedPrize.descricao || linkedPrize.imagemCapaUrl)) {
		prizeRows.push({
			prizeId: linkedPrize.id,
			quantity: 1,
			valueTotal: 0,
			titulo: linkedPrize.descricao ?? null,
			imageUrl: linkedPrize.imagemCapaUrl ?? null,
		});
	}
	const totalPrizeUnits = prizeRows.reduce((sum, row) => sum + row.quantity, 0);

	const valorBruto = resumo?.venda?.valorBruto ?? 0;
	const valorResgate = resumo?.venda?.valorResgate ?? 0;
	const valorFinal = resumo?.venda?.valorFinal ?? 0;
	const deliveryMode = resumo?.venda?.entregaModalidade ?? null;

	const waitingMinutes = Math.max(0, Math.floor((now - new Date(request.dataInsercao).getTime()) / 60_000));
	const isPending = request.status === "PENDENTE";
	const isLate = isPending && waitingMinutes >= PENDING_WARNING_MINUTES;

	const rejectionSummary: RejectionTarget["summary"] =
		kind === "free-form"
			? {
					kind,
					title: freeFormReward?.descricao ?? "Recompensa avulsa",
					details: freeFormReward?.valor != null ? `Débito ${formatCashbackValue(freeFormReward.valor, terminology)}` : "Débito a definir",
				}
			: kind === "prize"
				? {
						kind,
						title: prizeRows.map((row) => `${row.titulo ?? "Recompensa"} ×${row.quantity}`).join(", ") || "Recompensa",
						details: `Resgate ${formatCashbackValue(valorResgate, terminology)} · final ${formatToMoney(valorFinal)}`,
					}
				: {
						kind,
						title: `Venda de ${formatToMoney(valorBruto)}`,
						details: valorResgate > 0 ? `Desconto ${formatToMoney(valorResgate)} · final ${formatToMoney(valorFinal)}` : null,
					};

	const statusPill = (
		<span
			title={formatDateAsLocale(request.dataInsercao, true) ?? undefined}
			className={cn(
				"flex w-fit items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-[0.7rem] font-semibold tracking-tight uppercase bg-secondary text-foreground",
				{
					"bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300": isPending && !isLate,
					"bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300": isLate || request.status === "REJEITADO",
					"bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300": request.status === "APROVADO",
				},
			)}
		>
			<Clock3 className="h-3.5 w-3.5 min-h-3.5 min-w-3.5" />
			{request.status}
			{isPending ? <span className="normal-case">· {formatWaitingTime(waitingMinutes)}</span> : null}
		</span>
	);

	// Três larguras da fila (container query, não viewport):
	// - estreita: o cartão empilha, com espera e ações numa linha no rodapé;
	// - média (@3xl): cliente, operação e valores numa linha; espera e ações no rodapé;
	// - larga (@6xl): tudo numa linha, colunas alinhadas entre os cartões.
	// Nenhuma coluna tem mínimo fixo (`minmax(0, …)`): o que não cabe trunca, e as ações nunca saem
	// do cartão — antes, os mínimos somavam mais de 1000px e "APROVAR" sumia no monitor do balcão.
	return (
		<div className="bg-card border border-border grid w-full grid-cols-1 gap-3 rounded-xl px-3 py-3 shadow-2xs @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1.1fr)] @3xl:items-center @3xl:gap-x-4 @3xl:pl-4 @6xl:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_auto_auto]">
			<div className="flex min-w-0 flex-col gap-0.5">
				<h2 className="truncate text-sm font-bold tracking-tight">{clientName}</h2>
				<span className="flex items-center gap-1 text-[0.7rem] text-muted-foreground">
					<Phone className="w-3 h-3 min-w-3 min-h-3" />
					{clientPhone ? formatToPhone(clientPhone) : "Telefone não informado"}
				</span>
			</div>

			<div className="flex min-w-0 flex-col gap-1.5">
				{requestCoupon ? (
					<div className="flex items-center gap-2.5 rounded-lg border border-brand/30 bg-brand/5 py-1.5 pr-2.5 pl-1.5">
						<div className="flex h-8 w-8 min-h-8 min-w-8 items-center justify-center rounded-md bg-brand/15">
							<BadgePercent className="h-4 w-4 text-foreground/80" />
						</div>
						<div className="flex min-w-0 flex-col">
							<p className="truncate text-[0.65rem] font-semibold uppercase tracking-tight text-foreground/80">
								Cupom {requestCoupon.codigo ?? ""}
								{requestCoupon.titulo ? ` — ${requestCoupon.titulo}` : ""}
							</p>
							<p className="text-xs font-bold">
								{requestCoupon.valorDesconto ? `Desconto: ${formatToMoney(requestCoupon.valorDesconto)}` : "Desconto a informar na aprovação"}
							</p>
							{requestCoupon.condicoesTexto ? (
								<p className="truncate text-[0.65rem] text-muted-foreground">Condições: {requestCoupon.condicoesTexto}</p>
							) : null}
						</div>
					</div>
				) : null}

				{freeFormReward ? (
					<div className={cn("flex items-center gap-2.5 rounded-lg border py-1.5 pr-2.5 pl-1.5", kindMeta.classes.surface)}>
						<div className={cn("flex h-8 w-8 min-h-8 min-w-8 items-center justify-center rounded-md", kindMeta.classes.iconTile)}>
							<kindMeta.icon className="h-4 w-4" />
						</div>
						<div className="flex min-w-0 flex-col">
							<p className={cn("text-[0.65rem] font-semibold uppercase tracking-tight", kindMeta.classes.text)}>Recompensa avulsa</p>
							<p className={cn("text-xs font-bold break-words", kindMeta.classes.title)}>{freeFormReward.descricao}</p>
							<p className="text-[0.65rem] text-muted-foreground">
								{freeFormReward.valor != null ? (
									`Débito: ${formatCashbackValue(freeFormReward.valor, terminology)}`
								) : (
									<strong className="font-semibold text-amber-700 dark:text-amber-400">Débito a definir na aprovação</strong>
								)}
								{freeFormReward.saldoDisponivel != null ? ` · Saldo: ${formatCashbackValue(freeFormReward.saldoDisponivel, terminology)}` : null}
							</p>
						</div>
					</div>
				) : null}

				{kind === "prize" && prizeRows.length > 0 ? (
					<div className={cn("flex flex-col gap-1.5 rounded-lg border py-1.5 pr-2.5 pl-1.5", kindMeta.classes.surface)}>
						{prizeRows.map((row) => (
							<div key={row.prizeId} className="flex items-center gap-2.5">
								{row.imageUrl ? (
									<img src={row.imageUrl} alt={row.titulo ?? "Prêmio"} className="h-8 w-8 min-h-8 min-w-8 rounded-md object-cover" />
								) : (
									<div className="flex h-8 w-8 min-h-8 min-w-8 items-center justify-center rounded-md bg-violet-100 dark:bg-violet-900/30">
										<Gift className="h-4 w-4 text-violet-600 dark:text-violet-300" />
									</div>
								)}
								<div className="flex min-w-0 flex-1 flex-col">
									<p className={cn("text-[0.65rem] font-semibold uppercase tracking-tight", kindMeta.classes.text)}>
										{totalPrizeUnits === 1 ? "Prêmio resgatado" : `Prêmios resgatados (${totalPrizeUnits})`}
									</p>
									<p className={cn("truncate text-xs font-bold", kindMeta.classes.title)}>{row.titulo ?? "Recompensa"}</p>
								</div>
								{row.quantity > 1 ? (
									<span className="rounded-full bg-violet-200 px-2 py-0.5 text-[0.65rem] font-black text-violet-900 dark:bg-violet-800/40 dark:text-violet-100">
										×{row.quantity}
									</span>
								) : null}
							</div>
						))}
					</div>
				) : null}

				{!requestCoupon && !freeFormReward && !(kind === "prize" && prizeRows.length > 0) ? (
					<div className="flex flex-wrap items-center gap-2">
						<PoiOperationBadge kind={kind} />
						<span className="text-[0.7rem] text-muted-foreground">
							{kind === "discount" ? "Usa saldo como desconto" : "Venda sem uso de saldo"}
							{deliveryMode ? ` · ${deliveryMode.toLowerCase()}` : ""}
						</span>
					</div>
				) : (
					<PoiOperationBadge kind={kind} className="w-fit" />
				)}
			</div>

			{kind === "free-form" ? (
				<span className="text-xs text-muted-foreground">Sem venda · só débito de saldo</span>
			) : (
				<div className="grid grid-cols-3 gap-2">
					<RequestValue label="Bruto" value={formatToMoney(valorBruto)} />
					<RequestValue
						label={requestCoupon && valorResgate <= 0 ? "Cupom" : "Resgate"}
						value={
							valorResgate > 0
								? `− ${kind === "prize" ? formatCashbackValue(valorResgate, terminology) : formatToMoney(valorResgate)}`
								: requestCoupon?.valorDesconto
									? `− ${formatToMoney(requestCoupon.valorDesconto)}`
									: "—"
						}
						className={
							valorResgate > 0 ? kindMeta.classes.amount : requestCoupon?.valorDesconto ? "text-warning-surface-foreground" : "text-muted-foreground"
						}
					/>
					<RequestValue label="Final" value={formatToMoney(valorFinal)} />
				</div>
			)}

			<div className="flex flex-wrap items-center justify-between gap-2 @3xl:col-span-full @6xl:contents">
				{statusPill}

				<div className="ml-auto flex shrink-0 items-center gap-2">
					<Button
						variant="ghost-destructive"
						className="flex items-center gap-1.5"
						size="sm"
						onClick={() => onReject({ clientDisplayName: clientName, summary: rejectionSummary })}
					>
						<X className="w-4 min-w-4 h-4 min-h-4" />
						REJEITAR
					</Button>
					<Button
						variant="brand"
						className="flex items-center gap-1.5"
						size="sm"
						onClick={() =>
							onApprove({
								kind,
								clientDisplayName: clientName,
								valorBruto,
								valorFinal,
								valorResgate,
								coupon: requestCoupon,
								freeFormReward,
							})
						}
					>
						<CheckCheck className="w-4 min-w-4 h-4 min-h-4" />
						APROVAR
					</Button>
				</div>
			</div>
		</div>
	);
}
