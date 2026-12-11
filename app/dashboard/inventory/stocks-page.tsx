"use client";
import type { TInventoryPermissions } from "@/lib/permissions/inventory";
import ProductSearchInput from "@/components/Inputs/ProductSearchInput";

import type { TGetProductsOutputStock } from "@/app/api/products/route";
import StockInlineFilters from "@/app/dashboard/inventory/_components/StockInlineFilters";
import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import EnableStockTracking from "@/components/Modals/Inventory/EnableStockTracking";
import RecountProduct from "@/components/Modals/Internal/StockRecount/RecountProduct";
import type { TProductExportPermissions } from "@/lib/products/export-fields";
import dynamic from "next/dynamic";
import GeneralPaginationComponent from "@/components/Utils/Pagination";
import { ActionToolbar } from "@/components/ui/action-toolbar";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import type { THelpGuideId } from "@/app/_content/help-guides";
import { HelpGuideLink } from "@/components/HelpGuides/HelpGuideLink";
import { HelpGuidesMenu } from "@/components/HelpGuides/HelpGuidesMenu";
import { getErrorMessage } from "@/lib/errors";
import { formatDateAsLocale, formatDecimalPlaces, formatToMoney } from "@/lib/formatting";
import { appRoutes } from "@/lib/navigation/routes";
import { type TProductsStockFilters, useControlledProductsStock } from "@/lib/queries/products";
import {
	differsFromDefaultStockFilters,
	getDefaultStockFilters,
	getStockFiltersStorageKey,
	readStoredStockFilters,
	writeStoredStockFilters,
} from "@/lib/stock/stock-filters-storage";
import {
	hasPersistedStockFiltersInUrl,
	stocksParsers,
	toProductsStockInput,
	type TStocksUrlChanges,
	type TStocksUrlState,
} from "@/lib/stock/stocks-url-state";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import {
	ArrowDownRight,
	ArrowLeftRight,
	ArrowUpRight,
	BadgeDollarSign,
	CalendarClock,
	ChartNoAxesColumnIncreasing,
	FileSpreadsheet,
	ClipboardList,
	Code,
	Diamond,
	EyeOff,
	Info,
	Layers,
	Package,
	PackageSearch,
	Radar,
	ShoppingCart,
	Tag,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useQueryStates } from "nuqs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const ExportProducts = dynamic(() => import("@/components/Modals/Products/ExportProducts"));

// A visão geral é a porta do módulo: o guia dela primeiro, depois um por origem de movimentação.
const INVENTORY_GUIDES: THelpGuideId[] = [
	"estoque-acompanhar",
	"estoque-vendas",
	"estoque-compras",
	"estoque-producao",
	"estoque-movimentacao-manual",
	"estoque-recontagem",
];

type StockProduct = TGetProductsOutputStock["products"][number];

type StocksPageProps = {
	userId: string;
	organizationId: string;
	permissions: TInventoryPermissions;
	canViewCosts: boolean;
	// `produtos.editar`: ativar o rastreamento muda o cadastro do produto.
	canEditProducts: boolean;
	canViewPurchases: boolean;
	exportPermissions: TProductExportPermissions;
};

export default function StocksPage(props: StocksPageProps) {
	const storageKey = getStockFiltersStorageKey({ organizationId: props.organizationId, userId: props.userId });
	// Filtros na URL (nuqs): compartilháveis e preservados no voltar do navegador. Ver
	// `lib/stock/stocks-url-state.ts`.
	const [urlState, setUrlState] = useQueryStates(stocksParsers, { history: "replace" });
	const setUrlStateRef = useRef(setUrlState);
	setUrlStateRef.current = setUrlState;

	// As preferências gravadas no dispositivo só entram quando a URL não traz filtro nenhum (quem
	// chega pelo menu): um link com filtros vale como veio. localStorage não existe no servidor, então
	// a restauração acontece depois do mount, antes da primeira consulta, para não buscar com o
	// padrão e logo em seguida com o que o usuário deixou salvo.
	const [restoredKey, setRestoredKey] = useState<string | null>(null);
	useEffect(() => {
		if (!hasPersistedStockFiltersInUrl(new URLSearchParams(window.location.search))) {
			const referenceDate = new Date();
			void setUrlStateRef.current({
				...getDefaultStockFilters(referenceDate),
				...readStoredStockFilters(storageKey, referenceDate),
			} as TStocksUrlChanges);
		}
		setRestoredKey(storageKey);
	}, [storageKey]);

	if (restoredKey !== storageKey) return <LoadingComponent />;
	return <StocksList key={storageKey} {...props} storageKey={storageKey} urlState={urlState} setUrlState={setUrlState} />;
}

