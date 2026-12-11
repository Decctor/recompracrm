"use client";

import { toFullDayRange } from "@/lib/period-presets";
import { InteractiveFilter, type InteractiveFilterOption, type InteractiveFilterSortValue } from "@/components/ui/interactive-filter";
import {
	formatInteractiveDateRangeSummary,
	formatInteractiveNumberRangeSummary,
	formatInteractiveOptionSummary,
	formatInteractiveSortFieldSummary,
	isInteractiveSortActive,
} from "@/components/ui/interactive-filter-formatting";
import { Button } from "@/components/ui/button";
import { formatDecimalPlaces } from "@/lib/formatting";
import { useProductGroups } from "@/lib/queries/products";
import type { TProductsStockFilters } from "@/lib/queries/products";
import { useSupplierOptions } from "@/lib/queries/suppliers";
import type { TStockLotFilter, TStockMovementFilter, TStockTrackingFilter } from "@/lib/stock/stock-list-filters";
import {
	ArrowDownUp,
	ArrowLeftRight,
	BadgeDollarSign,
	Calendar,
	Diamond,
	Layers,
	ListFilter,
	Package,
	Radar,
	RotateCcw,
	ShoppingBag,
	Tag,
	Truck,
} from "lucide-react";
import type { ReactNode } from "react";

type TOrderByField = NonNullable<TProductsStockFilters["orderByField"]>;

type StockInlineFiltersProps = {
	filters: TProductsStockFilters;
	updateFilters: (filters: Partial<TProductsStockFilters>) => void;
	// `dadosSensiveis.visualizarCustos`: sem ela, filtro e ordenação por custo não aparecem (e o servidor os ignora).
	canViewCosts: boolean;
	// Fornecedores ficam atrás da permissão de visualizar compras.
	showMainSupplierFilter: boolean;
	// Presente só quando há algo fora do padrão para desfazer.
	onReset?: () => void;
};

// Opção sintética do filtro de fornecedor principal: vira `withoutMainSupplier` na consulta.
const WITHOUT_MAIN_SUPPLIER_OPTION = "__sem_fornecedor_principal__";

const TRACKING_OPTIONS = [
	{ id: "tracked", label: "RASTREADOS", value: "tracked" },
	{ id: "untracked", label: "NÃO RASTREADOS", value: "untracked" },
] satisfies InteractiveFilterOption<TStockTrackingFilter>[];

const STOCK_STATUS_OPTIONS = [
	{ id: "out", label: "SEM ESTOQUE", value: "out" },
	{ id: "low", label: "ESTOQUE BAIXO", value: "low" },
	{ id: "healthy", label: "ESTOQUE SAUDÁVEL", value: "healthy" },
	{ id: "overstocked", label: "EXCESSO DE ESTOQUE", value: "overstocked" },
] satisfies InteractiveFilterOption<string>[];

const LOT_OPTIONS = [
	{ id: "expired", label: "COM LOTE VENCIDO", value: "expired" },
	{ id: "expiring7", label: "VENCENDO EM 7 DIAS", value: "expiring7" },
	{ id: "expiring30", label: "VENCENDO EM 30 DIAS", value: "expiring30" },
	{ id: "noActiveLot", label: "SEM LOTE ATIVO", value: "noActiveLot" },
] satisfies InteractiveFilterOption<TStockLotFilter>[];

const MOVEMENT_OPTIONS = [
	{ id: "moved", label: "COM MOVIMENTO NO PERÍODO", value: "moved" },
	{ id: "idle", label: "PARADOS NO PERÍODO", value: "idle" },
] satisfies InteractiveFilterOption<TStockMovementFilter>[];

const SELLABILITY_OPTIONS = [
	{ id: "sellable", label: "VENDÁVEIS", value: "sellable" },
	{ id: "internal", label: "USO INTERNO", value: "internal" },
] satisfies InteractiveFilterOption<"sellable" | "internal">[];

const DEFAULT_SORT = { field: "nome", direction: "asc" } satisfies InteractiveFilterSortValue<TOrderByField>;

