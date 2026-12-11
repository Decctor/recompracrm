"use client";

import type { TInventoryPermissions } from "@/lib/permissions/inventory";
import DateIntervalInput from "@/components/Inputs/DateIntervalInput";
import ErrorComponent from "@/components/Layouts/ErrorComponent";
import StatUnitCard from "@/components/Stats/StatUnitCard";
import GeneralPaginationComponent from "@/components/Utils/Pagination";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { HelpGuideLink } from "@/components/HelpGuides/HelpGuideLink";
import { HelpGuidesMenu } from "@/components/HelpGuides/HelpGuidesMenu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorMessage } from "@/lib/errors";
import { appRoutes } from "@/lib/navigation/routes";
import { formatDecimalPlaces } from "@/lib/formatting";
import { useProductStockTransactionsQuery } from "@/lib/queries/product-stock-transactions";
import { toMonthPeriodUrlPatch } from "@/lib/period-url-state";
import { stockMovementsParsers, toStockMovementsInput, type TStockMovementsUrlState } from "@/lib/stock/listings-url-state";
import { useQueryStates } from "nuqs";
import { useMemo } from "react";
import { InteractiveFilter, type InteractiveFilterOption } from "@/components/ui/interactive-filter";
import { formatInteractiveOptionSummary } from "@/components/ui/interactive-filter-formatting";
import { STOCK_MOVEMENT_NATURES, STOCK_MOVEMENT_NATURES_BY_DIRECTION } from "@/lib/stock/movement-natures";
import type { TGetProductStockTransactionsOutputDefault } from "@/app/api/products/stock-transactions/route";
import type { TStockMovementNatureEnum, TStockMovementOriginEnum, TStockMovementTypeEnum } from "@/schemas/enums";
import dayjs from "dayjs";
import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, Boxes, Layers, ListChecks, Package, PackageSearch, Scale, Tag } from "lucide-react";
import Link from "next/link";
import { NewStockMovementMenu } from "./_components/NewStockMovementMenu";
import StockTransactionRow from "./_components/StockTransactionRow";
import { NATURE_ICONS } from "./_module/builder/components/movement-ui";

const MOVEMENT_TYPE_FILTERS: { label: string; types: TStockMovementTypeEnum[] }[] = [
	{ label: "TODAS", types: [] },
	{ label: "ENTRADAS", types: ["ENTRADA_AQUISICAO", "ENTRADA_DEVOLUCAO", "ENTRADA_PRODUCAO"] },
	{ label: "SAÍDAS", types: ["SAIDA", "SAIDA_PRODUCAO"] },
	{ label: "AJUSTES", types: ["AJUSTE"] },
	{ label: "DESCARTES", types: ["DESCARTE"] },
];

const MOVEMENT_ORIGIN_FILTERS: { label: string; origin: TStockMovementOriginEnum | null }[] = [
	{ label: "TODAS AS ORIGENS", origin: null },
	{ label: "AUTOMÁTICAS", origin: "SISTEMA" },
	{ label: "MANUAIS", origin: "MANUAL" },
];

const NATURE_OPTIONS: InteractiveFilterOption<TStockMovementNatureEnum>[] = [
	...STOCK_MOVEMENT_NATURES_BY_DIRECTION.ENTRADA,
	...STOCK_MOVEMENT_NATURES_BY_DIRECTION.SAIDA,
].map((natureza) => {
	const Icon = NATURE_ICONS[natureza];
	return { id: natureza, value: natureza, label: STOCK_MOVEMENT_NATURES[natureza].label, startContent: <Icon className="h-4 w-4" /> };
});

type TStockTransaction = TGetProductStockTransactionsOutputDefault["transactions"][number];

/** Junta as linhas vizinhas de um mesmo lançamento (`grupoId`): a página vem na ordem do lançamento. */
function groupAdjacentTransactions(transactions: TStockTransaction[]) {
	const groups: { key: string; grupoId: string | null; rows: TStockTransaction[] }[] = [];
	for (const transaction of transactions) {
		const last = groups.at(-1);
		if (transaction.grupoId && last?.grupoId === transaction.grupoId) last.rows.push(transaction);
		else groups.push({ key: transaction.id, grupoId: transaction.grupoId, rows: [transaction] });
	}
	return groups;
}

function isMovementFilterActive(active: TStockMovementTypeEnum[], filter: TStockMovementTypeEnum[]) {
	return JSON.stringify([...active].sort()) === JSON.stringify([...filter].sort());
}