type StockAction = { kind: "recount" | "enable-tracking"; product: StockProduct };

function StocksList({
	permissions,
	canViewCosts,
	canEditProducts,
	canViewPurchases,
	exportPermissions,
	storageKey,
	urlState,
	setUrlState,
}: StocksPageProps & { storageKey: string; urlState: TStocksUrlState; setUrlState: (changes: TStocksUrlChanges) => unknown }) {
	const queryClient = useQueryClient();
	const [action, setAction] = useState<StockAction | null>(null);
	const [exportModalIsOpen, setExportModalIsOpen] = useState(false);
	const {
		data: stock,
		isLoading,
		isError,
		isSuccess,
		error,
		filters,
		updateFilters,
	} = useControlledProductsStock({
		filters: useMemo(() => toProductsStockInput(urlState), [urlState]),
		// Só chegam chaves da listagem de estoque: os filtros da tela não mexem nos demais campos do input.
		setFilters: useCallback((changes: Partial<TProductsStockFilters>) => void setUrlState(changes as TStocksUrlChanges), [setUrlState]),
	});

	useEffect(() => {
		writeStoredStockFilters(storageKey, filters, new Date());
	}, [storageKey, filters]);

	const canResetFilters = differsFromDefaultStockFilters(filters, new Date());
	const resetFilters = () => updateFilters({ ...getDefaultStockFilters(new Date()), page: 1 }, true);

	const products = stock?.products ?? [];
	const productsShowing = products.length;
	const productsMatched = stock?.productsMatched ?? 0;
	const untrackedMatched = stock?.resumo.produtosNaoRastreados ?? 0;
	const totalPages = stock?.totalPages ?? 0;

	const invalidateStock = () => {
		queryClient.invalidateQueries({ queryKey: ["products-stock"] });
		queryClient.invalidateQueries({ queryKey: ["product-stock-transactions"] });
		queryClient.invalidateQueries({ queryKey: ["product-stock-lots"] });
		queryClient.invalidateQueries({ queryKey: ["stock-recount-rows"] });
	};
	const closeAction = () => setAction(null);

	const matchedText = productsMatched === 1 ? "1 produto encontrado" : `${productsMatched} produtos encontrados`;
	const untrackedText = untrackedMatched > 0 && untrackedMatched < productsMatched ? ` · ${untrackedMatched} sem rastreamento` : "";
	const hasFilters = filters.search.length > 0 || canResetFilters;

	return (
		<div className="flex w-full flex-col gap-3">
			<div className="flex w-full flex-col-reverse items-center gap-2 lg:flex-row">
				<ProductSearchInput value={filters.search} onChange={(search, immediate) => updateFilters({ search }, immediate)} className="grow" />
				{/* Os indicadores do estoque ficam em Estoque › Relatórios: esta página é a listagem. */}
				<div className="flex shrink-0 items-center gap-2">
					<ActionToolbar>
						<ActionToolbar.Action icon={ChartNoAxesColumnIncreasing} variant="outline" asChild>
							<Link href={appRoutes.inventory.reports()}>RELATÓRIOS</Link>
						</ActionToolbar.Action>
						<ActionToolbar.Action icon={Layers} variant="outline" asChild>
							<Link href={appRoutes.inventory.lots()}>LOTES</Link>
						</ActionToolbar.Action>
						<ActionToolbar.Action icon={ArrowLeftRight} variant="outline" asChild>
							<Link href={appRoutes.inventory.movements()}>TRANSAÇÕES</Link>
						</ActionToolbar.Action>
						<ActionToolbar.Action icon={FileSpreadsheet} variant="outline" onClick={() => setExportModalIsOpen(true)}>
							EXPORTAR
						</ActionToolbar.Action>
					</ActionToolbar>
					{/* Fora do ActionToolbar: no celular ele recolhe as ações num menu, e o guia tem de ficar à vista. */}
					<HelpGuidesMenu guides={INVENTORY_GUIDES} title="Guias do estoque" location="inventory_stocks" />
				</div>
			</div>
			<StockInlineFilters
				filters={filters}
				updateFilters={updateFilters}
				canViewCosts={canViewCosts}
				showMainSupplierFilter={canViewPurchases}
				onReset={canResetFilters ? resetFilters : undefined}
			/>

			<GeneralPaginationComponent
				activePage={filters.page}
				queryLoading={isLoading}
				selectPage={(page) => updateFilters({ page })}
				totalPages={totalPages || 0}
				pageSize={filters.pageSize}
				onPageSizeChange={(pageSize) => updateFilters({ pageSize, page: 1 })}
				itemsMatchedText={`${matchedText}${untrackedText}`}
				itemsShowingText={`mostrando ${productsShowing}`}
			/>
			{isLoading ? (
				<div className="flex flex-col gap-2">
					{Array.from({ length: 6 }).map((_, index) => (
						<StockCardSkeleton key={index} />
					))}
				</div>
			) : null}
			{isError ? <ErrorComponent msg={getErrorMessage(error)} /> : null}

			{isSuccess && products.length > 0
				? products.map((product) =>
						product.rastreado ? (
							<TrackedStockCard
								key={product.id}
								product={product}
								canViewCosts={canViewCosts}
								moveHref={permissions.movimentar ? appRoutes.inventory.newMovement({ direction: "outbound", productId: product.id }) : undefined}
								onRecount={permissions.ajustar ? () => setAction({ kind: "recount", product }) : undefined}
							/>
						) : (
							<UntrackedStockCard
								key={product.id}
								product={product}
								canViewCosts={canViewCosts}
								onEnableTracking={canEditProducts ? () => setAction({ kind: "enable-tracking", product }) : undefined}
							/>
						),
					)
				: null}

			{exportModalIsOpen ? (
				<ExportProducts scope="ESTOQUE" filters={filters} permissions={exportPermissions} closeModal={() => setExportModalIsOpen(false)} />
			) : null}
			{action?.kind === "recount" ? (
				<RecountProduct productId={action.product.id} closeModal={closeAction} callbacks={{ onSuccess: invalidateStock }} />
			) : null}
			{action?.kind === "enable-tracking" ? (
				<EnableStockTracking
					product={action.product}
					canAdjustInventory={permissions.ajustar}
					closeModal={closeAction}
					callbacks={{
						onSuccess: () => {
							invalidateStock();
							queryClient.invalidateQueries({ queryKey: ["product-by-id", action.product.id] });
						},
					}}
				/>
			) : null}

			{isSuccess && products.length === 0 ? (
				<Empty>
					<EmptyHeader>
						<EmptyMedia variant="icon">
							<PackageSearch />
						</EmptyMedia>
						<EmptyTitle>{hasFilters ? "Nenhum produto corresponde aos filtros" : "Nenhum produto encontrado"}</EmptyTitle>
						<EmptyDescription>
							{hasFilters
								? "Revise a busca ou os filtros, ou redefina-os para ver todos os produtos."
								: "Cadastre produtos e ative o rastreamento de estoque para acompanhar saldos e movimentações aqui."}
						</EmptyDescription>
					</EmptyHeader>
					{hasFilters ? null : (
						<EmptyContent>
							<HelpGuideLink guide="estoque-acompanhar" location="inventory_stocks_empty" />
						</EmptyContent>
					)}
				</Empty>
			) : null}
		</div>
	);
}

