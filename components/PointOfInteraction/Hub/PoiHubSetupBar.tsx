"use client";

import type { TGetPoiHubSummaryOutput } from "@/app/api/point-of-interaction/hub/summary/route";
import { formatCashbackValue } from "@/lib/formatting";
import { appRoutes } from "@/lib/navigation/routes";
import type { TPoiHubAccess } from "@/lib/point-of-interaction/hub-access";
import { cn } from "@/lib/utils";
import { ChevronRight, Gift, type LucideIcon, Settings2, Ticket, Users, Wallet } from "lucide-react";
import Link from "next/link";

type TPoiHubSummary = TGetPoiHubSummaryOutput["data"];

type TSetupShortcut = {
	key: string;
	label: string;
	/** O estado atual, em uma linha. Nulo enquanto carrega ou quando a leitura falhou. */
	hint: string | null;
	icon: LucideIcon;
	tile: string;
} & ({ href: string; onSelect?: never } | { href?: never; onSelect: () => void });

function pluralize(count: number, singular: string, plural: string) {
	return `${count} ${count === 1 ? singular : plural}`;
}

function describeCashback(cashback: NonNullable<TPoiHubSummary["cashback"]>) {
	if (!cashback.ativo) return "Programa pausado";
	const accrual =
		cashback.acumuloTipo === "PERCENTUAL"
			? `${cashback.acumuloValor.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}% de volta`
			: `${formatCashbackValue(cashback.acumuloValor, cashback.terminologia)} por compra`;
	return cashback.resgateRegraValorMinimo > 0
		? `${accrual} · resgate a partir de ${formatCashbackValue(cashback.resgateRegraValorMinimo, cashback.terminologia)}`
		: accrual;
}

function describePrizes(cashback: NonNullable<TPoiHubSummary["cashback"]>) {
	if (!cashback.recompensasPermitidas) return "Troca por recompensas desativada";
	const catalog = `${cashback.recompensasAtivas} no catálogo`;
	return cashback.recompensaAvulsaPermitida ? `${catalog} · avulsa permitida` : catalog;
}

function describeCoupons(coupons: NonNullable<TPoiHubSummary["cupons"]>) {
	const active = pluralize(coupons.ativos, "ativo", "ativos");
	if (coupons.terminandoEmSeteDias === 0) return active;
	return `${active} · ${pluralize(coupons.terminandoEmSeteDias, "termina", "terminam")} em 7 dias`;
}

function describeSellers(sellers: NonNullable<TPoiHubSummary["vendedores"]>) {
	return sellers.inativos > 0
		? `${pluralize(sellers.ativos, "ativo", "ativos")} · ${pluralize(sellers.inativos, "inativo", "inativos")}`
		: pluralize(sellers.ativos, "ativo", "ativos");
}

/**
 * Atalhos para configurar o que o ponto de interação usa, cada um dizendo o estado atual. Um atalho
 * sem permissão não aparece (a mesma regra da sidebar); a barra some se nenhum couber.
 */
export function PoiHubSetupBar({
	access,
	summary,
	isLoading,
	poiRulesHint,
	onOpenPoiRules,
}: {
	access: TPoiHubAccess;
	summary: TPoiHubSummary | undefined;
	isLoading: boolean;
	poiRulesHint: string;
	/** As regras do ponto abrem num painel aqui mesmo, não em outra página. */
	onOpenPoiRules: () => void;
}) {
	const loadingHint = isLoading ? "Carregando..." : null;
	const shortcuts: TSetupShortcut[] = [];
	if (access.cashback) {
		shortcuts.push({
			key: "cashback",
			label: "Cashback",
			hint: summary?.cashback ? describeCashback(summary.cashback) : (loadingHint ?? "Programa não configurado"),
			icon: Wallet,
			tile: "bg-warning-surface text-warning-surface-foreground",
			href: `${appRoutes.growth.cashback()}?view=control-cashback-program`,
		});
		shortcuts.push({
			key: "prizes",
			label: "Recompensas",
			hint: summary?.cashback ? describePrizes(summary.cashback) : loadingHint,
			icon: Gift,
			tile: "bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300",
			href: `${appRoutes.growth.cashback()}?view=prizes`,
		});
	}
	if (access.cupons) {
		shortcuts.push({
			key: "coupons",
			label: "Cupons",
			hint: summary?.cupons ? describeCoupons(summary.cupons) : loadingHint,
			icon: Ticket,
			tile: "bg-brand/20 text-foreground",
			href: appRoutes.growth.coupons(),
		});
	}
	if (access.vendedores) {
		shortcuts.push({
			key: "sellers",
			label: "Vendedores",
			hint: summary?.vendedores ? describeSellers(summary.vendedores) : loadingHint,
			icon: Users,
			tile: "bg-info-surface text-info-surface-foreground",
			href: appRoutes.management.sellers(),
		});
	}
	if (access.regrasPonto) {
		shortcuts.push({
			key: "rules",
			label: "Regras do ponto",
			hint: poiRulesHint,
			icon: Settings2,
			tile: "border border-border bg-card text-foreground",
			onSelect: onOpenPoiRules,
		});
	}
	if (shortcuts.length === 0) return null;

	return (
		<nav
			aria-label="Configurações do ponto de interação"
			className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-card py-2 pr-2 pl-4 shadow-xs"
		>
			<span className="w-24 shrink-0 text-xs font-bold tracking-tight text-muted-foreground uppercase">Configurar</span>
			{shortcuts.map((shortcut) => {
				const Icon = shortcut.icon;
				const content = (
					<>
						<span className={cn("flex h-8 w-8 min-w-8 items-center justify-center rounded-[10px]", shortcut.tile)} aria-hidden="true">
							<Icon className="h-4 w-4" />
						</span>
						<span className="flex min-w-0 flex-col leading-tight">
							<span className="text-xs font-bold">{shortcut.label}</span>
							{shortcut.hint ? <span className="truncate text-[0.65rem] text-muted-foreground">{shortcut.hint}</span> : null}
						</span>
						<ChevronRight className="h-3.5 w-3.5 min-w-3.5 text-muted-foreground" aria-hidden="true" />
					</>
				);
				const className =
					"flex min-w-0 cursor-pointer items-center gap-2.5 rounded-xl bg-muted py-1 pr-2.5 pl-1 text-left transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";
				return shortcut.onSelect ? (
					<button key={shortcut.key} type="button" aria-haspopup="dialog" onClick={shortcut.onSelect} className={className}>
						{content}
					</button>
				) : (
					<Link key={shortcut.key} href={shortcut.href} className={className}>
						{content}
					</Link>
				);
			})}
		</nav>
	);
}
