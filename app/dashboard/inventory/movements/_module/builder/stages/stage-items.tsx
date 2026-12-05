"use client";

import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorMessage } from "@/lib/errors";
import { appRoutes } from "@/lib/navigation/routes";
import { useStockMovementItems } from "@/lib/queries/stock-movements";
import type { TStockMovementItem } from "@/lib/stock/movement-items";
import { stockEntityKey } from "@/lib/stock/stock-entity-key";
import { cn } from "@/lib/utils";
import { ArrowDownToLine, ArrowUpFromLine, Check, Loader2, PackageSearch, Repeat2, Search } from "lucide-react";
import Link from "next/link";
import { formatLineQuantity } from "../helpers/lines";
import { getStockEntityOptions, useMovement } from "../components/movement-provider";
import { ChoicePill, formatDateTimeShort, ItemThumb, Segmented } from "../components/movement-ui";

export default function StageItems() {
	const { direction, setDirection, suggestions, addEntities, lines } = useMovement();
	const { items, itemsMatched, grupos, params, updateParams, isLoading, isError, error, hasNextPage, fetchNextPage, isFetchingNextPage } =
		useStockMovementItems();
	const browsing = !params.search.trim() && !params.group;
	const frequentes = suggestions?.frequentes ?? [];
	const ultima = suggestions?.ultima ?? null;

	return (
		<section className="flex flex-col gap-5">
			<div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
				<div className="flex flex-col gap-1">
					<h2 className="text-[22px] font-extrabold tracking-tight">{direction === "SAIDA" ? "O que saiu do estoque?" : "O que entrou no estoque?"}</h2>
					<p className="text-sm text-muted-foreground">Toque nos itens para selecionar. Quantidades e motivo vêm na próxima etapa.</p>
				</div>
				<Segmented
					ariaLabel="Direção da movimentação"
					size="lg"
					value={direction}
					onChange={setDirection}
					options={[
						{ value: "SAIDA", label: "Saída", icon: ArrowUpFromLine, tone: "warning" },
						{ value: "ENTRADA", label: "Entrada", icon: ArrowDownToLine, tone: "success" },
					]}
				/>
			</div>

			<div className="flex flex-col gap-3">
				<label className="flex h-[52px] w-full items-center gap-2.5 rounded-full border border-border bg-muted/60 px-4 text-muted-foreground focus-within:ring-[3px] focus-within:ring-ring/50 lg:max-w-md">
					<Search className="h-[18px] w-[18px] shrink-0" />
					<span className="sr-only">Pesquisar item</span>
					<input
						value={params.search}
						onChange={(event) => updateParams({ search: event.target.value })}
						placeholder="Pesquisar por nome ou código..."
						className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-muted-foreground"
					/>
				</label>
				{grupos.length > 1 ? (
					<div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
						<ChoicePill size="sm" selected={!params.group} onClick={() => updateParams({ group: null })}>
							Todos
						</ChoicePill>
						{grupos.map((grupo) => (
							<ChoicePill
								key={grupo}
								size="sm"
								selected={params.group === grupo}
								onClick={() => updateParams({ group: params.group === grupo ? null : grupo })}
							>
								{grupo}
							</ChoicePill>
						))}
					</div>
				) : null}
			</div>

			{browsing && ultima && ultima.itens.length > 0 ? (
				<button
					type="button"
					onClick={() => addEntities(ultima.itens.map((entry) => ({ item: entry.item, productVariantId: entry.produtoVarianteId })))}
					className="flex min-h-14 items-center gap-3 rounded-2xl border border-dashed border-border px-4 py-3 text-left transition-colors hover:bg-muted/40"
				>
					<span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
						<Repeat2 className="h-5 w-5" />
					</span>
					<span className="flex min-w-0 flex-col">
						<span className="text-sm font-bold">Repetir última {direction === "SAIDA" ? "saída" : "entrada"}</span>
						<span className="truncate text-[0.8rem] text-muted-foreground">
							{ultima.itens.length} {ultima.itens.length === 1 ? "item" : "itens"} · {formatDateTimeShort(new Date(ultima.dataMovimentacao))}
						</span>
					</span>
				</button>
			) : null}

			{browsing && frequentes.length > 0 ? (
				<ItemsSection title="Frequentes">
					{frequentes.map((item) => (
						<ItemTile key={item.id} item={item} />
					))}
				</ItemsSection>
			) : null}

			{isError ? <p className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{getErrorMessage(error)}</p> : null}

			<ItemsSection title={browsing ? "Todos os itens" : `${itemsMatched} ${itemsMatched === 1 ? "item encontrado" : "itens encontrados"}`}>
				{isLoading
					? ["a", "b", "c", "d", "e", "f"].map((key) => <Skeleton key={key} className="h-[148px] rounded-2xl" />)
					: items.map((item) => <ItemTile key={item.id} item={item} />)}
			</ItemsSection>

			{!isLoading && !isError && items.length === 0 ? (
				<div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border px-6 py-10 text-center">
					<PackageSearch className="h-8 w-8 text-muted-foreground" />
					{browsing ? (
						<>
							<p className="text-base font-bold">Nenhum item com estoque rastreado</p>
							<p className="max-w-md text-sm text-muted-foreground">
								Movimentações valem para produtos com rastreamento de estoque. Ative o rastreamento no Estoque para começar.
							</p>
							<Button asChild variant="outline" className="mt-2 rounded-full">
								<Link href={appRoutes.inventory.root()}>IR PARA O ESTOQUE</Link>
							</Button>
						</>
					) : (
						<p className="text-sm text-muted-foreground">Nenhum item rastreado encontrado para a busca.</p>
					)}
				</div>
			) : null}

			{hasNextPage ? (
				<Button
					type="button"
					variant="outline"
					className="h-12 self-center rounded-full px-6"
					onClick={() => fetchNextPage()}
					disabled={isFetchingNextPage}
				>
					{isFetchingNextPage ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
					VER MAIS ITENS
				</Button>
			) : null}

			<VariantPicker />
			<span className="sr-only" aria-live="polite">
				{lines.length} {lines.length === 1 ? "item selecionado" : "itens selecionados"}
			</span>
		</section>
	);
}

function ItemsSection({ title, children }: { title: string; children: React.ReactNode }) {
	return (
		<div className="flex flex-col gap-2.5">
			<h3 className="text-label text-muted-foreground">{title}</h3>
			<div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">{children}</div>
		</div>
	);
}

function ItemTile({ item }: { item: TStockMovementItem }) {
	const { lines, toggleEntity, setPickerItem } = useMovement();
	const options = getStockEntityOptions(item);
	const single = options.length === 1 ? options[0] : null;
	const selectedCount = lines.filter((line) => line.productId === item.id).length;
	const selected = selectedCount > 0;

	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={() => (single ? toggleEntity(item, single.productVariantId) : setPickerItem(item))}
			className={cn(
				"relative flex min-w-0 flex-col gap-3 rounded-2xl border bg-card p-3 text-left transition-shadow focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
				selected ? "border-primary ring-[3px] ring-primary" : "border-border shadow-sm hover:shadow-md",
			)}
		>
			<ItemThumb name={item.nome} imageUrl={item.imagemCapaUrl} size="lg" />
			<span className="flex min-w-0 flex-col gap-0.5">
				<span className="line-clamp-2 text-[0.95rem] font-bold leading-snug tracking-tight">{item.nome}</span>
				<span className="text-numeric text-[0.8rem] text-muted-foreground">
					{single ? formatLineQuantity(single.quantidade, item.unidade) : `${options.length} saldos · variações`}
				</span>
			</span>
			{selected ? (
				<span className="absolute top-3 right-3 flex h-8 min-w-8 items-center justify-center rounded-full bg-primary px-2 text-sm font-bold text-primary-foreground shadow-sm">
					{single ? <Check className="h-4 w-4" /> : selectedCount}
				</span>
			) : null}
		</button>
	);
}