// Faixas de saldo → cor, alinhadas às faixas usadas na página de Produtos.
function getSaldoTone(quantidade: number) {
	if (quantidade <= 0) return "bg-red-500 text-white dark:bg-red-600";
	if (quantidade <= 10) return "bg-yellow-500 text-white dark:bg-yellow-600";
	if (quantidade <= 50) return "bg-green-500 text-white dark:bg-green-600";
	return "bg-blue-500 text-white dark:bg-blue-600";
}

// Variantes rastreadas mostradas no card; o resto vira "+N".
const VARIANT_CHIPS_LIMIT = 4;

function ProductIdentity({ product, muted }: { product: StockProduct; muted?: boolean }) {
	return (
		<div className="flex min-w-0 items-center gap-3 sm:w-72 sm:shrink-0">
			<div className={cn("relative h-14 w-14 min-h-14 min-w-14 overflow-hidden rounded-lg", muted && "opacity-60 grayscale")}>
				{product.imagemCapaUrl ? (
					<Image src={product.imagemCapaUrl} alt={product.nome} fill className="object-cover" />
				) : (
					<div className="bg-primary/10 text-primary flex h-full w-full items-center justify-center">
						<ShoppingCart className="h-5 w-5" />
					</div>
				)}
			</div>
			<div className="min-w-0">
				<h2 className={cn("truncate text-sm font-bold tracking-tight", muted && "text-foreground/70")}>{product.nome}</h2>
				<div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.65rem] font-medium text-foreground/70">
					<span className="inline-flex items-center gap-1">
						<Code className="h-3 w-3 min-h-3 min-w-3" />
						{product.codigo}
					</span>
					{product.grupo ? (
						<span className="inline-flex items-center gap-1">
							<Diamond className="h-3 w-3 min-h-3 min-w-3" />
							{product.grupo}
						</span>
					) : null}
				</div>
			</div>
		</div>
	);
}

