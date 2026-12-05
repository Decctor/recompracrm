"use client";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { appRoutes } from "@/lib/navigation/routes";
import { ArrowDownToLine, ArrowUpFromLine, ChevronDown, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";

type NewStockMovementMenuProps = {
	/** Com produto, o fluxo abre com o item já escolhido. */
	productId?: string | null;
	productVariantId?: string | null;
	size?: ComponentProps<typeof Button>["size"];
	variant?: ComponentProps<typeof Button>["variant"];
	className?: string;
};

/** "NOVA MOVIMENTAÇÃO": escolhe a direção e leva ao fluxo em página cheia. */
export function NewStockMovementMenu({ productId, productVariantId, size = "sm", variant, className }: NewStockMovementMenuProps) {
	const router = useRouter();
	const open = (direction: "inbound" | "outbound") => router.push(appRoutes.inventory.newMovement({ direction, productId, productVariantId }));

	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button size={size} variant={variant} className={className}>
						<Plus className="h-4 w-4 min-h-4 min-w-4" />
						NOVA MOVIMENTAÇÃO
						<ChevronDown className="h-3.5 w-3.5 min-h-3.5 min-w-3.5 opacity-70" />
					</Button>
				}
			/>
			<DropdownMenuContent align="end" className="w-56">
				<DropdownMenuGroup>
					<DropdownMenuItem className="min-h-11" onClick={() => open("outbound")}>
						<ArrowUpFromLine className="h-4 w-4 min-h-4 min-w-4" />
						SAÍDA
					</DropdownMenuItem>
					<DropdownMenuItem className="min-h-11" onClick={() => open("inbound")}>
						<ArrowDownToLine className="h-4 w-4 min-h-4 min-w-4" />
						ENTRADA
					</DropdownMenuItem>
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
