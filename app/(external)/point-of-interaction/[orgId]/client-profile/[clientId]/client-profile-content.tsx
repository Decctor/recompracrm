"use client";

import { Button } from "@/components/ui/button";
import { captureClientEvent } from "@/lib/analytics/posthog-client";
import { formatCashbackValue, formatDateAsLocale } from "@/lib/formatting";
import { resolveRewardProgress, summarizeExpiringBalance } from "@/lib/point-of-interaction/club-profile";
import { cn } from "@/lib/utils";
import type { TCashbackProgramEntity } from "@/services/drizzle/schema/cashback-programs";
import { ArrowLeft, ArrowRight, Clock, Gift, History, PartyPopper } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo } from "react";
import { ClubIdentityCard } from "../../_shared/components/club-identity-card";
import { ClubLinkAccess } from "../../_shared/components/club-link-access";
import { getCashbackAccumulationCopy } from "../../_shared/helpers/cashback-copy";

type TTransaction = {
	id: string;
	tipo: "ACÚMULO" | "RESGATE" | "EXPIRAÇÃO" | "CANCELAMENTO";
	valor: number;
	valorRestante: number;
	dataInsercao: Date;
	expiracaoData: Date | null;
};

type ClientProfileContentProps = {
	org: { id: string; nome: string; logoUrl: string | null };
	mode: "kiosk" | "mobile";
	// Chegada via cadastro no fluxo de clube: boas-vindas com a regra de acúmulo.
	showWelcome: boolean;
	cashbackProgram: TCashbackProgramEntity;
	client: {
		id: string;
		nome: string;
		telefone: string;
		dataInsercao: Date | null;
		metadataTotalCompras: number | null;
	};
	balance: { saldoValorDisponivel: number; dataAdesao: Date | null };
	transactions: TTransaction[];
	expiringAccumulations: { valorRestante: number; expiracaoData: Date | null }[];
	rewards: { id: string; titulo: string; valor: number; imagemCapaUrl: string | null }[];
	/** Código do link pessoal do extrato (lib/links), resolvido no servidor. */
	clubLinkCode: string | null;
	canStartTransaction: boolean;
};

const TRANSACTION_LABELS: Record<TTransaction["tipo"], string> = {
	ACÚMULO: "Acúmulo",
	RESGATE: "Resgate",
	EXPIRAÇÃO: "Expiração",
	CANCELAMENTO: "Cancelamento",
};

/**
 * Extrato do clube: o que o cliente tem, o que dá para trocar, o que vence e o que aconteceu — nessa
 * ordem, porque é a ordem das perguntas de quem abre o próprio saldo. Abre no totem (após a
 * identificação) e no celular (pelo link pessoal, lib/links).
 */
