/** Um saldo movimentável: o do produto (sem variante) ou o de uma variante. */
export type TStockEntityKey = { productId: string; productVariantId: string | null };

export function stockEntityKey({ productId, productVariantId }: TStockEntityKey) {
	return `${productId}:${productVariantId ?? ""}`;
}
