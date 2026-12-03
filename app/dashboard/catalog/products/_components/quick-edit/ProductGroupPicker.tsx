"use client";

import { GroupOptionsList } from "@/components/Inputs/SelectProductGroup";
import { buttonVariants } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useMediaQuery } from "@/lib/hooks/use-media-query";
import type { TCatalogOrigin } from "@/lib/products/catalog-sync-owner";
import { useProductGroups } from "@/lib/queries/products";
import { cn } from "@/lib/utils";
import type { QueryKey } from "@tanstack/react-query";
import { ChevronDown, Diamond, Loader2, Plus } from "lucide-react";
import { useState } from "react";
import { CatalogLockNotice } from "./CatalogLockNotice";
import { useProductQuickEdit } from "./use-product-quick-edit";

type ProductGroupPickerProps = {
	product: { id: string; nome: string; grupo: string; catalogoOrigem: TCatalogOrigin | null };
	// Ausente = membro sem `produtos.editar`: o grupo é só texto.
	queryKey?: QueryKey;
};

const ICON_CLASS = "w-3 min-w-3 h-3 min-h-3";
// Mesmo tamanho e forma dos botões da linha de ações (`Button variant="ghost" size="sm"`).
const CONTROL_CLASS = cn(buttonVariants({ variant: "ghost", size: "sm" }), "gap-1.5 max-w-56");
const LABEL_CLASS = "min-w-0 truncate uppercase";

/**
 * Grupo do produto na linha de ações, como um botão fantasma com o próprio valor. Escolher salva na
 * hora; digitar um nome inédito cria o grupo, com a mesma lista (e a mesma proteção contra
 * duplicados) do cadastro.
 */
export function ProductGroupPicker({ product, queryKey }: ProductGroupPickerProps) {
	if (!queryKey) {
		if (!product.grupo) return null;
		return (
			<span className={cn(buttonVariants({ variant: "none", size: "sm" }), "max-w-56 cursor-default gap-1.5")} title={product.grupo}>
				<Diamond className={ICON_CLASS} />
				<span className={LABEL_CLASS}>{product.grupo}</span>
			</span>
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
		title: product.grupo || undefined,
		className: cn(CONTROL_CLASS, "disabled:cursor-progress disabled:opacity-70"),
	};
	const face = (
		<>
			{isPending ? (
				<Loader2 className={cn(ICON_CLASS, "animate-spin")} />
			) : product.grupo ? (
				<Diamond className={ICON_CLASS} />
			) : (
				<Plus className={ICON_CLASS} />
			)}
			{product.grupo ? <span className={LABEL_CLASS}>{product.grupo}</span> : <span className="text-muted-foreground">DEFINIR GRUPO</span>}
			{locked ? null : <ChevronDown className={cn(ICON_CLASS, "opacity-60")} />}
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
