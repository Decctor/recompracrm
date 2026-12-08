"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { getErrorMessage } from "@/lib/errors";
import { formatNameAsInitials } from "@/lib/formatting";
import { updateSellerCompetitionPrizeDelivery } from "@/lib/mutations/seller-competitions";
import { useSellerCompetitionHistory } from "@/lib/queries/seller-competitions";
import { formatPoints } from "@/lib/seller-competitions/metrics";
import { PRIZE_DELIVERY_STATUS_LABELS, type TPrizeDeliveryStatus } from "@/lib/seller-competitions/prize-delivery";
import { cn } from "@/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { History } from "lucide-react";
import { toast } from "sonner";

const STATUS_CLASSNAMES: Record<TPrizeDeliveryStatus, string> = {
	SEM_PREMIO: "bg-muted text-muted-foreground",
	PENDENTE: "bg-warning-surface text-warning-surface-foreground",
	ENTREGUE: "bg-success-surface text-success-surface-foreground",
	CANCELADO: "bg-destructive-surface text-destructive-surface-foreground",
};
const MONEY_FORMATTER = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
/** As rodadas mais recentes aparecem de cara; uma competição semanal acumula 50 por ano. */
const RECENT_PERIODS_SHOWN = 3;

/**
 * O acerto do gestor: rodadas apuradas, quem ganhou o quê e se já recebeu. Prêmio que foi para o
 * financeiro se paga efetivando a conta a pagar — daqui mesmo, se o membro pode editar o financeiro.
 */
