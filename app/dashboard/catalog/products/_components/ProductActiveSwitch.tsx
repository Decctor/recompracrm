"use client";

import type { TGetProductsOutputDefault } from "@/app/api/products/route";
import { Switch } from "@/components/ui/switch";
import { getErrorMessage } from "@/lib/errors";
import { updateProductActivation } from "@/lib/mutations/products";
import { cn } from "@/lib/utils";
import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { toast } from "sonner";

type TProductsPage = TGetProductsOutputDefault;

/**
 * Ativar/inativar direto na listagem. A troca aparece na hora (otimista) e volta sozinha se a rota
 * recusar. Sem confirmação: inativar tira o produto de todos os canais, mas é reversível no mesmo
 * clique, e o toast oferece DESFAZER para o clique errado.
 *
 * A listagem não é refeita depois da troca: com o filtro "somente ativos", o produto inativado
 * sumiria debaixo do cursor. Ele fica na página com o novo estado até a próxima busca.
 */
export function ProductActiveSwitch({
	productId,
	productName,
	ativo,
	queryKey,
}: {
	productId: string;
	productName: string;
	ativo: boolean;
	queryKey: QueryKey;
}) {
	const id = useId();
	const queryClient = useQueryClient();

	const setCachedActive = (nextAtivo: boolean) =>
		queryClient.setQueryData<TProductsPage>(queryKey, (page) =>
			page ? { ...page, products: page.products.map((product) => (product.id === productId ? { ...product, ativo: nextAtivo } : product)) } : page,
		);

	const { mutate, isPending } = useMutation({
		mutationKey: ["update-product-activation", productId],
		mutationFn: updateProductActivation,
		onMutate: async (variables) => {
			await queryClient.cancelQueries({ queryKey });
			setCachedActive(variables.ativo);
		},
		onError: (error, variables) => {
			setCachedActive(!variables.ativo);
			toast.error(getErrorMessage(error));
		},
		onSuccess: (_data, variables) => {
			toast.success(variables.ativo ? `"${productName}" ativado.` : `"${productName}" inativado: fora de todos os canais de venda.`, {
				id: `product-activation-${productId}`,
				action: { label: "DESFAZER", onClick: () => mutate({ productId, ativo: !variables.ativo }) },
			});
		},
		onSettled: async () => {
			// Telas que mostram o produto por outro caminho: o detalhe e a grade de canais.
			await queryClient.invalidateQueries({ queryKey: ["product-by-id", productId] });
			await queryClient.invalidateQueries({ queryKey: ["sales-channel-matrix"] });
		},
	});

	return (
		<label
			htmlFor={id}
			className={cn(
				"flex h-8 cursor-pointer select-none items-center gap-2 rounded-4xl px-3 text-sm font-medium transition-colors hover:bg-muted dark:hover:bg-muted/50",
				isPending && "cursor-progress",
			)}
			title={ativo ? "Inativar: o produto sai de todos os canais de venda" : "Ativar: o produto volta aos canais de venda"}
		>
			<Switch id={id} checked={ativo} disabled={isPending} onCheckedChange={(checked) => mutate({ productId, ativo: checked })} />
			<span className={cn(ativo ? "text-foreground" : "text-muted-foreground")}>ATIVO</span>
		</label>
	);
}
