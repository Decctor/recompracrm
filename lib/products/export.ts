"use client";
import type { TGetProductsExportOutput, TProductExportEntry } from "@/app/api/products/export/route";
import { usePaginatedExport } from "@/lib/exportations/use-paginated-export";
import { buildProductExportSheets } from "@/lib/products/export-sheets";
import { buildProductsSearchParams } from "@/lib/products/search-params";
import type { TProductExportScopeEnum } from "@/schemas/enums";
import axios from "axios";
import { useCallback } from "react";

type UseProductsExportParams = {
	scope: TProductExportScopeEnum;
	/** Filtros da aba de origem, sem página (a de estoque inclui os próprios). */
	params: object;
	/** Campos escolhidos, na ordem do catálogo. */
	fieldKeys: string[];
};

export function useProductsExport({ scope, params, fieldKeys }: UseProductsExportParams) {
	const fetchPage = useCallback(
		async (page: number) => {
			const query = buildProductsSearchParams({ ...params, page, scope, fields: fieldKeys });
			const { data } = await axios.get<TGetProductsExportOutput>(`/api/products/export?${query.toString()}`);
			return data.data;
		},
		[params, scope, fieldKeys],
	);
	const toSheets = useCallback((products: TProductExportEntry[]) => buildProductExportSheets({ products, fieldKeys, scope }), [fieldKeys, scope]);
	return usePaginatedExport<TProductExportEntry>({
		fetchPage,
		sheetName: scope === "ESTOQUE" ? "Estoque" : "Produtos",
		toSheets,
		fileNamePrefix: scope === "ESTOQUE" ? "estoque" : "produtos",
		errorMessage: "Falha ao exportar produtos.",
	});
}
