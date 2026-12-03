"use client";

import type { TQuickEditProductInput } from "@/app/api/products/quick-edit/route";
import type { TGetProductsOutputDefault } from "@/app/api/products/route";
import { getErrorMessage } from "@/lib/errors";
import { quickEditProduct } from "@/lib/mutations/products";
import { type QueryKey, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

type TProductsPage = TGetProductsOutputDefault;
type TQuickEditChanges = TQuickEditProductInput["changes"];

function describeChange(productName: string, changes: TQuickEditChanges) {
	if (changes.ativo === false) return `«${productName}» inativado: fora de todos os canais de venda.`;
	if (changes.ativo === true) return `«${productName}» ativado.`;
	if (changes.grupo) return `«${productName}» agora está em ${changes.grupo}.`;
	return `«${productName}» saiu do grupo.`;
}

/**
 * Edição rápida de um produto direto no card da listagem (situação e grupo). A troca aparece na hora
 * (otimista) e volta sozinha se a rota recusar; o toast oferece DESFAZER para o clique errado.
 *
 * A listagem não é refeita depois da troca: com o filtro "somente ativos" ou por grupo, o produto
 * alterado sumiria debaixo do cursor. Ele fica na página com o novo estado até a próxima busca.
 */
export function useProductQuickEdit({ productId, productName, queryKey }: { productId: string; productName: string; queryKey: QueryKey }) {
	const queryClient = useQueryClient();

	const patchCached = (changes: TQuickEditChanges) =>
		queryClient.setQueryData<TProductsPage>(queryKey, (page) =>
			page ? { ...page, products: page.products.map((product) => (product.id === productId ? { ...product, ...changes } : product)) } : page,
		);

	const { mutate, isPending, variables } = useMutation({
		mutationKey: ["quick-edit-product", productId],
		mutationFn: quickEditProduct,
		onMutate: async ({ changes }) => {
			await queryClient.cancelQueries({ queryKey });
			const previous = queryClient.getQueryData<TProductsPage>(queryKey)?.products.find((product) => product.id === productId);
			const rollback: TQuickEditChanges | null = previous
				? {
						...(changes.ativo !== undefined ? { ativo: previous.ativo } : {}),
						...(changes.grupo !== undefined ? { grupo: previous.grupo } : {}),
					}
				: null;
			patchCached(changes);
			return { rollback };
		},
		onError: (error, _variables, context) => {
			if (context?.rollback) patchCached(context.rollback);
			toast.error(getErrorMessage(error));
		},
		onSuccess: ({ data }, { changes }, context) => {
			// O servidor apara o grupo; a cache fica com o que foi gravado.
			patchCached({
				...(changes.ativo !== undefined ? { ativo: data.ativo } : {}),
				...(changes.grupo !== undefined ? { grupo: data.grupo } : {}),
			});
			const rollback = context?.rollback;
			toast.success(describeChange(productName, { ...changes, grupo: changes.grupo !== undefined ? data.grupo : undefined }), {
				id: `product-quick-edit-${productId}`,
				action: rollback ? { label: "DESFAZER", onClick: () => mutate({ productId, changes: rollback }) } : undefined,
			});
		},
		onSettled: async (_data, _error, { changes }) => {
			// Telas que mostram o produto por outro caminho: o detalhe e a grade de canais.
			await queryClient.invalidateQueries({ queryKey: ["product-by-id", productId] });
			await queryClient.invalidateQueries({ queryKey: ["sales-channel-matrix"] });
			// Um grupo novo (ou o último produto saindo de um) muda a lista do seletor e do filtro.
			if (changes.grupo !== undefined) await queryClient.invalidateQueries({ queryKey: ["product-groups"] });
		},
	});

	return {
		save: (changes: TQuickEditChanges) => mutate({ productId, changes }),
		isPending,
		pendingField: isPending ? (variables?.changes.ativo !== undefined ? "ativo" : "grupo") : null,
	};
}
