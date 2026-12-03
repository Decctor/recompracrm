"use client";

import { buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TCatalogOrigin } from "@/lib/products/catalog-sync-owner";
import { cn } from "@/lib/utils";
import type { QueryKey } from "@tanstack/react-query";
import { ChevronDown, CircleCheck, CircleOff, Loader2 } from "lucide-react";
import { useState } from "react";
import { CatalogLockNotice } from "./CatalogLockNotice";
import { useProductQuickEdit } from "./use-product-quick-edit";

type ProductStatusButtonProps = {
	product: { id: string; nome: string; ativo: boolean; catalogoOrigem: TCatalogOrigin | null };
	// Ausente = membro sem `produtos.editar`: a situação só informa.
	queryKey?: QueryKey;
};

const ICON_CLASS = "w-3 min-w-3 h-3 min-h-3";

// Mesmo tamanho dos botões da linha de ações (`Button size="sm"`), com a cor da situação: fundo claro
// e texto forte. Ativo é verde; inativo é neutro — produto inativo é uma escolha da loja, não um erro.
function statusClassName(ativo: boolean, interactive: boolean) {
	return cn(
		buttonVariants({ variant: "none", size: "sm" }),
		"gap-1.5",
		ativo ? "bg-success-surface text-success-surface-foreground" : "bg-muted text-foreground",
		interactive ? (ativo ? "hover:bg-success-surface/70" : "hover:bg-muted/70") : "cursor-default",
	);
}

/**
 * Situação do produto na linha de ações. Clicar abre uma única ação, com a consequência escrita:
 * inativar tira o produto de todos os canais, e isso precisa estar à vista antes do clique.
 */
export function ProductStatusButton({ product, queryKey }: ProductStatusButtonProps) {
	if (!queryKey) {
		return (
			<span className={statusClassName(product.ativo, false)}>
				<StatusFace ativo={product.ativo} />
			</span>
		);
	}
	return <EditableProductStatusButton product={product} queryKey={queryKey} />;
}

function EditableProductStatusButton({ product, queryKey }: { product: ProductStatusButtonProps["product"]; queryKey: QueryKey }) {
	const [open, setOpen] = useState(false);
	const { save, pendingField } = useProductQuickEdit({ productId: product.id, productName: product.nome, queryKey });
	const isPending = pendingField === "ativo";
	const locked = product.catalogoOrigem;
	const situation = product.ativo ? "ativo" : "inativo";

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger
				disabled={isPending}
				aria-label={locked ? `Situação: ${situation}. Gerenciada pela integração` : `Situação: ${situation}. Alterar`}
				render={<button type="button" className={cn(statusClassName(product.ativo, true), "disabled:cursor-progress disabled:opacity-70")} />}
			>
				<StatusFace ativo={product.ativo} isPending={isPending} withChevron={!locked} />
			</PopoverTrigger>
			<PopoverContent align="start" className="w-72 gap-0 p-1.5">
				{locked ? (
					<div className="p-1.5">
						<CatalogLockNotice origin={locked} />
					</div>
				) : (
					<button
						type="button"
						onClick={() => {
							setOpen(false);
							save({ ativo: !product.ativo });
						}}
						className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left outline-none transition-colors hover:bg-muted focus-visible:bg-muted"
					>
						{product.ativo ? (
							<CircleOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
						) : (
							<CircleCheck className="mt-0.5 size-4 shrink-0 text-success" />
						)}
						<span className="flex flex-col gap-0.5">
							<span className="text-sm font-medium">{product.ativo ? "Inativar produto" : "Ativar produto"}</span>
							<span className="text-xs text-muted-foreground">
								{product.ativo ? "Sai do PDV, das comandas, da loja e do iFood." : "Volta aos canais conforme a disponibilidade de cada um."}
							</span>
						</span>
					</button>
				)}
			</PopoverContent>
		</Popover>
	);
}

function StatusFace({ ativo, isPending = false, withChevron = false }: { ativo: boolean; isPending?: boolean; withChevron?: boolean }) {
	return (
		<>
			{isPending ? (
				<Loader2 className={cn(ICON_CLASS, "animate-spin")} />
			) : ativo ? (
				<CircleCheck className={ICON_CLASS} />
			) : (
				<CircleOff className={ICON_CLASS} />
			)}
			{ativo ? "ATIVO" : "INATIVO"}
			{withChevron ? <ChevronDown className={cn(ICON_CLASS, "opacity-60")} /> : null}
		</>
	);
}