type TrackedStockCardProps = {
	product: StockProduct;
	// Ausentes = membro sem `estoque.movimentar` / `estoque.ajustar`: o botão não aparece.
	/** Fluxo de movimentação com o produto já escolhido (a direção troca lá). */
	moveHref?: string;
	onRecount?: () => void;
	// `dadosSensiveis.visualizarCustos`: sem ele as métricas de custo somem (o servidor manda `null`).
	canViewCosts: boolean;
};
function TrackedStockCard({ product, moveHref, onRecount, canViewCosts }: TrackedStockCardProps) {
	const saldo = product.saldo ?? 0;
	const { entradas, saidas } = product.movimentacao ?? { entradas: 0, saidas: 0 };
	const loteAtivo = product.loteAtivo;
	const variants = product.variantesRastreadas;

	return (
		<div className="group bg-card border-border hover:border-primary/40 flex w-full flex-col gap-3 rounded-xl border px-3 py-3 shadow-2xs transition-colors duration-200 sm:flex-row sm:items-center">
			<ProductIdentity product={product} />

			{/* Métricas operacionais */}
			<div className="flex grow flex-col gap-2">
				<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
					<div className="flex flex-col gap-1">
						<MetricLabel>Saldo</MetricLabel>
						<span className={cn("inline-flex w-fit items-center gap-1 rounded-md px-2 py-0.5 text-sm font-bold tabular-nums", getSaldoTone(saldo))}>
							<Package className="h-3.5 w-3.5 min-h-3.5 min-w-3.5" />
							{formatDecimalPlaces(saldo)} {product.unidade}
						</span>
					</div>

					<Metric label="Preço unit." icon={<Tag className="h-3.5 w-3.5" />}>
						{product.precoVenda ? formatToMoney(product.precoVenda) : "—"}
					</Metric>

					{canViewCosts ? (
						<Metric label="Custo unit." icon={<BadgeDollarSign className="h-3.5 w-3.5" />} muted>
							{product.precoCusto ? formatToMoney(product.precoCusto) : "—"}
						</Metric>
					) : null}

					<Metric label="Entradas" icon={<ArrowUpRight className="h-3.5 w-3.5 text-green-600" />} tone={entradas > 0 ? "text-green-600" : undefined}>
						{entradas > 0 ? `+${formatDecimalPlaces(entradas)}` : "0"}
					</Metric>

					<Metric label="Saídas" icon={<ArrowDownRight className="h-3.5 w-3.5 text-red-600" />} tone={saidas > 0 ? "text-red-600" : undefined}>
						{saidas > 0 ? `-${formatDecimalPlaces(saidas)}` : "0"}
					</Metric>

					<div className="flex flex-col gap-1">
						<MetricLabel>Lote ativo</MetricLabel>
						{loteAtivo ? (
							<div className="flex flex-wrap items-center gap-1.5">
								<span className="inline-flex items-center gap-1 text-sm font-bold tracking-tight tabular-nums">
									<Layers className="h-3.5 w-3.5 min-h-3.5 min-w-3.5 text-muted-foreground" />
									{loteAtivo.codigoLote ?? "s/ código"}
									<span className="text-muted-foreground font-medium">
										· {formatDecimalPlaces(loteAtivo.quantidadeAtual)}/{formatDecimalPlaces(loteAtivo.quantidadeInicial)}
									</span>
								</span>
								<ValidityChip diasAteValidade={loteAtivo.diasAteValidade} dataValidade={loteAtivo.dataValidade} />
								{product.lotesAtivosCount > 1 ? (
									<span className="bg-muted text-muted-foreground rounded-full px-1.5 py-0.5 text-[0.65rem] font-bold">+{product.lotesAtivosCount - 1}</span>
								) : null}
							</div>
						) : (
							<span className="text-muted-foreground text-xs font-medium">Sem lote ativo</span>
						)}
					</div>
				</div>

				{/* Produto com grade: o saldo acima é a soma; cada variante rastreada mostra o seu. */}
				{variants.length > 0 ? (
					<div className="flex flex-wrap items-center gap-1.5">
						{variants.slice(0, VARIANT_CHIPS_LIMIT).map((variant) => (
							<span
								key={variant.id}
								className="bg-muted text-foreground/80 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[0.65rem] font-semibold tabular-nums"
							>
								{variant.nome}
								<span className={cn("font-bold", (variant.quantidade ?? 0) <= 0 && "text-red-600")}>{formatDecimalPlaces(variant.quantidade ?? 0)}</span>
							</span>
						))}
						{variants.length > VARIANT_CHIPS_LIMIT ? (
							<span className="text-muted-foreground text-[0.65rem] font-bold">+{variants.length - VARIANT_CHIPS_LIMIT} variantes</span>
						) : null}
					</div>
				) : null}
			</div>

			{/* Ações: no celular as secundárias recolhem num menu. */}
			<ActionToolbar className="justify-end self-end sm:self-center">
				{moveHref ? (
					<ActionToolbar.Action icon={ArrowLeftRight} asChild>
						<Link href={moveHref}>MOVIMENTAR</Link>
					</ActionToolbar.Action>
				) : null}
				{onRecount ? (
					<ActionToolbar.Action icon={ClipboardList} onClick={onRecount}>
						RECONTAR
					</ActionToolbar.Action>
				) : null}
				<ActionToolbar.Action icon={Info} asChild>
					<Link href={appRoutes.catalog.product(product.id)}>DETALHES</Link>
				</ActionToolbar.Action>
			</ActionToolbar>
		</div>
	);
}

