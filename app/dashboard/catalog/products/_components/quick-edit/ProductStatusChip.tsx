"use client";

import { Chip } from "@/components/ui/chip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { TCatalogOrigin } from "@/lib/products/catalog-sync-owner";
import { cn } from "@/lib/utils";
import type { QueryKey } from "@tanstack/react-query";
import { ChevronDown, CircleCheck, CircleOff, Loader2 } from "lucide-react";
import { useState } from "react";
import { CatalogLockNotice } from "./CatalogLockNotice";
import { useProductQuickEdit } from "./use-product-quick-edit";

type ProductStatusChipProps = {
	product: { id: string; nome: string; ativo: boolean; catalogoOrigem: TCatalogOrigin | null };
	// Ausente = membro sem `produtos.editar`: o chip só informa.
	queryKey?: QueryKey;
};

/**
 * Situação do produto, ao lado do nome. Ativo é o caso comum e fica quieto (contorno e um ponto
 * verde); inativo pesa mais (fundo e ícone). Clicar abre uma única ação, com a consequência escrita:
 * inativar tira o produto de todos os canais, e isso precisa estar à vista antes do clique.
 */
export function ProductStatusChip({ product, queryKey }: ProductStatusChipProps) {
	if (!queryKey) return <StatusChipFace ativo={product.ativo} />;
	return <EditableProductStatusChip product={product} queryKey={queryKey} />;
}

function EditableProductStatusChip({ product, queryKey }: { product: ProductStatusChipProps["product"]; queryKey: QueryKey }) {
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
				render={
					<button
						type="button"
						className="rounded-full outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-progress disabled:opacity-70"
					/>
				}
			>
				<StatusChipFace ativo={product.ativo} interactive={!locked} isPending={isPending} />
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

function StatusChipFace({ ativo, interactive = false, isPending = false }: { ativo: boolean; interactive?: boolean; isPending?: boolean }) {
	return (
		<Chip.Root
			variant={ativo ? "outline" : "muted"}
			size="xs"
			shape="pill"
			className={cn(
				"transition-colors",
				ativo ? "text-foreground/75" : "text-foreground/70",
				interactive && (ativo ? "hover:bg-muted/60" : "hover:bg-muted-foreground/15"),
			)}
		>
			<Chip.Icon>
				{isPending ? (
					<Loader2 className="animate-spin" />
				) : ativo ? (
					<span aria-hidden className="mx-[3px] size-1.5 rounded-full bg-success" />
				) : (
					<CircleOff />
				)}
			</Chip.Icon>
			<Chip.Label>{ativo ? "ATIVO" : "INATIVO"}</Chip.Label>
			{interactive ? (
				<Chip.Icon>
					<ChevronDown className="opacity-60" />
				</Chip.Icon>
			) : null}
		</Chip.Root>
	);
}