export function CompetitionPrizeHistory({
	competitionId,
	canEdit,
	canEditFinances,
}: {
	competitionId: string;
	canEdit: boolean;
	canEditFinances: boolean;
}) {
	const queryClient = useQueryClient();
	const { data, queryKey, isLoading, isError, error } = useSellerCompetitionHistory({ competitionId });

	const { mutate, isPending, variables } = useMutation({
		mutationKey: ["update-seller-competition-prize-delivery"],
		mutationFn: updateSellerCompetitionPrizeDelivery,
		onSuccess: (response) => toast.success(response.message),
		onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
		onSettled: () => queryClient.invalidateQueries({ queryKey }),
	});

	const [showAll, setShowAll] = useState(false);
	const periods = data?.periodos ?? [];
	const shownPeriods = showAll ? periods : periods.slice(0, RECENT_PERIODS_SHOWN);
	// O que o gestor ainda deve: prêmios em dinheiro sem entrega, de todas as rodadas (não só das visíveis).
	const pendingCash = periods
		.flatMap((period) => period.resultados)
		.filter((result) => result.entrega.status === "PENDENTE" && result.premiacaoValor !== null)
		.reduce((acc, result) => ({ count: acc.count + 1, total: acc.total + (result.premiacaoValor ?? 0) }), { count: 0, total: 0 });
	const now = Date.now();
	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon>
					<History />
				</Section.Icon>
				<Section.Title>Rodadas apuradas</Section.Title>
				{periods.length > 0 ? <Section.Count>{periods.length}</Section.Count> : null}
				{pendingCash.count > 0 ? (
					<Badge className="rounded-full bg-warning-surface text-[0.6rem] font-bold text-warning-surface-foreground">
						{MONEY_FORMATTER.format(pendingCash.total)} A PAGAR · {pendingCash.count} {pendingCash.count === 1 ? "PRÊMIO" : "PRÊMIOS"}
					</Badge>
				) : null}
			</Section.Header>
			{isLoading ? <Section.Body><p className="text-sm text-muted-foreground">Carregando...</p></Section.Body> : null}
			{isError ? <ErrorComponent msg={getErrorMessage(error)} /> : null}
			{data && periods.length === 0 ? (
				<Section.Body>
					<p className="text-sm text-muted-foreground">Nenhuma rodada apurada ainda. Cada rodada é apurada sozinha no horário definido, no dia seguinte ao fim dela.</p>
				</Section.Body>
			) : null}
			{periods.length > 0 ? (
				<Section.Bleed>
					{shownPeriods.map((period) => (
						<div key={period.id} className="flex flex-col gap-2 border-b border-border px-3 py-3 last:border-b-0">
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-sm font-bold tabular-nums">{period.rotulo}</span>
								<span className="text-[0.7rem] text-muted-foreground">
									{period.participantes} participantes · {period.apuracaoAutomatica ? "apurada automaticamente" : "apurada manualmente"}
								</span>
							</div>
							{period.resultados.length === 0 ? (
								<p className="text-xs text-muted-foreground">Ninguém pontuou nesta rodada.</p>
							) : (
								<ul className="flex flex-col gap-1.5">
									{period.resultados.map((result) => {
										const delivery = result.entrega;
										const isMutating = isPending && variables?.resultId === result.id;
										const paymentDueAt = delivery.status === "PENDENTE" && delivery.viaFinanceiro && result.dataPrevisaoPagamento ? new Date(result.dataPrevisaoPagamento) : null;
										const isOverdue = !!paymentDueAt && paymentDueAt.getTime() < now;
										return (
											<li key={result.id} className="flex flex-wrap items-center gap-2">
												<span className="w-6 text-center text-xs font-bold tabular-nums">{result.posicao}º</span>
												<Avatar className="size-6">
													<AvatarImage src={result.vendedorAvatarUrl ?? undefined} alt={result.vendedorNome} />
													<AvatarFallback className="text-[0.55rem]">{formatNameAsInitials(result.vendedorNome)}</AvatarFallback>
												</Avatar>
												<span className="min-w-0 flex-1 truncate text-sm font-medium">{result.vendedorNome}</span>
												<span className="text-xs text-muted-foreground tabular-nums">{formatPoints(result.pontuacao)}</span>
												{result.premiacaoDescricao ? (
													<>
														<span className="w-full text-xs sm:w-auto">
															{result.premiacaoDescricao}
															{result.premiacaoValor !== null ? ` · ${MONEY_FORMATTER.format(result.premiacaoValor)}` : ""}
														</span>
														<Badge className={cn("rounded-full text-[0.6rem] font-bold", STATUS_CLASSNAMES[delivery.status])}>
															{PRIZE_DELIVERY_STATUS_LABELS[delivery.status]}
															{delivery.data ? ` ${DATE_FORMATTER.format(new Date(delivery.data))}` : ""}
														</Badge>
														{paymentDueAt ? (
															<span className={cn("text-[0.65rem]", isOverdue ? "font-bold text-destructive" : "text-muted-foreground")}>
																{isOverdue ? `vencido desde ${DATE_FORMATTER.format(paymentDueAt)}` : `a pagar até ${DATE_FORMATTER.format(paymentDueAt)}`}
															</span>
														) : null}
														{canEdit && delivery.status === "PENDENTE" && (!delivery.viaFinanceiro || canEditFinances) ? (
															<Button size="xs" variant="outline" disabled={isMutating} onClick={() => mutate({ resultId: result.id, delivered: true })}>
																{delivery.viaFinanceiro ? "PAGAR" : "MARCAR ENTREGUE"}
															</Button>
														) : null}
														{canEdit && delivery.status === "ENTREGUE" && !delivery.viaFinanceiro ? (
															<Button size="xs" variant="ghost" disabled={isMutating} onClick={() => mutate({ resultId: result.id, delivered: false })}>
																DESFAZER
															</Button>
														) : null}
													</>
												) : null}
											</li>
										);
									})}
								</ul>
							)}
						</div>
					))}
					{periods.length > RECENT_PERIODS_SHOWN ? (
						<div className="flex justify-center px-3 py-2">
							<Button size="xs" variant="ghost" onClick={() => setShowAll((current) => !current)}>
								{showAll ? "MOSTRAR SÓ AS RECENTES" : `VER TODAS AS ${periods.length} RODADAS`}
							</Button>
						</div>
					) : null}
				</Section.Bleed>
			) : null}
		</Section.Root>
	);
}