/** Folha de baixo para marcar os saldos (produto e variantes) de um item com variações. */
function VariantPicker() {
	const { pickerItem, setPickerItem, isSelected, toggleEntity } = useMovement();
	const options = pickerItem ? getStockEntityOptions(pickerItem) : [];

	return (
		<Drawer open={!!pickerItem} onOpenChange={(open) => (!open ? setPickerItem(null) : null)}>
			<DrawerContent className="max-h-[85dvh]">
				<div className="mx-auto flex w-full max-w-lg flex-col gap-3 overflow-y-auto px-4 pt-4 pb-6">
					<div className="flex flex-col gap-0.5">
						<DrawerTitle className="text-lg font-extrabold tracking-tight">{pickerItem?.nome}</DrawerTitle>
						<DrawerDescription>Marque os saldos que vão movimentar.</DrawerDescription>
					</div>
					<ul className="flex flex-col gap-2">
						{pickerItem
							? options.map((option) => {
									const checked = isSelected(stockEntityKey({ productId: pickerItem.id, productVariantId: option.productVariantId }));
									return (
										<li key={option.productVariantId ?? "own"}>
											<button
												type="button"
												role="checkbox"
												aria-checked={checked}
												onClick={() => toggleEntity(pickerItem, option.productVariantId)}
												className={cn(
													"flex min-h-14 w-full items-center gap-3 rounded-xl border px-4 py-2 text-left transition-colors",
													checked ? "border-primary bg-primary/5" : "border-border hover:bg-muted/40",
												)}
											>
												<span
													className={cn(
														"flex h-6 w-6 shrink-0 items-center justify-center rounded-md border",
														checked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40",
													)}
												>
													{checked ? <Check className="h-4 w-4" /> : null}
												</span>
												<span className="min-w-0 flex-1 truncate text-sm font-semibold">
													{option.productVariantId ? option.nome : "Saldo do próprio produto"}
												</span>
												<span className="text-numeric shrink-0 text-sm text-muted-foreground">{formatLineQuantity(option.quantidade, pickerItem.unidade)}</span>
											</button>
										</li>
									);
								})
							: null}
					</ul>
					<Button type="button" className="h-12 rounded-full" onClick={() => setPickerItem(null)}>
						PRONTO
					</Button>
				</div>
			</DrawerContent>
		</Drawer>
	);
}