function formatQuantityRangeSummary(min: number | null, max: number | null) {
	if (min == null && max == null) return "TODOS";
	if (min != null && max != null) return `${formatDecimalPlaces(min)} a ${formatDecimalPlaces(max)}`;
	if (min != null) return `A partir de ${formatDecimalPlaces(min)}`;
	return `Até ${formatDecimalPlaces(max ?? 0)}`;
}

type FilterDescriptor = {
	id: string;
	label: string;
	icon: ReactNode;
	active: boolean;
	summary: string;
	// Largura do popover do chip ativo; o conteúdo é o mesmo do "ADICIONAR FILTRO".
	contentClassName: string;
	content: ReactNode;
	onClear: () => void;
};

export default function StockInlineFilters({ filters, updateFilters, canViewCosts, showMainSupplierFilter, onReset }: StockInlineFiltersProps) {
	const { data: groups } = useProductGroups();
	const { data: supplierOptionsResult } = useSupplierOptions({ enabled: showMainSupplierFilter });

	const groupOptions: InteractiveFilterOption<string>[] = (groups ?? [])
		.filter((group): group is string => !!group)
		.map((group) => ({ id: group, label: group, value: group }));
	const mainSupplierOptions: InteractiveFilterOption<string>[] = [
		{ id: WITHOUT_MAIN_SUPPLIER_OPTION, label: "SEM FORNECEDOR PRINCIPAL", value: WITHOUT_MAIN_SUPPLIER_OPTION },
		...(supplierOptionsResult ?? []).map((supplier) => ({ id: supplier.id, label: supplier.nome, value: supplier.id })),
	];
	const mainSupplierValue = [...filters.mainSupplierIds, ...(filters.withoutMainSupplier ? [WITHOUT_MAIN_SUPPLIER_OPTION] : [])];

	const orderFieldOptions: InteractiveFilterOption<TOrderByField>[] = [
		{ id: "nome", label: "DESCRIÇÃO", value: "nome" },
		{ id: "codigo", label: "CÓDIGO", value: "codigo" },
		{ id: "grupo", label: "GRUPO", value: "grupo" },
		{ id: "quantidade", label: "SALDO", value: "quantidade" },
		...(canViewCosts
			? ([
					{ id: "precoCusto", label: "CUSTO UNITÁRIO", value: "precoCusto" },
					{ id: "valorEstoque", label: "VALOR EM ESTOQUE", value: "valorEstoque" },
				] satisfies InteractiveFilterOption<TOrderByField>[])
			: []),
		{ id: "dataInsercao", label: "DATA DE CRIAÇÃO", value: "dataInsercao" },
		{ id: "dataAtualizacao", label: "DATA DE ATUALIZAÇÃO", value: "dataAtualizacao" },
	];
	const sortValue: InteractiveFilterSortValue<TOrderByField> = {
		field: filters.orderByField ?? DEFAULT_SORT.field,
		direction: filters.orderByDirection ?? DEFAULT_SORT.direction,
	};
	const updateSort = ({ field, direction }: InteractiveFilterSortValue<TOrderByField>) =>
		updateFilters({ orderByField: field, orderByDirection: direction, page: 1 });

	const multi = <T extends string>({
		options,
		value,
		onChange,
		onClear,
		searchPlaceholder,
	}: {
		options: InteractiveFilterOption<T>[];
		value: T[];
		onChange: (value: T[]) => void;
		onClear: () => void;
		searchPlaceholder?: string;
	}) => (
		<InteractiveFilter.MultiContent
			options={options}
			value={value}
			onChange={onChange}
			onClear={onClear}
			clearLabel="TODOS"
			searchPlaceholder={searchPlaceholder}
		/>
	);
	const range = ({
		min,
		max,
		onChange,
		onClear,
	}: {
		min: number | null;
		max: number | null;
		onChange: (value: { min: number | null; max: number | null }) => void;
		onClear: () => void;
	}) => (
		<InteractiveFilter.NumberRangeContent
			value={{ greaterThan: min, lessThan: max }}
			minPlaceholder="Acima de"
			maxPlaceholder="Abaixo de"
			onChange={({ greaterThan, lessThan }) => onChange({ min: greaterThan ?? null, max: lessThan ?? null })}
			onClear={onClear}
		/>
	);

	const clearTracking = () => updateFilters({ tracking: [], page: 1 });
	const clearGroups = () => updateFilters({ groups: [], page: 1 });
	const clearStockStatus = () => updateFilters({ stockStatus: [], page: 1 });
	const clearQuantity = () => updateFilters({ quantityMin: null, quantityMax: null, page: 1 });
	const clearPrice = () => updateFilters({ priceMin: null, priceMax: null, page: 1 });
	const clearCost = () => updateFilters({ costMin: null, costMax: null, page: 1 });
	const clearLots = () => updateFilters({ lotStatus: [], page: 1 });
	const clearMovement = () => updateFilters({ movementStatus: [], page: 1 });
	const clearMainSupplier = () => updateFilters({ mainSupplierIds: [], withoutMainSupplier: false, page: 1 });
	const clearSellability = () => updateFilters({ sellability: [], page: 1 });

	const descriptors: FilterDescriptor[] = [
		{
			id: "tracking",
			label: "RASTREAMENTO",
			icon: <Radar className="h-4 w-4" />,
			active: filters.tracking.length > 0,
			summary: formatInteractiveOptionSummary(TRACKING_OPTIONS, filters.tracking),
			contentClassName: "w-72 p-0",
			content: multi({
				options: TRACKING_OPTIONS,
				value: filters.tracking,
				onChange: (tracking) => updateFilters({ tracking, page: 1 }),
				onClear: clearTracking,
			}),
			onClear: clearTracking,
		},
		{
			id: "groups",
			label: "GRUPOS",
			icon: <Diamond className="h-4 w-4" />,
			active: filters.groups.length > 0,
			summary: formatInteractiveOptionSummary(groupOptions, filters.groups),
			contentClassName: "w-72 p-0",
			content: multi({
				options: groupOptions,
				value: filters.groups,
				onChange: (groups) => updateFilters({ groups, page: 1 }),
				onClear: clearGroups,
				searchPlaceholder: "Buscar grupo...",
			}),
			onClear: clearGroups,
		},
		{
			id: "stockStatus",
			label: "SITUAÇÃO",
			icon: <Package className="h-4 w-4" />,
			active: filters.stockStatus.length > 0,
			summary: formatInteractiveOptionSummary(STOCK_STATUS_OPTIONS, filters.stockStatus),
			contentClassName: "w-72 p-0",
			content: multi({
				options: STOCK_STATUS_OPTIONS,
				value: filters.stockStatus,
				onChange: (stockStatus) => updateFilters({ stockStatus, page: 1 }),
				onClear: clearStockStatus,
			}),
			onClear: clearStockStatus,
		},
		{
			id: "quantity",
			label: "SALDO",
			icon: <Package className="h-4 w-4" />,
			active: filters.quantityMin != null || filters.quantityMax != null,
			summary: formatQuantityRangeSummary(filters.quantityMin, filters.quantityMax),
			contentClassName: "w-80 p-0",
			content: range({
				min: filters.quantityMin,
				max: filters.quantityMax,
				onChange: ({ min, max }) => updateFilters({ quantityMin: min, quantityMax: max, page: 1 }),
				onClear: clearQuantity,
			}),
			onClear: clearQuantity,
		},
		{
			id: "price",
			label: "PREÇO DE VENDA",
			icon: <Tag className="h-4 w-4" />,
			active: filters.priceMin != null || filters.priceMax != null,
			summary: formatInteractiveNumberRangeSummary(filters.priceMin, filters.priceMax),
			contentClassName: "w-80 p-0",
			content: range({
				min: filters.priceMin,
				max: filters.priceMax,
				onChange: ({ min, max }) => updateFilters({ priceMin: min, priceMax: max, page: 1 }),
				onClear: clearPrice,
			}),
			onClear: clearPrice,
		},
		...(canViewCosts
			? [
					{
						id: "cost",
						label: "CUSTO UNITÁRIO",
						icon: <BadgeDollarSign className="h-4 w-4" />,
						active: filters.costMin != null || filters.costMax != null,
						summary: formatInteractiveNumberRangeSummary(filters.costMin, filters.costMax),
						contentClassName: "w-80 p-0",
						content: range({
							min: filters.costMin,
							max: filters.costMax,
							onChange: ({ min, max }) => updateFilters({ costMin: min, costMax: max, page: 1 }),
							onClear: clearCost,
						}),
						onClear: clearCost,
					},
				]
			: []),
		{
			id: "lots",
			label: "LOTES",
			icon: <Layers className="h-4 w-4" />,
			active: filters.lotStatus.length > 0,
			summary: formatInteractiveOptionSummary(LOT_OPTIONS, filters.lotStatus),
			contentClassName: "w-72 p-0",
			content: multi({
				options: LOT_OPTIONS,
				value: filters.lotStatus,
				onChange: (lotStatus) => updateFilters({ lotStatus, page: 1 }),
				onClear: clearLots,
			}),
			onClear: clearLots,
		},
		{
			id: "movement",
			label: "MOVIMENTO",
			icon: <ArrowLeftRight className="h-4 w-4" />,
			active: filters.movementStatus.length > 0,
			summary: formatInteractiveOptionSummary(MOVEMENT_OPTIONS, filters.movementStatus),
			contentClassName: "w-72 p-0",
			content: multi({
				options: MOVEMENT_OPTIONS,
				value: filters.movementStatus,
				onChange: (movementStatus) => updateFilters({ movementStatus, page: 1 }),
				onClear: clearMovement,
			}),
			onClear: clearMovement,
		},
		...(showMainSupplierFilter
			? [
					{
						id: "mainSupplier",
						label: "FORNECEDOR PRINCIPAL",
						icon: <Truck className="h-4 w-4" />,
						active: mainSupplierValue.length > 0,
						summary: formatInteractiveOptionSummary(mainSupplierOptions, mainSupplierValue),
						contentClassName: "w-72 p-0",
						content: multi({
							options: mainSupplierOptions,
							value: mainSupplierValue,
							onChange: (value) =>
								updateFilters({
									mainSupplierIds: value.filter((id) => id !== WITHOUT_MAIN_SUPPLIER_OPTION),
									withoutMainSupplier: value.includes(WITHOUT_MAIN_SUPPLIER_OPTION),
									page: 1,
								}),
							onClear: clearMainSupplier,
							searchPlaceholder: "Buscar fornecedor...",
						}),
						onClear: clearMainSupplier,
					},
				]
			: []),
		{
			id: "sellability",
			label: "VENDA",
			icon: <ShoppingBag className="h-4 w-4" />,
			active: filters.sellability.length > 0,
			summary: formatInteractiveOptionSummary(SELLABILITY_OPTIONS, filters.sellability),
			contentClassName: "w-72 p-0",
			content: multi({
				options: SELLABILITY_OPTIONS,
				value: filters.sellability,
				onChange: (sellability) => updateFilters({ sellability, page: 1 }),
				onClear: clearSellability,
			}),
			onClear: clearSellability,
		},
	];

	const hasActiveSort = isInteractiveSortActive(sortValue, DEFAULT_SORT);
	const inactiveDescriptors = descriptors.filter((descriptor) => !descriptor.active);

	return (
		<div className="flex w-full flex-wrap items-center gap-2">
			<InteractiveFilter.Root className="w-fit">
				<InteractiveFilter.Trigger>
					<InteractiveFilter.Icon>
						<Calendar className="h-4 w-4" />
						<InteractiveFilter.Label>MOVIMENTAÇÃO NO PERÍODO</InteractiveFilter.Label>
					</InteractiveFilter.Icon>
					<InteractiveFilter.Value>{formatInteractiveDateRangeSummary(filters.statsPeriodAfter, filters.statsPeriodBefore)}</InteractiveFilter.Value>
					<InteractiveFilter.Clear onClear={() => updateFilters({ statsPeriodAfter: null, statsPeriodBefore: null, page: 1 })} />
				</InteractiveFilter.Trigger>
				<InteractiveFilter.Content className="w-auto p-0">
					<InteractiveFilter.DateRangeContent
						value={{
							from: filters.statsPeriodAfter ? new Date(filters.statsPeriodAfter) : undefined,
							to: filters.statsPeriodBefore ? new Date(filters.statsPeriodBefore) : undefined,
						}}
						onChange={(period) =>
							updateFilters({ statsPeriodAfter: toFullDayRange(period).from ?? null, statsPeriodBefore: toFullDayRange(period).to ?? null, page: 1 })
						}
					/>
				</InteractiveFilter.Content>
			</InteractiveFilter.Root>

			{descriptors
				.filter((descriptor) => descriptor.active)
				.map((descriptor) => (
					<InteractiveFilter.Root key={descriptor.id} className="w-fit">
						<InteractiveFilter.Trigger>
							<InteractiveFilter.Icon>
								{descriptor.icon}
								<InteractiveFilter.Label>{descriptor.label}</InteractiveFilter.Label>
							</InteractiveFilter.Icon>
							<InteractiveFilter.Value>{descriptor.summary}</InteractiveFilter.Value>
							<InteractiveFilter.Clear onClear={descriptor.onClear} />
						</InteractiveFilter.Trigger>
						<InteractiveFilter.Content className={descriptor.contentClassName}>{descriptor.content}</InteractiveFilter.Content>
					</InteractiveFilter.Root>
				))}

			{hasActiveSort ? (
				<InteractiveFilter.Root className="w-fit">
					<InteractiveFilter.Trigger>
						<InteractiveFilter.Icon>
							<ArrowDownUp className="h-4 w-4" />
							<InteractiveFilter.Label>ORDENAR POR</InteractiveFilter.Label>
						</InteractiveFilter.Icon>
						<InteractiveFilter.Value>{formatInteractiveSortFieldSummary(orderFieldOptions, sortValue.field)}</InteractiveFilter.Value>
						<InteractiveFilter.SortDirectionToggle
							direction={sortValue.direction}
							onDirectionChange={(direction) => updateSort({ ...sortValue, direction })}
						/>
						<InteractiveFilter.Clear onClear={() => updateSort(DEFAULT_SORT)} label="Limpar ordenação" />
					</InteractiveFilter.Trigger>
					<InteractiveFilter.Content className="w-72 p-0">
						<InteractiveFilter.SortContent fieldOptions={orderFieldOptions} value={sortValue} onChange={updateSort} />
					</InteractiveFilter.Content>
				</InteractiveFilter.Root>
			) : null}

			<InteractiveFilter.AddFilterRoot className="w-fit">
				<InteractiveFilter.AddFilterTrigger>
					<ListFilter className="h-4 w-4" />
					<InteractiveFilter.Label>ADICIONAR FILTRO</InteractiveFilter.Label>
				</InteractiveFilter.AddFilterTrigger>
				<InteractiveFilter.AddFilterContent>
					<InteractiveFilter.AddFilterSection heading="Filtros">
						{inactiveDescriptors.map((descriptor) => (
							<InteractiveFilter.AddFilterItem key={descriptor.id} id={descriptor.id} label={descriptor.label} icon={descriptor.icon}>
								{descriptor.content}
							</InteractiveFilter.AddFilterItem>
						))}
						{!hasActiveSort ? (
							<InteractiveFilter.AddFilterItem id="sort" label="ORDENAR POR" icon={<ArrowDownUp className="h-4 w-4" />}>
								<InteractiveFilter.SortContent fieldOptions={orderFieldOptions} value={sortValue} onChange={updateSort} />
							</InteractiveFilter.AddFilterItem>
						) : null}
					</InteractiveFilter.AddFilterSection>
				</InteractiveFilter.AddFilterContent>
			</InteractiveFilter.AddFilterRoot>
			{onReset ? (
				<Button variant="ghost" size="sm" className="flex items-center gap-1.5" onClick={onReset}>
					<RotateCcw className="h-3 min-h-3 w-3 min-w-3" />
					REDEFINIR FILTROS
				</Button>
			) : null}
		</div>
	);
}