export default function ClientProfileContent({
	org,
	mode,
	showWelcome,
	cashbackProgram,
	client,
	balance,
	transactions,
	expiringAccumulations,
	rewards,
	clubLinkCode,
	canStartTransaction,
}: ClientProfileContentProps) {
	const isKiosk = mode === "kiosk";
	const terminology = cashbackProgram.terminologia;
	const saldo = balance.saldoValorDisponivel;

	useEffect(() => {
		captureClientEvent({
			event: "view_point_of_interaction_profile",
			properties: { organization_id: org.id, client_id: client.id },
		});
	}, [org.id, client.id]);

	const expiring = useMemo(() => summarizeExpiringBalance({ accumulations: expiringAccumulations }), [expiringAccumulations]);
	const rewardProgress = useMemo(() => resolveRewardProgress({ rewards, saldo }), [rewards, saldo]);
	const firstName = client.nome.trim().split(/\s+/)[0] ?? "";

	return (
		<div className="min-h-full w-full bg-[var(--poi-tint)] dark:bg-background px-4 py-5 md:px-8 md:py-8">
			<div
				className={cn("mx-auto grid w-full grid-cols-1 gap-5 md:gap-6", isKiosk ? "max-w-6xl md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : "max-w-md")}
			>
				{/* Coluna da identidade: quem é, quanto tem, o que fazer agora */}
				<div className="flex min-w-0 flex-col gap-4">
					{isKiosk ? (
						<Button variant="ghost" size="sm" asChild className="w-fit -ml-2 text-muted-foreground hover:text-foreground">
							<Link href={`/point-of-interaction/${org.id}`}>
								<ArrowLeft className="size-4" aria-hidden="true" />
								Voltar ao início
							</Link>
						</Button>
					) : null}

					{showWelcome ? (
						<div className="flex items-center gap-3 rounded-2xl bg-brand px-4 py-3.5 text-brand-foreground">
							<PartyPopper className="size-6 shrink-0" aria-hidden="true" />
							<div className="min-w-0">
								<p className="text-base font-extrabold leading-tight">Bem-vindo ao clube{firstName ? `, ${firstName}` : ""}!</p>
								<p className="text-sm leading-snug opacity-90">{getCashbackAccumulationCopy(cashbackProgram)}</p>
							</div>
						</div>
					) : null}

					<ClubIdentityCard
						org={{ nome: org.nome, logoUrl: org.logoUrl }}
						programTitle={cashbackProgram.titulo}
						client={{ nome: client.nome, telefone: client.telefone, metadataTotalCompras: client.metadataTotalCompras }}
						saldoDisponivel={saldo}
						terminologia={terminology}
						dataAdesao={balance.dataAdesao ?? client.dataInsercao}
						size={isKiosk ? "kiosk" : "mobile"}
						phoneDisplay="masked"
					/>

					{expiring ? (
						<div className="flex items-start gap-3 rounded-2xl bg-warning-surface px-4 py-3.5 text-warning-surface-foreground">
							<Clock className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
							<p className="text-sm leading-snug">
								<span className="font-bold">{formatCashbackValue(expiring.valor, terminology)}</span> vencem a partir de{" "}
								<span className="font-bold">{formatDateAsLocale(expiring.primeiraExpiracao)}</span>. Use antes que expirem.
							</p>
						</div>
					) : saldo <= 0 ? (
						<p className="px-1 text-sm leading-snug text-muted-foreground">Seu saldo começa a crescer na próxima compra: é só se identificar no caixa.</p>
					) : null}

					{canStartTransaction ? (
						<Button
							asChild
							size="lg"
							className="h-14 w-full rounded-2xl text-base font-bold bg-brand text-brand-foreground hover:bg-brand hover:opacity-90"
						>
							<Link href={`/point-of-interaction/${org.id}/new-transaction?clientId=${client.id}`}>
								Pontuar ou resgatar
								<ArrowRight className="size-5" aria-hidden="true" />
							</Link>
						</Button>
					) : null}

					<ClubLinkAccess orgId={org.id} clientId={client.id} mode={mode} initialCode={clubLinkCode} />
				</div>

				{/* Coluna do extrato: o que dá para trocar e o que aconteceu */}
				<div className="flex min-w-0 flex-col gap-4">
					{rewards.length > 0 ? (
						<section aria-labelledby="club-rewards-title" className="rounded-2xl border border-border bg-card p-5">
							<div className="flex items-center gap-2">
								<Gift className="size-5 text-brand" aria-hidden="true" />
								<h2 id="club-rewards-title" className="text-lg font-extrabold tracking-tight text-foreground">
									Recompensas
								</h2>
							</div>

							{rewardProgress.proxima ? (
								<div className="mt-4 flex flex-col gap-2">
									<p className="text-sm text-foreground">
										Faltam <span className="font-bold">{formatCashbackValue(rewardProgress.proxima.faltam, terminology)}</span> para{" "}
										<span className="font-bold">{rewardProgress.proxima.recompensa.titulo}</span>
									</p>
									<div
										className="h-2.5 w-full overflow-hidden rounded-full bg-muted"
										role="progressbar"
										aria-valuemin={0}
										aria-valuemax={100}
										aria-valuenow={Math.round(rewardProgress.proxima.progresso * 100)}
										aria-label={`Progresso até ${rewardProgress.proxima.recompensa.titulo}`}
									>
										<div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(4, rewardProgress.proxima.progresso * 100)}%` }} />
									</div>
								</div>
							) : (
								<p className="mt-3 text-sm text-foreground">Seu saldo já dá para qualquer recompensa do catálogo.</p>
							)}

							<ul className="mt-4 flex flex-col divide-y divide-border text-numeric">
								{rewards.map((reward) => {
									const isAvailable = reward.valor <= saldo;
									return (
										<li key={reward.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
											<div className="relative size-12 shrink-0 overflow-hidden rounded-xl bg-muted">
												{reward.imagemCapaUrl ? (
													<Image src={reward.imagemCapaUrl} alt="" fill sizes="48px" className="object-cover" />
												) : (
													<span className="flex size-full items-center justify-center text-muted-foreground">
														<Gift className="size-5" aria-hidden="true" />
													</span>
												)}
											</div>
											<div className="min-w-0 flex-1">
												<p className="truncate text-sm font-bold text-foreground">{reward.titulo}</p>
												<p className="text-sm text-muted-foreground">{formatCashbackValue(reward.valor, terminology)}</p>
											</div>
											{isAvailable ? (
												<span className="shrink-0 rounded-full bg-success-surface px-2.5 py-1 text-xs font-bold text-success-surface-foreground">Disponível</span>
											) : (
												<span className="shrink-0 text-xs font-medium text-muted-foreground">
													Faltam {formatCashbackValue(reward.valor - saldo, terminology)}
												</span>
											)}
										</li>
									);
								})}
							</ul>
						</section>
					) : null}

					<section aria-labelledby="club-history-title" className="rounded-2xl border border-border bg-card p-5">
						<div className="flex items-center gap-2">
							<History className="size-5 text-muted-foreground" aria-hidden="true" />
							<h2 id="club-history-title" className="text-lg font-extrabold tracking-tight text-foreground">
								Histórico
							</h2>
						</div>

						{transactions.length === 0 ? (
							<p className="mt-4 text-sm text-muted-foreground">Nenhuma movimentação ainda. Suas compras identificadas e seus resgates aparecem aqui.</p>
						) : (
							<ul className="mt-4 flex flex-col divide-y divide-border text-numeric">
								{transactions.map((transaction) => {
									const isCredit = transaction.tipo === "ACÚMULO";
									const value = Math.abs(transaction.valor);
									const expiresAt = transaction.expiracaoData ? new Date(transaction.expiracaoData) : null;
									const showExpiration = isCredit && expiresAt && transaction.valorRestante > 0 && expiresAt > new Date();
									return (
										<li key={transaction.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
											<div className="min-w-0">
												<p className="text-sm font-bold text-foreground">{TRANSACTION_LABELS[transaction.tipo]}</p>
												<p className="text-xs text-muted-foreground">
													{formatDateAsLocale(transaction.dataInsercao)}
													{showExpiration ? ` · vence em ${formatDateAsLocale(expiresAt)}` : ""}
												</p>
											</div>
											<p className={cn("shrink-0 text-base font-extrabold", isCredit ? "text-success-strong dark:text-success" : "text-foreground")}>
												{isCredit ? "+" : "−"} {formatCashbackValue(value, terminology)}
											</p>
										</li>
									);
								})}
							</ul>
						)}
					</section>
				</div>
			</div>
		</div>
	);
}
