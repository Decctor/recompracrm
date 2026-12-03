"use client";
import { canCreateProducts, canEditProducts } from "@/lib/permissions/products";
import { canViewCosts } from "@/lib/permissions/sensitive-data";
import { canAdjustInventory } from "@/lib/permissions/inventory";
import { resolveProductExportPermissions } from "@/lib/products/export-fields";
import dynamic from "next/dynamic";
import DateIntervalInput from "@/components/Inputs/DateIntervalInput";
import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import PlanRestrictionComponent from "@/components/Layouts/PlanRestrictionComponent";
import NewProduct from "@/components/Modals/Products/NewProduct";
import SuggestMainSuppliers from "@/components/Modals/Products/SuggestMainSuppliers";
import RecountProduct from "@/components/Modals/Internal/StockRecount/RecountProduct";
import ProductsAddOnsView from "@/app/dashboard/catalog/products/_components/ProductsAddOnsView";
import ProductsChannelsView from "@/app/dashboard/catalog/products/_components/channels/ProductsChannelsView";
import ProductsGraphs from "@/app/dashboard/catalog/products/_components/ProductsGraphs";
import ProductsInlineFilters from "@/app/dashboard/catalog/products/_components/ProductsInlineFilters";
import { ProductActiveSwitch } from "@/app/dashboard/catalog/products/_components/ProductActiveSwitch";
import ProductsRanking from "@/app/dashboard/catalog/products/_components/ProductsRanking";
import ProductAddOnsRanking from "@/app/dashboard/catalog/products/_components/ProductAddOnsRanking";
import ProductsPortfolioAnalysisSection from "@/app/dashboard/catalog/products/portfolio-analysis-section";
import StatUnitCard from "@/components/Stats/StatUnitCard";
import GeneralPaginationComponent from "@/components/Utils/Pagination";
import { Button } from "@/components/ui/button";
import { ActionToolbar } from "@/components/ui/action-toolbar";
import { Chip } from "@/components/ui/chip";
import ProductSearchInput from "@/components/Inputs/ProductSearchInput";
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { getErrorMessage } from "@/lib/errors";
import { formatDateAsLocale, formatDecimalPlaces, formatToMoney } from "@/lib/formatting";
import { appRoutes } from "@/lib/navigation/routes";
import {
	differsFromDefaultProductsFilters,
	getDefaultProductsFilters,
	getProductsFiltersStorageKey,
	readStoredProductsFilters,
	writeStoredProductsFilters,
} from "@/lib/products/products-filters-storage";
import {
	type TProductsDatabaseUrlChanges,
	type TProductsDatabaseUrlState,
	hasPersistedProductsFiltersInUrl,
	productsDatabaseParsers,
	productsStatsParsers,
	toProductsDatabaseInput,
} from "@/lib/products/products-url-state";
import { useProducts, useProductsOverallStats } from "@/lib/queries/products";
import { cn } from "@/lib/utils";
import type { TGetProductsDefaultInput, TGetProductsOutputDefault } from "@/app/api/products/route";
import type { TGetProductsOverallStatsInput, TGetProductsOverallStatsOutput } from "@/app/api/products/stats/overall/route";
import { type QueryKey, useQueryClient } from "@tanstack/react-query";
import dayjs from "dayjs";
import {
	Activity,
	AlertCircle,
	AlertTriangle,
	BadgeDollarSign,
	CheckCircle2,
	ChevronDown,
	ChevronUp,
	CircleOff,
	ClipboardList,
	Code,
	Coins,
	Diamond,
	DollarSign,
	FileSpreadsheet,
	Info,
	Layers,
	Package,
	PencilIcon,
	Plus,
	RefreshCw,
	ShoppingCart,
	Store,
	TrendingUp,
	Truck,
	Users,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { parseAsStringEnum, useQueryState, useQueryStates } from "nuqs";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

const ExportProducts = dynamic(() => import("@/components/Modals/Products/ExportProducts"));

type ProductsPageProps = {
	user: TAuthUserSession["user"];
	userOrg: NonNullable<TAuthUserSession["membership"]>["organizacao"];
	userMembership: NonNullable<TAuthUserSession["membership"]>;
};

export default function ProductsPage({ user, userOrg, userMembership }: ProductsPageProps) {
	const [viewMode, setViewMode] = useQueryState("view", parseAsStringEnum(["stats", "database", "add-ons", "channels"]));

	if (userOrg?.assinaturaPlano === "ESSENCIAL") {
		return (
			<PlanRestrictionComponent
				title="Recurso Exclusivo"
				message="Este recurso não está disponível no plano ESSENCIAL. Faça um upgrade para desbloquear todo o potencial."
			/>
		);
	}

	return (
		<div className="w-full h-full flex flex-col gap-3">
			<Tabs value={viewMode ?? "stats"} onValueChange={(v: string) => setViewMode(v as "stats" | "database" | "add-ons" | "channels")}>
				<TabsList variant="page">
					<TabsTrigger value="stats">
						<TrendingUp className="w-4 h-4 min-w-4 min-h-4" />
						Estatísticas
					</TabsTrigger>
					<TabsTrigger value="database">
						<Users className="w-4 h-4 min-w-4 min-h-4" />
						Banco de Dados
					</TabsTrigger>
					<TabsTrigger value="add-ons">
						<Layers className="w-4 h-4 min-w-4 min-h-4" />
						Adicionais
					</TabsTrigger>
					<TabsTrigger value="channels">
						<Store className="w-4 h-4 min-w-4 min-h-4" />
						Canais
					</TabsTrigger>
				</TabsList>
				<TabsContent value="stats">
					<ProductsStatsView canViewCosts={canViewCosts(userMembership.permissoes)} />
				</TabsContent>
				<TabsContent value="database">
					<ProductsDatabaseView user={user} userMembership={userMembership} organization={userOrg} />
				</TabsContent>
				<TabsContent value="add-ons">
					<ProductsAddOnsView orgHasERPAccess={userMembership.organizacao.configuracao.recursos.erp.acesso} />
				</TabsContent>
				<TabsContent value="channels">
					<ProductsChannelsView />
				</TabsContent>
			</Tabs>
		</div>
	);
}

type ProductsDatabaseViewProps = {
	user: TAuthUserSession["user"];
	userMembership: NonNullable<TAuthUserSession["membership"]>;
	organization: NonNullable<TAuthUserSession["membership"]>["organizacao"];
};
function ProductsDatabaseView({ user, userMembership, organization }: ProductsDatabaseViewProps) {
	const storageKey = getProductsFiltersStorageKey({ organizationId: organization.id, userId: user.id });
	// Filtros na URL (nuqs): compartilháveis e preservados no voltar do navegador. Ver
	// `lib/products/products-url-state.ts`.
	const [urlState, setUrlState] = useQueryStates(productsDatabaseParsers, { history: "replace" });
	const setUrlStateRef = useRef(setUrlState);
	setUrlStateRef.current = setUrlState;

	// As preferências gravadas no dispositivo só entram quando a URL não traz filtro nenhum (quem
	// chega pelo menu): um link com filtros vale como veio. localStorage não existe no servidor, então
	// a restauração acontece depois do mount, antes da primeira consulta, para não buscar com o
	// padrão e logo em seguida com o que o usuário deixou salvo.
	const [restoredKey, setRestoredKey] = useState<string | null>(null);
	useEffect(() => {
		if (!hasPersistedProductsFiltersInUrl(new URLSearchParams(window.location.search))) {
			const referenceDate = new Date();
			void setUrlStateRef.current({ ...getDefaultProductsFilters(referenceDate), ...readStoredProductsFilters(storageKey, referenceDate) });
		}
		setRestoredKey(storageKey);
	}, [storageKey]);

	if (restoredKey !== storageKey) return <LoadingComponent />;
	return (
		<ProductsDatabaseList
			key={storageKey}
			user={user}
			userMembership={userMembership}
			organization={organization}
			storageKey={storageKey}
			urlState={urlState}
			setUrlState={setUrlState}
		/>
	);
}

type ProductsDatabaseListProps = ProductsDatabaseViewProps & {
	storageKey: string;
	urlState: TProductsDatabaseUrlState;
	setUrlState: (changes: TProductsDatabaseUrlChanges) => unknown;
};
function ProductsDatabaseList({ user, userMembership, organization, storageKey, urlState, setUrlState }: ProductsDatabaseListProps) {
	const orgHasStockTracking = organization.configuracao.preferencias.rastreamentoEstoque;
	const userHasPurchasesViewPermission = userMembership.permissoes.compras.visualizar;
	const queryClient = useQueryClient();
	const [exportModalIsOpen, setExportModalIsOpen] = useState(false);
	const [newProductModalIsOpen, setNewProductModalIsOpen] = useState<boolean>(false);
	const [suggestMainSuppliersModalIsOpen, setSuggestMainSuppliersModalIsOpen] = useState<boolean>(false);
	const [recountingProductId, setRecountingProductId] = useState<string | null>(null);
	const {
		data: productsResult,
		queryKey,
		isLoading,
		isError,
		isSuccess,
		error,
		filters,
		updateFilters,
	} = useProducts({
		filters: useMemo(() => toProductsDatabaseInput(urlState), [urlState]),
		setFilters: useCallback(
			({ mode: _mode, resultLimit: _resultLimit, ...changes }: Partial<TGetProductsDefaultInput>) => void setUrlState(changes),
			[setUrlState],
		),
	});

	useEffect(() => {
		writeStoredProductsFilters(storageKey, filters, new Date());
	}, [storageKey, filters]);

	const canResetFilters = differsFromDefaultProductsFilters(filters, new Date());
	const resetFilters = () => {
		updateFilters({ ...getDefaultProductsFilters(new Date()), page: 1 }, true);
	};

	const products = productsResult?.products;
	const productsShowing = products ? products.length : 0;
	const productsMatched = productsResult?.productsMatched || 0;
	const totalPages = productsResult?.totalPages;

	const handleOnMutate = async () => await queryClient.cancelQueries({ queryKey: queryKey });
	const handleOnSettled = async () => {
		await queryClient.invalidateQueries({ queryKey: queryKey });
		// Um produto novo pode ter estreado um grupo: o seletor de grupos precisa passar a oferecê-lo.
		await queryClient.invalidateQueries({ queryKey: ["product-groups"] });
	};

	return (
		<div className="w-full flex flex-col gap-3">
			<div className="w-full flex items-center gap-2 flex-col-reverse lg:flex-row">
				<ProductSearchInput value={filters.search} onChange={(search, immediate) => updateFilters({ search }, immediate)} className="grow" />
				<ActionToolbar collapseSecondary>
					{userHasPurchasesViewPermission ? (
						<ActionToolbar.Action icon={Truck} onClick={() => setSuggestMainSuppliersModalIsOpen(true)}>
							SUGERIR FORNECEDORES
						</ActionToolbar.Action>
					) : null}
					<ActionToolbar.Action icon={FileSpreadsheet} onClick={() => setExportModalIsOpen(true)}>
						EXPORTAR
					</ActionToolbar.Action>
					{canCreateProducts(userMembership.permissoes) ? (
						<ActionToolbar.Primary icon={Plus} onClick={() => setNewProductModalIsOpen(true)}>
							NOVO PRODUTO
						</ActionToolbar.Primary>
					) : null}
				</ActionToolbar>
			</div>
			<ProductsInlineFilters
				filters={filters}
				updateFilters={updateFilters}
				showMainSupplierFilter={userHasPurchasesViewPermission}
				onReset={canResetFilters ? resetFilters : undefined}
			/>
			<GeneralPaginationComponent
				activePage={filters.page}
				queryLoading={isLoading}
				selectPage={(page) => updateFilters({ page })}
				totalPages={totalPages || 0}
				pageSize={filters.pageSize}
				onPageSizeChange={(pageSize) => updateFilters({ pageSize, page: 1 })}
				itemsMatchedText={productsMatched === 1 ? "1 produto encontrado" : `${productsMatched} produtos encontrados`}
				itemsShowingText={`mostrando ${productsShowing}`}
			/>
			{isLoading ? <LoadingComponent /> : null}
			{isError ? <ErrorComponent msg={getErrorMessage(error)} /> : null}
			{isSuccess && products ? (
				products.length > 0 ? (
					products.map((product, index: number) => (
						<ProductCard
							key={product.id}
							product={product}
							periodAfter={filters.statsPeriodAfter}
							periodBefore={filters.statsPeriodBefore}
							showStockData={orgHasStockTracking}
							onRecount={canAdjustInventory(userMembership.permissoes) ? () => setRecountingProductId(product.id) : undefined}
							activationQueryKey={canEditProducts(userMembership.permissoes) ? queryKey : undefined}
						/>
					))
				) : (
					<p className="w-full tracking-tight text-center">Nenhum produto encontrado.</p>
				)
			) : null}
			{exportModalIsOpen ? (
				<ExportProducts
					scope="PRODUTOS"
					filters={filters}
					permissions={resolveProductExportPermissions({ permissoes: userMembership.permissoes, erp: !!organization.configuracao.recursos.erp.acesso })}
					closeModal={() => setExportModalIsOpen(false)}
				/>
			) : null}
			{newProductModalIsOpen ? (
				<NewProduct
					user={user}
					userMembership={userMembership}
					closeModal={() => setNewProductModalIsOpen(false)}
					callbacks={{ onMutate: handleOnMutate, onSettled: handleOnSettled }}
				/>
			) : null}
			{suggestMainSuppliersModalIsOpen ? <SuggestMainSuppliers closeModal={() => setSuggestMainSuppliersModalIsOpen(false)} /> : null}
			{recountingProductId ? (
				<RecountProduct
					productId={recountingProductId}
					closeModal={() => setRecountingProductId(null)}
					callbacks={{
						onSuccess: () => {
							queryClient.invalidateQueries({ queryKey: queryKey });
							queryClient.invalidateQueries({ queryKey: ["products-stock"] });
							queryClient.invalidateQueries({ queryKey: ["product-stock-transactions"] });
							queryClient.invalidateQueries({ queryKey: ["stock-recount-rows"] });
						},
					}}
				/>
			) : null}
		</div>
	);
}

// canViewCosts (dadosSensiveis.visualizarCustos): esconde as visões de margem — o servidor já as recusa.
function ProductsStatsView({ canViewCosts }: { canViewCosts: boolean }) {
	// Período na URL (nuqs); sem ele, o mês corrente. A comparação é o mesmo intervalo um mês antes.
	const [period, setPeriod] = useQueryStates(productsStatsParsers, { history: "replace" });
	const filters: TGetProductsOverallStatsInput = useMemo(() => {
		const hasPeriod = !!period.periodAfter || !!period.periodBefore;
		const periodAfter = hasPeriod ? period.periodAfter : dayjs().startOf("month").toDate();
		const periodBefore = hasPeriod ? period.periodBefore : dayjs().endOf("month").toDate();
		return {
			periodAfter,
			periodBefore,
			comparingPeriodAfter: periodAfter ? dayjs(periodAfter).subtract(1, "month").toDate() : null,
			comparingPeriodBefore: periodBefore ? dayjs(periodBefore).subtract(1, "month").toDate() : null,
		};
	}, [period.periodAfter, period.periodBefore]);

	const { data: productsOverallStats, isLoading: productsOverallStatsLoading } = useProductsOverallStats({
		periodAfter: filters.periodAfter,
		periodBefore: filters.periodBefore,
		comparingPeriodAfter: filters.comparingPeriodAfter,
		comparingPeriodBefore: filters.comparingPeriodBefore,
	});

	const turnoverCard = (
		<StatUnitCard
			title="GIRO MÉDIO DE ESTOQUE"
			icon={<RefreshCw className="w-4 h-4 min-w-4 min-h-4" />}
			current={{
				value: productsOverallStats?.averageTurnoverDays.current || 0,
				format: (n) => `${formatDecimalPlaces(n)} dias`,
			}}
			previous={
				productsOverallStats?.averageTurnoverDays.comparison
					? {
							value: productsOverallStats?.averageTurnoverDays.comparison || 0,
							format: (n) => `${formatDecimalPlaces(n)} dias`,
						}
					: undefined
			}
		/>
	);

	return (
		<div className="w-full flex flex-col gap-3">
			<div className="w-full flex items-center justify-end">
				<DateIntervalInput
					label="Período"
					labelClassName="hidden"
					className="hover:bg-accent hover:text-accent-foreground border-none shadow-none"
					value={{
						after: filters.periodAfter ? new Date(filters.periodAfter) : undefined,
						before: filters.periodBefore ? new Date(filters.periodBefore) : undefined,
					}}
					handleChange={(value) =>
						void setPeriod({
							periodAfter: value.after ? new Date(value.after) : null,
							periodBefore: value.before ? new Date(value.before) : null,
						})
					}
				/>
			</div>
			{canViewCosts ? <ProductsResultRow stats={productsOverallStats} /> : null}
			<div className="w-full flex items-start flex-col lg:flex-row gap-3">
				<StatUnitCard
					title="TOTAL DE PRODUTOS"
					icon={<Package className="w-4 h-4 min-w-4 min-h-4" />}
					current={{
						value: productsOverallStats?.totalProducts.current || 0,
						format: (n) => formatDecimalPlaces(n),
					}}
					previous={
						productsOverallStats?.totalProducts.comparison
							? {
									value: productsOverallStats?.totalProducts.comparison || 0,
									format: (n) => formatDecimalPlaces(n),
								}
							: undefined
					}
				/>
				<StatUnitCard
					title="PRODUTOS ATIVOS"
					icon={<Activity className="w-4 h-4 min-w-4 min-h-4" />}
					current={{
						value: productsOverallStats?.activeProducts.current || 0,
						format: (n) => formatDecimalPlaces(n),
					}}
					previous={
						productsOverallStats?.activeProducts.comparison
							? {
									value: productsOverallStats?.activeProducts.comparison || 0,
									format: (n) => formatDecimalPlaces(n),
								}
							: undefined
					}
				/>
				{/* Quem vê custos tem o faturamento na linha do resultado (faturamento − CMV = lucro bruto). */}
				{canViewCosts ? null : <RevenueStatCard stats={productsOverallStats} />}
				{/* Com a linha do resultado em cima, o giro fecha esta linha e o estoque fica em três cards. */}
				{canViewCosts ? turnoverCard : null}
			</div>
			<div className="w-full flex items-start flex-col lg:flex-row gap-3">
				{canViewCosts ? null : turnoverCard}
				<StatUnitCard
					title="PRODUTOS SEM ESTOQUE"
					icon={<AlertTriangle className="w-4 h-4 min-w-4 min-h-4" />}
					current={{
						value: productsOverallStats?.stockHealth.current?.outOfStock || 0,
						format: (n) => formatDecimalPlaces(n),
					}}
					previous={
						productsOverallStats?.stockHealth.comparison
							? {
									value: productsOverallStats?.stockHealth.comparison?.outOfStock || 0,
									format: (n) => formatDecimalPlaces(n),
								}
							: undefined
					}
				/>
				<StatUnitCard
					title="PRODUTOS ESTOQUE BAIXO"
					icon={<AlertTriangle className="w-4 h-4 min-w-4 min-h-4" />}
					current={{
						value: productsOverallStats?.stockHealth.current?.lowStock || 0,
						format: (n) => formatDecimalPlaces(n),
					}}
					previous={
						productsOverallStats?.stockHealth.comparison
							? {
									value: productsOverallStats?.stockHealth.comparison?.lowStock || 0,
									format: (n) => formatDecimalPlaces(n),
								}
							: undefined
					}
				/>
				<StatUnitCard
					title="ESTOQUE EM RISCO"
					icon={<AlertCircle className="w-4 h-4 min-w-4 min-h-4" />}
					current={{
						value: productsOverallStats?.atRiskInventory.current || 0,
						format: (n) => formatDecimalPlaces(n),
					}}
					previous={
						productsOverallStats?.atRiskInventory.comparison
							? {
									value: productsOverallStats?.atRiskInventory.comparison || 0,
									format: (n) => formatDecimalPlaces(n),
								}
							: undefined
					}
				/>
			</div>
			<div className="w-full flex items-start flex-col lg:flex-row gap-3 h-[550px]">
				<div className="w-full lg:w-1/2 h-full min-h-0">
					<ProductsGraphs periodAfter={filters.periodAfter} periodBefore={filters.periodBefore} canViewCosts={canViewCosts} />
				</div>
				<div className="w-full lg:w-1/2 h-full min-h-0">
					<ProductsRanking
						periodAfter={filters.periodAfter}
						periodBefore={filters.periodBefore}
						comparingPeriodAfter={filters.comparingPeriodAfter}
						comparingPeriodBefore={filters.comparingPeriodBefore}
						canViewCosts={canViewCosts}
					/>
				</div>
			</div>
			<ProductAddOnsRanking periodAfter={filters.periodAfter ?? null} periodBefore={filters.periodBefore ?? null} />
			<ProductsPortfolioAnalysisSection periodAfter={filters.periodAfter} periodBefore={filters.periodBefore} />
		</div>
	);
}

type TProductsOverallStats = TGetProductsOverallStatsOutput["data"] | undefined;

function RevenueStatCard({ stats }: { stats: TProductsOverallStats }) {
	return (
		<StatUnitCard
			title="FATURAMENTO TOTAL"
			icon={<BadgeDollarSign className="w-4 h-4 min-w-4 min-h-4" />}
			current={{ value: stats?.totalRevenue.current || 0, format: (n) => formatToMoney(n) }}
			previous={stats?.totalRevenue.comparison ? { value: stats.totalRevenue.comparison, format: (n) => formatToMoney(n) } : undefined}
		/>
	);
}

/** Abaixo disto a margem bruta ganha o aviso de que está inflada por vendas sem custo. */
const COST_COVERAGE_WARNING_SHARE = 0.9;

// Fração → "36,9%". A cobertura arredonda para baixo: 99,96% com produto sem custo não pode virar "100%".
function formatShare(share: number, mode: "round" | "floor" = "round") {
	const percent = mode === "floor" ? Math.floor(share * 1000) / 10 : share * 100;
	return `${formatDecimalPlaces(percent, 0, 1)}%`;
}

/**
 * A conta do período, lida da esquerda para a direita: faturamento − CMV = lucro bruto. Só existe para
 * quem vê custos (dadosSensiveis.visualizarCustos). O CMV soma o custo gravado nas vendas; venda sem
 * custo entra como zero, então a cobertura de custo vem junto — sem ela, um CMV baixo parece eficiência.
 */
function ProductsResultRow({ stats }: { stats: TProductsOverallStats }) {
	const revenue = stats?.totalRevenue.current ?? 0;
	const previousRevenue = stats?.totalRevenue.comparison ?? null;
	const cmv = stats?.costOfGoodsSold.current ?? 0;
	const previousCmv = stats?.costOfGoodsSold.comparison ?? null;
	const grossProfit = stats?.grossProfit.current ?? 0;
	const previousGrossProfit = stats?.grossProfit.comparison ?? null;
	const margin = revenue > 0 ? grossProfit / revenue : null;
	const previousMargin = previousRevenue && previousGrossProfit != null ? previousGrossProfit / previousRevenue : null;
	const cmvShare = revenue > 0 ? cmv / revenue : null;
	const previousCmvShare = previousRevenue && previousCmv != null ? previousCmv / previousRevenue : null;
	const coverage = stats?.costCoverage ?? null;
	const coverageIsLow = coverage?.share != null && coverage.productsWithoutCostCount > 0 && coverage.share < COST_COVERAGE_WARNING_SHARE;

	return (
		<div className="w-full flex items-stretch flex-col lg:flex-row gap-3">
			<RevenueStatCard stats={stats} />
			<ResultOperator symbol="−" />
			<StatUnitCard
				title="CMV"
				subtitle="Custo da mercadoria vendida"
				icon={<Coins className="w-4 h-4 min-w-4 min-h-4" />}
				current={{ value: cmv, format: (n) => formatToMoney(n) }}
				footer={
					<div className="flex w-full flex-col gap-1">
						{cmvShare != null ? (
							<p className="text-xs tracking-tight">
								<span className="font-semibold tabular-nums">{formatShare(cmvShare)}</span> do faturamento
								{previousCmvShare != null ? <span className="text-muted-foreground"> · {formatShare(previousCmvShare)} no mês anterior</span> : null}
							</p>
						) : null}
						{coverage ? <CostCoverageLine coverage={coverage} isLow={coverageIsLow} /> : null}
					</div>
				}
			/>
			<ResultOperator symbol="=" />
			<StatUnitCard
				title="LUCRO BRUTO"
				subtitle="Faturamento − CMV"
				icon={<TrendingUp className="w-4 h-4 min-w-4 min-h-4" />}
				current={{ value: grossProfit, format: (n) => formatToMoney(n) }}
				previous={previousGrossProfit ? { value: previousGrossProfit, format: (n) => formatToMoney(n) } : undefined}
				footer={
					<div className="flex w-full flex-col gap-1">
						{margin != null ? (
							<p className="text-xs tracking-tight">
								Margem bruta de <span className={cn("font-semibold tabular-nums", margin < 0 && "text-red-600 dark:text-red-500")}>{formatShare(margin)}</span>
								{previousMargin != null ? <span className="text-muted-foreground"> · {formatShare(previousMargin)} no mês anterior</span> : null}
							</p>
						) : null}
						{coverageIsLow && coverage?.share != null ? (
							<p className="flex items-start gap-1 text-[0.65rem] leading-snug text-amber-700 dark:text-amber-400">
								<AlertTriangle className="mt-px h-3 w-3 min-h-3 min-w-3" />
								Margem superestimada: {formatShare(1 - coverage.share)} do faturamento saiu sem custo.
							</p>
						) : null}
					</div>
				}
			/>
		</div>
	);
}

function ResultOperator({ symbol }: { symbol: string }) {
	return (
		<div aria-hidden className="hidden lg:flex shrink-0 items-center justify-center text-lg font-semibold text-muted-foreground">
			{symbol}
		</div>
	);
}

function CostCoverageLine({ coverage, isLow }: { coverage: NonNullable<NonNullable<TProductsOverallStats>["costCoverage"]>; isLow: boolean }) {
	if (coverage.share == null) return null;
	if (coverage.productsWithoutCostCount === 0) {
		return (
			<p className="flex items-center gap-1 text-[0.65rem] text-muted-foreground">
				<CheckCircle2 className="h-3 w-3 min-h-3 min-w-3" />
				Custo cadastrado em todo o faturamento
			</p>
		);
	}
	const remaining = coverage.productsWithoutCostCount - coverage.productsWithoutCost.length;
	return (
		<div className={cn("flex flex-wrap items-center gap-x-1 text-[0.65rem]", isLow ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground")}>
			<span>Custo cadastrado em {formatShare(coverage.share, "floor")} do faturamento ·</span>
			<Popover>
				<PopoverTrigger className="cursor-pointer font-semibold underline underline-offset-2">
					{coverage.productsWithoutCostCount === 1 ? "1 produto sem custo" : `${coverage.productsWithoutCostCount} produtos sem custo`}
				</PopoverTrigger>
				<PopoverContent align="start" className="w-80 gap-3">
					<PopoverHeader>
						<PopoverTitle className="text-sm font-semibold">Vendidos sem custo no período</PopoverTitle>
						<PopoverDescription className="text-xs">
							Os que mais faturaram primeiro. O custo é gravado na venda: preenchê-lo agora vale para as próximas vendas.
						</PopoverDescription>
					</PopoverHeader>
					<ul className="flex flex-col divide-y divide-border">
						{coverage.productsWithoutCost.map((product) => (
							<li key={product.id}>
								<Link
									href={`${appRoutes.catalog.product(product.id)}?tab=cadastro`}
									className="flex items-center justify-between gap-3 py-1.5 text-xs hover:text-primary"
								>
									<span className="flex min-w-0 flex-col">
										<span className="truncate font-medium">{product.nome}</span>
										{product.precoCusto != null && product.precoCusto > 0 ? (
											<span className="text-[0.65rem] text-muted-foreground">Custo já cadastrado: {formatToMoney(product.precoCusto)}</span>
										) : null}
									</span>
									<span className="shrink-0 font-semibold tabular-nums">{formatToMoney(product.faturamentoSemCusto)}</span>
								</Link>
							</li>
						))}
					</ul>
					{remaining > 0 ? <p className="text-[0.65rem] text-muted-foreground">e mais {remaining === 1 ? "1 produto" : `${remaining} produtos`}</p> : null}
				</PopoverContent>
			</Popover>
		</div>
	);
}

function ProductStatCell({ label, tooltip, children }: { label: string; tooltip?: ReactNode; children: ReactNode }) {
	const content = (
		<div className="flex min-w-0 flex-col items-start gap-1">
			<span className="text-[0.6rem] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>
			{children}
		</div>
	);

	if (!tooltip) return content;
	return (
		<Tooltip>
			<TooltipTrigger render={content} />
			<TooltipContent>{tooltip}</TooltipContent>
		</Tooltip>
	);
}

function ProductStatValue({ children, className }: { children: ReactNode; className?: string }) {
	if (children === null || children === undefined) {
		return <span className="text-sm font-semibold tracking-tight text-muted-foreground">—</span>;
	}
	return <span className={cn("text-sm font-semibold tracking-tight tabular-nums", className)}>{children}</span>;
}

function ProductCard({
	product,
	periodAfter,
	periodBefore,
	showStockData,
	onRecount,
	activationQueryKey,
}: {
	product: TGetProductsOutputDefault["products"][number];
	periodAfter: Date | null;
	periodBefore: Date | null;
	showStockData: boolean;
	// Ausente = membro sem `estoque.ajustar`: o botão não aparece.
	onRecount?: () => void;
	// Chave da página na cache, para a troca otimista. Ausente = membro sem `produtos.editar`: sem
	// interruptor, só o chip de inativo.
	activationQueryKey?: QueryKey;
}) {
	const [showMoreMetrics, setShowMoreMetrics] = useState(false);
	// Calculate stock status
	const quantidade = product.quantidade ?? 0;
	const getStockStatus = () => {
		if (quantidade === 0)
			return {
				status: "out",
				label: "SEM ESTOQUE",
				color: "bg-red-500 dark:bg-red-600 text-white",
			};
		if (quantidade <= 10)
			return {
				status: "low",
				label: `${quantidade} UN`,
				color: "bg-yellow-500 dark:bg-yellow-600 text-white",
			};
		if (quantidade <= 50)
			return {
				status: "healthy",
				label: `${quantidade} UN`,
				color: "bg-green-500 dark:bg-green-600 text-white",
			};
		return {
			status: "overstocked",
			label: `${quantidade} UN`,
			color: "bg-blue-500 dark:bg-blue-600 text-white",
		};
	};
	const stockStatus = getStockStatus();

	// Calculate turnover (days of stock remaining)
	const calculateTurnover = () => {
		const qtySold = product.estatisticas.vendasQtdeTotal;
		// If no sales in the period, we can't calculate turnover
		if (qtySold === 0) return null;

		// If no stock, return 0 days (product has no stock remaining)
		if (quantidade === 0) return { days: 0, isCapped: false };

		// Calculate days in period dynamically
		let daysInPeriod = 30; // Fallback to 30 days if period is not available
		if (periodAfter && periodBefore) {
			const diff = dayjs(periodBefore).diff(dayjs(periodAfter), "day") + 1; // +1 to include both start and end days
			if (diff > 0) {
				daysInPeriod = diff;
			}
		}

		const avgDailySales = qtySold / daysInPeriod;
		const daysOfStock = quantidade / avgDailySales;
		const roundedDays = Math.round(daysOfStock);

		// Cap at 365 days to keep display reasonable (anything over a year is problematic anyway)
		const isCapped = roundedDays > 365;
		return { days: Math.min(roundedDays, 365), isCapped };
	};
	const turnoverResult = calculateTurnover();
	const turnoverDays = turnoverResult?.days ?? null;

	const vendasQtde = product.estatisticas.vendasQtdeTotal;
	const vendasValor = product.estatisticas.vendasValorTotal;
	// `null` = membro sem dadosSensiveis.visualizarCustos: margem, custo e lucro nem aparecem.
	const costVisible = product.estatisticas.vendasCustoTotal !== null;
	const vendasCusto = product.estatisticas.vendasCustoTotal ?? 0;
	const hasSales = vendasQtde > 0;
	// Custo zerado quase sempre significa produto sem custo cadastrado no ERP — exibir "—" evita uma margem de 100% falsa
	const hasCost = vendasCusto > 0;
	const precoMedio = hasSales ? vendasValor / vendasQtde : null;
	const custoMedio = hasSales && hasCost ? vendasCusto / vendasQtde : null;
	const lucro = hasCost ? vendasValor - vendasCusto : null;
	const margem = hasCost && vendasValor > 0 ? ((vendasValor - vendasCusto) / vendasValor) * 100 : null;

	const noCostTooltip = "Sem custo registrado nas vendas do período. Verifique o preço de custo do produto.";
	const noSalesTooltip = "Sem vendas no período.";

	return (
		<div className={cn("bg-card border-border flex w-full flex-col sm:flex-row gap-2 rounded-xl border px-3 py-4 shadow-2xs")}>
			<div className="flex items-start justify-center">
				<div
					className={cn(
						"relative h-16 max-h-16 min-h-16 w-16 max-w-16 min-w-16 overflow-hidden rounded-lg transition-[filter,opacity] duration-200 ease-out",
						!product.ativo && "opacity-60 grayscale",
					)}
				>
					{product.imagemCapaUrl ? (
						<Image src={product.imagemCapaUrl} alt="Imagem de capa do produto" fill={true} objectFit="cover" />
					) : (
						<div className="bg-primary/50 text-foreground-foreground flex h-full w-full items-center justify-center">
							<ShoppingCart className="h-6 w-6" />
						</div>
					)}
				</div>
			</div>
			<div className="flex flex-col grow gap-2">
				<div className="w-full flex items-start flex-col md:flex-row justify-between gap-2">
					<div className="flex flex-col gap-0.5">
						<div className="flex items-center gap-2 flex-wrap">
							<h1 className={cn("text-xs font-bold tracking-tight lg:text-sm", !product.ativo && "text-foreground/70")}>{product.nome}</h1>
							{product.ativo ? null : (
								<Chip.Root variant="muted" size="xs" shape="pill" className="text-foreground/70" title="Fora de todos os canais de venda">
									<Chip.Icon>
										<CircleOff />
									</Chip.Icon>
									<Chip.Label>INATIVO</Chip.Label>
								</Chip.Root>
							)}
							<div className="flex items-center gap-1">
								<Code className="w-4 h-4 min-w-4 min-h-4" />
								<h1 className="py-0.5 text-center text-[0.65rem] font-medium italic text-foreground/80">{product.codigo}</h1>
							</div>
							{product.grupo ? (
								<div className="flex items-center gap-1">
									<Diamond className="w-4 h-4 min-w-4 min-h-4" />
									<h1 className="py-0.5 text-center text-[0.65rem] font-medium italic text-foreground/80">{product.grupo}</h1>
								</div>
							) : null}
							{product.fornecedorPrincipal ? (
								<div className="flex min-w-0 items-center gap-1" title="Fornecedor principal">
									<Truck className="w-4 h-4 min-w-4 min-h-4" />
									<h1 className="truncate py-0.5 text-[0.65rem] font-medium italic text-foreground/80">{product.fornecedorPrincipal.nome}</h1>
								</div>
							) : null}
						</div>
						<div className="flex items-center gap-1">
							<DollarSign className="w-4 h-4 min-w-4 min-h-4" />
							<h1 className="py-0.5 text-center text-[0.65rem] font-medium italic text-foreground/80">
								{product.precoVenda ? `${formatToMoney(product.precoVenda)} / ${product.unidade}` : "PREÇO DE VENDA NÃO DEFINIDO"}
							</h1>
						</div>
					</div>
					<div className="flex flex-wrap items-center gap-1.5">
						{activationQueryKey ? (
							<ProductActiveSwitch productId={product.id} productName={product.nome} ativo={product.ativo} queryKey={activationQueryKey} />
						) : null}
						{showStockData && onRecount ? (
							<Button variant="ghost" className="flex items-center gap-1.5" size="sm" onClick={onRecount}>
								<ClipboardList className="w-3 min-w-3 h-3 min-h-3" />
								RECONTAR
							</Button>
						) : null}
						<Button variant="ghost" className="flex items-center gap-1.5" size="sm" asChild>
							<Link href={`${appRoutes.catalog.product(product.id)}?tab=cadastro`}>
								<PencilIcon className="w-3 min-w-3 h-3 min-h-3" />
								EDITAR
							</Link>
						</Button>
						<Button variant="link" className="flex items-center gap-1.5" size="sm" asChild>
							<Link href={appRoutes.catalog.product(product.id)}>
								<Info className="w-3 min-w-3 h-3 min-h-3" />
								DETALHES
							</Link>
						</Button>
					</div>
				</div>
				<TooltipProvider>
					<div
						className={cn(
							"grid w-full gap-x-2 gap-y-2 border-t border-border pt-2",
							showStockData
								? costVisible
									? "grid-cols-3 lg:grid-cols-6"
									: "grid-cols-3 lg:grid-cols-5"
								: costVisible
									? "grid-cols-2 lg:grid-cols-4"
									: "grid-cols-3",
						)}
					>
						{showStockData ? (
							<>
								<ProductStatCell label="Estoque" tooltip="Quantidade em estoque atual">
									<Chip.Root size="xs" shape="pill" className={cn(stockStatus.color)}>
										<Chip.Label caps weight="bold">
											{stockStatus.label}
										</Chip.Label>
									</Chip.Root>
								</ProductStatCell>
								<ProductStatCell
									label="Giro"
									tooltip={turnoverDays !== null ? "Dias de estoque restantes no ritmo de vendas do período" : "Sem vendas no período para calcular o giro."}
								>
									{turnoverDays !== null ? (
										<Chip.Root
											size="xs"
											shape="pill"
											className={cn({
												"bg-red-500 dark:bg-red-600 text-white": turnoverDays < 7,
												"bg-yellow-500 dark:bg-yellow-600 text-white": turnoverDays >= 7 && turnoverDays < 30,
												"bg-green-500 dark:bg-green-600 text-white": turnoverDays >= 30 && turnoverDays < 90,
												"bg-blue-500 dark:bg-blue-600 text-white": turnoverDays >= 90 && turnoverDays < 180,
												"bg-purple-500 dark:bg-purple-600 text-white": turnoverDays >= 180,
											})}
										>
											<Chip.Label caps weight="bold">
												{turnoverResult?.isCapped ? `${turnoverDays}+ dias` : `${turnoverDays} dias`}
											</Chip.Label>
										</Chip.Root>
									) : (
										<ProductStatValue>{null}</ProductStatValue>
									)}
								</ProductStatCell>
							</>
						) : null}
						<ProductStatCell
							label="Curva"
							tooltip={`Curva ABC: ${
								product.estatisticas.curvaABC === "A"
									? "80% do faturamento"
									: product.estatisticas.curvaABC === "B"
										? "15% do faturamento"
										: "5% do faturamento"
							}`}
						>
							<Chip.Root
								size="xs"
								shape="pill"
								className={cn({
									"bg-green-500 dark:bg-green-600 text-white": product.estatisticas.curvaABC === "A",
									"bg-yellow-500 dark:bg-yellow-600 text-white": product.estatisticas.curvaABC === "B",
									"bg-red-500 dark:bg-red-600 text-white": product.estatisticas.curvaABC === "C",
								})}
							>
								<Chip.Label caps weight="bold">
									{product.estatisticas.curvaABC}
								</Chip.Label>
							</Chip.Root>
						</ProductStatCell>
						<ProductStatCell label="Vendidos" tooltip="Quantidade total vendida no período">
							<ProductStatValue>{formatDecimalPlaces(vendasQtde)}</ProductStatValue>
						</ProductStatCell>
						<ProductStatCell label="Faturamento" tooltip="Faturamento total no período">
							<ProductStatValue>{formatToMoney(vendasValor)}</ProductStatValue>
						</ProductStatCell>
						{costVisible ? (
							<ProductStatCell
								label="Margem"
								tooltip={margem !== null ? "Margem bruta do período: (faturamento − custo) ÷ faturamento" : hasSales ? noCostTooltip : noSalesTooltip}
							>
								<ProductStatValue className={cn(margem !== null && margem < 0 && "text-red-600 dark:text-red-500")}>
									{margem !== null ? `${formatDecimalPlaces(margem)}%` : null}
								</ProductStatValue>
							</ProductStatCell>
						) : null}
					</div>
					{showMoreMetrics ? (
						<div className={cn("grid w-full grid-cols-2 gap-x-2 gap-y-2 rounded-lg bg-muted/40 p-2", costVisible ? "lg:grid-cols-5" : "lg:grid-cols-2")}>
							<ProductStatCell label="Preço médio" tooltip={precoMedio !== null ? "Faturamento ÷ quantidade vendida no período" : noSalesTooltip}>
								<ProductStatValue>{precoMedio !== null ? formatToMoney(precoMedio) : null}</ProductStatValue>
							</ProductStatCell>
							{costVisible ? (
								<>
									<ProductStatCell
										label="Custo médio"
										tooltip={custoMedio !== null ? "Custo total ÷ quantidade vendida no período" : hasSales ? noCostTooltip : noSalesTooltip}
									>
										<ProductStatValue>{custoMedio !== null ? formatToMoney(custoMedio) : null}</ProductStatValue>
									</ProductStatCell>
									<ProductStatCell label="Custo total" tooltip={hasCost ? "Custo dos itens vendidos no período" : hasSales ? noCostTooltip : noSalesTooltip}>
										<ProductStatValue>{hasCost ? formatToMoney(vendasCusto) : null}</ProductStatValue>
									</ProductStatCell>
									<ProductStatCell label="Lucro" tooltip={lucro !== null ? "Faturamento − custo no período" : hasSales ? noCostTooltip : noSalesTooltip}>
										<ProductStatValue className={cn(lucro !== null && lucro < 0 && "text-red-600 dark:text-red-500")}>
											{lucro !== null ? formatToMoney(lucro) : null}
										</ProductStatValue>
									</ProductStatCell>
								</>
							) : null}
							<ProductStatCell label="Última venda" tooltip="Data da última venda do produto no período">
								<ProductStatValue>{product.estatisticas.dataUltimaVenda ? formatDateAsLocale(product.estatisticas.dataUltimaVenda) : null}</ProductStatValue>
							</ProductStatCell>
						</div>
					) : null}
				</TooltipProvider>
				<Button
					variant="ghost"
					size="sm"
					className="h-6 w-full gap-1 text-[0.65rem] font-medium text-muted-foreground"
					onClick={() => setShowMoreMetrics((prev) => !prev)}
				>
					{showMoreMetrics ? <ChevronUp className="w-3 min-w-3 h-3 min-h-3" /> : <ChevronDown className="w-3 min-w-3 h-3 min-h-3" />}
					{showMoreMetrics ? "MENOS MÉTRICAS" : "MAIS MÉTRICAS"}
				</Button>
			</div>
		</div>
	);
}
