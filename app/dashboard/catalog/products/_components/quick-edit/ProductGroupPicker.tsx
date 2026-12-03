"use client";

import { GroupOptionsList } from "@/components/Inputs/SelectProductGroup";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMediaQuery } from "@/lib/hooks/use-media-query";
import type { TCatalogOrigin } from "@/lib/products/catalog-sync-owner";
import { useProductGroups } from "@/lib/queries/products";
import { cn } from "@/lib/utils";
import type { QueryKey } from "@tanstack/react-query";
import { Diamond, Loader2, Plus } from "lucide-react";
import { useState } from "react";
import { CatalogLockNotice } from "./CatalogLockNotice";
import { useProductQuickEdit } from "./use-product-quick-edit";

type ProductGroupPickerProps = {
	product: { id: string; nome: string; grupo: string; catalogoOrigem: TCatalogOrigin | null };
	// Ausente = membro sem `produtos.editar`: o grupo é só texto.
	queryKey?: QueryKey;
};

const VALUE_CLASS = "py-0.5 text-left text-[0.65rem] font-medium italic text-foreground/80 break-words";

/**
 * Grupo do produto no card. O próprio valor é o gatilho: um sublinhado tracejado fraco diz que dá
 * para trocar sem pôr um botão a mais na linha. Escolher salva na hora; digitar um nome inédito
 * cria o grupo, com a mesma lista (e a mesma proteção contra duplicados) do cadastro.
 */
export function ProductGroupPicker({ product, queryKey }: ProductGroupPickerProps) {
	if (!queryKey) {
		if (!product.grupo) return null;
		return (
			<div className="flex min-w-0 items-center gap-1">
				<Diamond className="h-4 min-h-4 w-4 min-w-4" />
				<span className={VALUE_CLASS}>{product.grupo}</span>
			</div>
		);
	}
	// Travado e sem grupo: não há o que mostrar nem o que oferecer.
	if (product.catalogoOrigem && !product.grupo) return null;
	return <EditableProductGroupPicker product={product} queryKey={queryKey} />;
}

function EditableProductGroupPicker({ product, queryKey }: { product: ProductGroupPickerProps["product"]; queryKey: QueryKey }) {
	const isDesktop = useMediaQuery("(min-width: 768px)");
	const [open, setOpen] = useState(false);
	const [search, setSearch] = useState("");
	const { save, pendingField } = useProductQuickEdit({ productId: product.id, productName: product.nome, queryKey });
	const isPending = pendingField === "grupo";
	const locked = product.catalogoOrigem;

	function selectGroup(grupo: string) {
		setSearch("");
		setOpen(false);
		if (grupo.trim() === product.grupo) return;
		save({ grupo });
	}

	const triggerProps = {
		type: "button" as const,
		disabled: isPending,
		"aria-label": `Grupo: ${product.grupo || "sem grupo"}. ${locked ? "Gerenciado pela integração" : "Alterar"}`,
		className:
			"group/grupo flex min-w-0 items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-progress",
	};
	const face = (
		<>
			{isPending ? (
				<Loader2 className="h-4 min-h-4 w-4 min-w-4 animate-spin" />
			) : product.grupo ? (
				<Diamond className="h-4 min-h-4 w-4 min-w-4" />
			) : (
				<Plus className="h-3.5 min-h-3.5 w-3.5 min-w-3.5 text-muted-foreground" />
			)}
			{product.grupo ? (
				<span
					className={cn(
						VALUE_CLASS,
						!locked &&
							"underline decoration-foreground/25 decoration-dashed underline-offset-[3px] transition-colors group-hover/grupo:decoration-foreground/70",
					)}
				>
					{product.grupo}
				</span>
			) : (
				<span className="py-0.5 text-[0.65rem] font-medium italic text-muted-foreground transition-colors group-hover/grupo:text-foreground">
					definir grupo
				</span>
			)}
		</>
	);

	const content = locked ? (
		<div className="p-3">
			<CatalogLockNotice origin={locked} />
		</div>
	) : (
		<GroupOptions value={product.grupo} search={search} setSearch={setSearch} selectGroup={selectGroup} />
	);

	if (isDesktop || locked) {
		return (
			<Popover
				open={open}
				onOpenChange={(next) => {
					setOpen(next);
					if (!next) setSearch("");
				}}
			>
				<PopoverTrigger render={<button {...triggerProps} />}>{face}</PopoverTrigger>
				<PopoverContent align="start" className={cn("gap-0 p-0", locked ? "w-72" : "w-64")}>
					{content}
				</PopoverContent>
			</Popover>
		);
	}

	return (
		<Drawer
			open={open}
			onOpenChange={(next) => {
				setOpen(next);
				if (!next) setSearch("");
			}}
		>
			<DrawerTrigger asChild>
				<button {...triggerProps}>{face}</button>
			</DrawerTrigger>
			<DrawerContent className="max-h-[85dvh] overflow-hidden">
				<DrawerTitle className="px-4 pt-4 text-sm font-semibold tracking-tight">GRUPO DE {product.nome.toUpperCase()}</DrawerTitle>
				<div className="mt-3 border-t p-2">{content}</div>
			</DrawerContent>
		</Drawer>
	);
}

/** A lista só monta com o seletor aberto: os cards não buscam os grupos até alguém precisar deles. */
function GroupOptions(props: { value: string; search: string; setSearch: (search: string) => void; selectGroup: (grupo: string) => void }) {
	const { data: groups, isLoading } = useProductGroups();
	return <GroupOptionsList groups={groups ?? []} isLoading={isLoading} {...props} />;
}