type UntrackedStockCardProps = {
	product: StockProduct;
	// Ausente = membro sem `produtos.editar`: não pode ativar o rastreamento.
	onEnableTracking?: () => void;
	canViewCosts: boolean;
};
// Sem rastreamento não há saldo, movimento nem lote a afirmar: o card diz isso em vez de mostrar zeros.
function UntrackedStockCard({ product, onEnableTracking, canViewCosts }: UntrackedStockCardProps) {
	// Com variantes, o rastreamento é decidido variante por variante no cadastro.
	const hasVariants = product.variantesAtivasCount > 0;

	return (
		<div className="bg-muted/30 border-border flex w-full flex-col gap-3 rounded-xl border border-dashed px-3 py-3 transition-colors duration-200 hover:border-primary/40 sm:flex-row sm:items-center">
			<ProductIdentity product={product} muted />

			<div className="flex grow flex-wrap items-center gap-x-6 gap-y-3">
				<div className="flex flex-col gap-1">
					<MetricLabel>Estoque</MetricLabel>
					<span className="bg-muted text-muted-foreground inline-flex w-fit items-center gap-1 rounded-md px-2 py-0.5 text-xs font-bold">
						<EyeOff className="h-3.5 w-3.5 min-h-3.5 min-w-3.5" />
						SEM RASTREAMENTO
					</span>
				</div>

				<Metric label="Preço unit." icon={<Tag className="h-3.5 w-3.5" />} muted>
					{product.precoVenda ? formatToMoney(product.precoVenda) : "—"}
				</Metric>

				{canViewCosts ? (
					<Metric label="Custo unit." icon={<BadgeDollarSign className="h-3.5 w-3.5" />} muted>
						{product.precoCusto ? formatToMoney(product.precoCusto) : "—"}
					</Metric>
				) : null}

				<p className="text-muted-foreground max-w-xs text-xs">
					{hasVariants
						? "Este produto tem variantes: ative o rastreamento de cada uma no cadastro para acompanhar saldos."
						: "Saldo, movimentações e lotes passam a aparecer aqui depois que o rastreamento é ativado."}
				</p>
			</div>

			<div className="flex shrink-0 flex-wrap items-center justify-end gap-1 self-end sm:self-center">
				{onEnableTracking && !hasVariants ? (
					<Button variant="outline" size="sm" onClick={onEnableTracking}>
						<Radar className="h-3.5 w-3.5 min-h-3.5 min-w-3.5" />
						ATIVAR RASTREAMENTO
					</Button>
				) : null}
				<Button variant="ghost" size="sm" asChild>
					<Link href={appRoutes.catalog.product(product.id)}>
						<Info className="h-3.5 w-3.5 min-h-3.5 min-w-3.5" />
						{onEnableTracking && hasVariants ? "ATIVAR NO CADASTRO" : "DETALHES"}
					</Link>
				</Button>
			</div>
		</div>
	);
}