export default function StockTransactionsPage({ permissions }: { permissions: TInventoryPermissions }) {
	// Filtros na URL (`lib/stock/listings-url-state.ts`): o recorte vai num link e sobrevive ao recarregar.
	const [urlState, setUrlState] = useQueryStates(stockMovementsParsers, { history: "replace" });
	// Muda na virada do dia: sem período na URL, o mês corrente acompanha uma tela que ficou aberta.
	const dayKey = dayjs().format("YYYY-MM-DD");
	const filters = useMemo(() => toStockMovementsInput(urlState, dayKey), [urlState, dayKey]);
	const updateFilters = (next: Partial<TStockMovementsUrlState>) => void setUrlState(next);
	const { data, isLoading, isError, isSuccess, error } = useProductStockTransactionsQuery({ params: filters });

	const transactions = data?.transactions ?? [];
	const hasFilters = !!filters.search || filters.types.length > 0 || filters.natures.length > 0 || !!filters.origin;
	const resumo = data?.resumo;
	const transactionsMatched = data?.transactionsMatched ?? 0;
	const totalPages = data?.totalPages ?? 0;
	const saldoLiquido = (resumo?.totalEntradas ?? 0) - (resumo?.totalSaidas ?? 0);

	return (
		<div className="flex w-full flex-col gap-4">
			{/* Resumo do período — entradas, saídas e balanço da movimentação filtrada */}
			<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
				<StatUnitCard
					title="Entradas"
					subtitle="Unidades que entraram no período"
					icon={<ArrowUpRight className="h-4 w-4 min-h-4 min-w-4" />}
					current={{ value: resumo?.totalEntradas ?? 0, format: (n) => `${formatDecimalPlaces(n)} un` }}
				/>
				<StatUnitCard
					title="Saídas"
					subtitle="Unidades que saíram no período"
					icon={<ArrowDownRight className="h-4 w-4 min-h-4 min-w-4" />}
					current={{ value: resumo?.totalSaidas ?? 0, format: (n) => `${formatDecimalPlaces(n)} un` }}
				/>
				<StatUnitCard
					title="Saldo líquido"
					subtitle="Entradas menos saídas"
					icon={<Scale className="h-4 w-4 min-h-4 min-w-4" />}
					current={{ value: saldoLiquido, format: (n) => `${n > 0 ? "+" : ""}${formatDecimalPlaces(n)} un` }}
				/>
				<StatUnitCard
					title="Movimentações"
					subtitle="Registros no período"
					icon={<ListChecks className="h-4 w-4 min-h-4 min-w-4" />}
					current={{ value: resumo?.totalMovimentacoes ?? 0, format: (n) => formatDecimalPlaces(n) }}
				/>
			</div>

			{/* Toolbar — busca, tipo de movimento, período e volta ao estoque */}
			<div className="flex w-full flex-col gap-2">
				<div className="flex w-full flex-col-reverse items-stretch gap-2 lg:flex-row lg:items-center">
					<Input
						value={filters.search ?? ""}
						placeholder="Pesquisar por produto, código ou motivo..."
						onChange={(e) => updateFilters({ search: e.target.value, page: 1 })}
						className="grow rounded-xl"
					/>
					<DateIntervalInput
						label="Período"
						labelClassName="hidden"
						className="hover:bg-accent hover:text-accent-foreground border-none shadow-none"
						value={{
							after: filters.periodAfter ? new Date(filters.periodAfter) : undefined,
							before: filters.periodBefore ? new Date(filters.periodBefore) : undefined,
						}}
						handleChange={(value) => updateFilters({ ...toMonthPeriodUrlPatch(value), page: 1 })}
					/>
					{permissions.movimentar ? <NewStockMovementMenu className="shrink-0" /> : null}
					<Button variant="outline" size="sm" className="shrink-0" asChild>
						<Link href={appRoutes.inventory.root()}>
							<Boxes className="h-4 w-4 min-h-4 min-w-4" />
							ESTOQUE
						</Link>
					</Button>
					<HelpGuidesMenu guides={["estoque-movimentacao-manual", "estoque-acompanhar"]} title="Guias das movimentações" location="inventory_movements" />
				</div>
				<div className="flex w-full flex-wrap items-center gap-1.5">
					{MOVEMENT_TYPE_FILTERS.map((filter) => (
						<Button
							key={filter.label}
							variant={isMovementFilterActive(filters.types, filter.types) ? "default" : "ghost"}
							size="fit"
							className="rounded-lg px-2 py-1 text-xs"
							onClick={() => updateFilters({ types: filter.types, page: 1 })}
						>
							{filter.label}
						</Button>
					))}
					<span className="bg-border mx-1 h-4 w-px" aria-hidden />
					{MOVEMENT_ORIGIN_FILTERS.map((filter) => (
						<Button
							key={filter.label}
							variant={filters.origin === filter.origin ? "default" : "ghost"}
							size="fit"
							className="rounded-lg px-2 py-1 text-xs"
							onClick={() => updateFilters({ origin: filter.origin, page: 1 })}
						>
							{filter.label}
						</Button>
					))}
					<span className="bg-border mx-1 h-4 w-px" aria-hidden />
					<InteractiveFilter.Root>
						<InteractiveFilter.Trigger>
							<InteractiveFilter.Icon>
								<Tag className="h-4 w-4" />
								<InteractiveFilter.Label>MOTIVO</InteractiveFilter.Label>
							</InteractiveFilter.Icon>
							<InteractiveFilter.Value>{formatInteractiveOptionSummary(NATURE_OPTIONS, filters.natures)}</InteractiveFilter.Value>
							{filters.natures.length > 0 ? <InteractiveFilter.Clear onClear={() => updateFilters({ natures: [], page: 1 })} /> : null}
						</InteractiveFilter.Trigger>
						<InteractiveFilter.Content>
							<InteractiveFilter.MultiContent
								options={NATURE_OPTIONS}
								value={filters.natures}
								onChange={(natures) => updateFilters({ natures, page: 1 })}
								onClear={() => updateFilters({ natures: [], page: 1 })}
								isCleared={filters.natures.length === 0}
								clearLabel="TODOS"
								searchPlaceholder="Buscar motivo..."
							/>
						</InteractiveFilter.Content>
					</InteractiveFilter.Root>
				</div>
			</div>

			<GeneralPaginationComponent
				activePage={filters.page}
				queryLoading={isLoading}
				selectPage={(page) => updateFilters({ page })}
				totalPages={totalPages || 0}
				pageSize={filters.pageSize}
				onPageSizeChange={(pageSize) => updateFilters({ pageSize, page: 1 })}
				itemsMatchedText={transactionsMatched === 1 ? "1 movimentação encontrada" : `${transactionsMatched} movimentações encontradas`}
				itemsShowingText={`mostrando ${transactions.length}`}
			/>
			{isLoading ? (
				<div className="flex flex-col gap-2">
					{Array.from({ length: 8 }).map((_, index) => (
						<TransactionRowSkeleton key={index} />
					))}
				</div>
			) : null}
			{isError ? <ErrorComponent msg={getErrorMessage(error)} /> : null}

			{isSuccess && transactions.length > 0
				? groupAdjacentTransactions(transactions).map((group) =>
						group.rows.length > 1 ? (
							<section key={group.key} className="flex flex-col gap-1.5 rounded-2xl bg-muted/40 p-1.5">
								<span className="flex items-center gap-1.5 px-2 pt-1 text-[0.65rem] font-semibold uppercase tracking-wide text-muted-foreground">
									<Layers className="h-3 w-3 min-h-3 min-w-3" />
									Mesmo lançamento · {group.rows.length} itens
								</span>
								{group.rows.map((transaction) => (
									<StockTransactionRow key={transaction.id} transaction={transaction} />
								))}
							</section>
						) : (
							<StockTransactionRow key={group.key} transaction={group.rows[0]} />
						),
					)
				: null}

			{isSuccess && transactions.length === 0 ? (
				<Empty>
					<EmptyHeader>
						<EmptyMedia variant="icon">{hasFilters ? <PackageSearch /> : <ArrowLeftRight />}</EmptyMedia>
						<EmptyTitle>{hasFilters ? "Nenhuma movimentação corresponde aos filtros" : "Nenhuma movimentação no período"}</EmptyTitle>
						<EmptyDescription>
							{hasFilters
								? "Ajuste os filtros de tipo, período ou o termo pesquisado para ampliar a auditoria."
								: "Compras, vendas, produções e ajustes de produtos com rastreamento de estoque aparecem aqui, com o saldo antes e depois de cada movimento."}
						</EmptyDescription>
					</EmptyHeader>
					{hasFilters ? null : (
						<EmptyContent>
							<HelpGuideLink guide="estoque-acompanhar" location="inventory_movements_empty" />
						</EmptyContent>
					)}
				</Empty>
			) : null}
		</div>
	);
}

function TransactionRowSkeleton() {
	return (
		<div className="bg-card border-border flex w-full items-center gap-3 rounded-xl border px-3 py-3 shadow-2xs">
			<Skeleton className="h-11 w-11 min-h-11 min-w-11 rounded-lg" />
			<div className="flex grow flex-col gap-2">
				<Skeleton className="h-4 w-40" />
				<Skeleton className="h-3 w-56" />
			</div>
			<div className="flex items-center gap-6">
				<Skeleton className="h-8 w-24" />
				<Skeleton className="h-8 w-16" />
			</div>
			<Package className="text-muted-foreground/20 h-5 w-5" />
		</div>
	);
}
