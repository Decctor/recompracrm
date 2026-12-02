import { resolveExportColumnWidth } from "@/lib/exportations/field-catalog";
import type { TPaginatedExportSheet } from "@/lib/exportations/use-paginated-export";
import { getProductExportField, type TProductExportEntry, type TProductExportField, type TProductExportVariant } from "@/lib/products/export-fields";
import type { TProductExportScopeEnum } from "@/schemas/enums";

const PRODUCT_IDENTITY_HEADERS = ["ID DO PRODUTO", "CÓDIGO DO PRODUTO", "PRODUTO"];
const VARIANT_IDENTITY_HEADERS = ["ID DA VARIANTE", "VARIANTE", "CÓDIGO DA VARIANTE"];

type TRow = Record<string, string | number | null>;

const productIdentity = (product: TProductExportEntry): TRow => ({
	"ID DO PRODUTO": product.id,
	"CÓDIGO DO PRODUTO": product.codigo,
	PRODUTO: product.nome,
});
const variantIdentity = (variant: TProductExportVariant | null): TRow => ({
	"ID DA VARIANTE": variant?.id ?? null,
	VARIANTE: variant?.nome ?? null,
	"CÓDIGO DA VARIANTE": variant?.codigo ?? null,
});

function variantValue(exportField: TProductExportField, variant: TProductExportVariant, product: TProductExportEntry) {
	if (exportField.variant === "inherit") return exportField.product(product);
	if (exportField.variant) return exportField.variant(variant, product);
	return null;
}

export type TProductExportSheet = TPaginatedExportSheet & { rows: TRow[] };

function sheet(name: string, headers: string[], rows: TRow[]): TProductExportSheet {
	return { name, rows, headers, columnWidths: headers.map(resolveExportColumnWidth) };
}

/**
 * Itens de estoque de um produto: as variantes ativas ou, sem nenhuma, o próprio produto. O saldo
 * de um produto com grade vive nas variantes; o próprio produto não vira linha.
 */
export function listProductExportSkus(product: TProductExportEntry): (TProductExportVariant | null)[] {
	const activeVariants = product.variantes.filter((variant) => variant.ativo !== false);
	return activeVariants.length > 0 ? activeVariants : [null];
}

/**
 * Planilha da exportação de produtos com os campos escolhidos, na ordem do catálogo. A aba
 * Produtos sai em "Produtos" + "Variantes"; a aba Estoque, em uma linha por SKU.
 */
export function buildProductExportSheets({
	products,
	fieldKeys,
	scope,
}: {
	products: TProductExportEntry[];
	fieldKeys: readonly string[];
	scope: TProductExportScopeEnum;
}): TProductExportSheet[] {
	const fields = fieldKeys.map(getProductExportField).filter((exportField): exportField is TProductExportField => !!exportField);

	if (scope === "ESTOQUE") {
		const headers = [...PRODUCT_IDENTITY_HEADERS, ...VARIANT_IDENTITY_HEADERS, ...fields.map((exportField) => exportField.label)];
		const rows = products.flatMap((product) =>
			listProductExportSkus(product).map((variant) => {
				const row: TRow = { ...productIdentity(product), ...variantIdentity(variant) };
				for (const exportField of fields) row[exportField.label] = variant ? variantValue(exportField, variant, product) : exportField.product(product);
				return row;
			}),
		);
		return [sheet("Estoque", headers, rows)];
	}

	const productRows = products.map((product) => {
		const row: TRow = productIdentity(product);
		for (const exportField of fields) row[exportField.label] = exportField.product(product);
		return row;
	});
	// Na aba Variantes só entra o que a variante tem de próprio; o resto está na linha do produto.
	const variantFields = fields.filter((exportField) => typeof exportField.variant === "function");
	const variantRows = products.flatMap((product) =>
		product.variantes.map((variant) => {
			const row: TRow = { ...productIdentity(product), ...variantIdentity(variant) };
			for (const exportField of variantFields) row[exportField.label] = variantValue(exportField, variant, product);
			return row;
		}),
	);
	return [
		sheet("Produtos", [...PRODUCT_IDENTITY_HEADERS, ...fields.map((exportField) => exportField.label)], productRows),
		sheet("Variantes", [...PRODUCT_IDENTITY_HEADERS, ...VARIANT_IDENTITY_HEADERS, ...variantFields.map((exportField) => exportField.label)], variantRows),
	];
}