function MetricLabel({ children }: { children: React.ReactNode }) {
	return <span className="text-muted-foreground text-[0.6rem] font-semibold uppercase tracking-wide">{children}</span>;
}

function Metric({
	label,
	icon,
	tone,
	muted,
	children,
}: {
	label: string;
	icon: React.ReactNode;
	tone?: string;
	muted?: boolean;
	children: React.ReactNode;
}) {
	return (
		<div className="flex flex-col gap-1">
			<MetricLabel>{label}</MetricLabel>
			<span className={cn("inline-flex items-center gap-1 text-sm font-bold tracking-tight tabular-nums", muted && "text-muted-foreground", tone)}>
				{icon}
				{children}
			</span>
		</div>
	);
}

function ValidityChip({ diasAteValidade, dataValidade }: { diasAteValidade: number | null; dataValidade: Date | string | null }) {
	if (diasAteValidade == null) {
		return <span className="bg-muted text-muted-foreground rounded-full px-1.5 py-0.5 text-[0.65rem] font-semibold">sem validade</span>;
	}
	const tone =
		diasAteValidade <= 7
			? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
			: diasAteValidade <= 30
				? "bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-300"
				: "bg-muted text-muted-foreground";
	return (
		<span className={cn("inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[0.65rem] font-semibold", tone)}>
			<CalendarClock className="h-3 w-3 min-h-3 min-w-3" />
			{diasAteValidade <= 0 ? "vencido" : `vence em ${diasAteValidade}d`}
			<span className="opacity-70">· {dataValidade ? formatDateAsLocale(dataValidade, false) : ""}</span>
		</span>
	);
}

function StockCardSkeleton() {
	return (
		<div className="bg-card border-border flex w-full items-center gap-3 rounded-xl border px-3 py-3 shadow-2xs">
			<Skeleton className="h-14 w-14 min-h-14 min-w-14 rounded-lg" />
			<div className="flex grow flex-col gap-2">
				<Skeleton className="h-4 w-48" />
				<div className="flex flex-wrap gap-4">
					<Skeleton className="h-8 w-24" />
					<Skeleton className="h-8 w-20" />
					<Skeleton className="h-8 w-20" />
					<Skeleton className="h-8 w-40" />
				</div>
			</div>
		</div>
	);
}
