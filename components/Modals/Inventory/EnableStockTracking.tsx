"use client";

import type { TEnableProductStockTrackingInput } from "@/app/api/products/stock-tracking/route";
import NumberInput from "@/components/Inputs/NumberInput";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { getErrorMessage } from "@/lib/errors";
import { formatDecimalPlaces } from "@/lib/formatting";
import { enableProductStockTracking } from "@/lib/mutations/products";
import { useMutation } from "@tanstack/react-query";
import { ClipboardList } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type EnableStockTrackingProps = {
	product: { id: string; nome: string; unidade: string; quantidade: number | null };
	// `estoque.ajustar`: sem ela, o rastreamento só pode ser ativado com o saldo já gravado.
	canAdjustInventory: boolean;
	closeModal: () => void;
	callbacks?: {
		onMutate?: (variables: TEnableProductStockTrackingInput) => void;
		onSuccess?: () => void;
		onError?: (error: Error) => void;
		onSettled?: () => void;
	};
};

/**
 * Ativa o rastreamento de estoque de um produto sem variantes. O saldo de um produto sem
 * rastreamento não tem histórico e pode estar desatualizado, então a ativação pede a contagem
 * atual; a diferença para o saldo gravado vira um ajuste no livro-razão.
 */
export default function EnableStockTracking({ product, canAdjustInventory, closeModal, callbacks }: EnableStockTrackingProps) {
	const currentQuantity = product.quantidade ?? 0;
	const [countedQuantity, setCountedQuantity] = useState<number>(Math.max(currentQuantity, 0));
	const delta = countedQuantity - currentQuantity;

	const { mutate, isPending } = useMutation({
		mutationKey: ["enable-product-stock-tracking", product.id],
		mutationFn: enableProductStockTracking,
		onMutate: (variables) => callbacks?.onMutate?.(variables),
		onSuccess: (data) => {
			callbacks?.onSuccess?.();
			toast.success(data.message);
			closeModal();
		},
		onError: (error) => {
			callbacks?.onError?.(error);
			toast.error(getErrorMessage(error));
		},
		onSettled: () => callbacks?.onSettled?.(),
	});

	return (
		<ResponsiveMenu
			menuTitle="ATIVAR RASTREAMENTO"
			menuDescription="A partir de agora, vendas, compras e ajustes deste produto movimentam o saldo e ficam registrados no histórico."
			menuActionButtonText="ATIVAR"
			menuActionButtonDisabled={countedQuantity < 0}
			menuCancelButtonText="CANCELAR"
			actionFunction={() => mutate({ productId: product.id, quantidadeInicial: countedQuantity })}
			actionIsLoading={isPending}
			stateIsLoading={false}
			stateError={null}
			closeMenu={closeModal}
			dialogVariant="sm"
			drawerVariant="sm"
			lockClose={isPending}
		>
			<ResponsiveMenuSection title="Saldo inicial" icon={<ClipboardList className="h-4 w-4" />}>
				<div className="flex flex-col gap-1">
					<NumberInput
						label={`Quantidade em estoque agora (${product.unidade})`}
						placeholder="Quantidade contada"
						value={countedQuantity}
						editable={canAdjustInventory}
						handleChange={setCountedQuantity}
					/>
					<p className="text-muted-foreground text-xs tabular-nums">
						Saldo gravado no cadastro: {formatDecimalPlaces(currentQuantity)} {product.unidade}
						{delta !== 0 ? ` · ajuste de ${delta > 0 ? "+" : "-"}${formatDecimalPlaces(Math.abs(delta))}` : " · sem diferença"}
					</p>
				</div>
				<p className="text-muted-foreground text-xs">
					{canAdjustInventory
						? "Conte o produto e informe a quantidade real: o histórico começa por ela. Se o saldo gravado já estiver certo, basta ativar."
						: "Você não tem permissão para ajustar o estoque, então o rastreamento começa com o saldo gravado. Peça uma recontagem a quem tem a permissão se ele estiver errado."}
				</p>
			</ResponsiveMenuSection>
		</ResponsiveMenu>
	);
}
