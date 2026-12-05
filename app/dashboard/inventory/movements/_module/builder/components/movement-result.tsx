"use client";

import { Button } from "@/components/ui/button";
import { appRoutes } from "@/lib/navigation/routes";
import { STOCK_MOVEMENT_NATURES } from "@/lib/stock/movement-natures";
import { CircleCheck, Plus, ScrollText } from "lucide-react";
import Link from "next/link";
import { MovementCard } from "./movement-ui";
import { useMovement } from "./movement-provider";

/** Tela depois de registrar: o que aconteceu e os dois caminhos de sempre (outra movimentação ou o extrato). */
export default function MovementResult() {
	const { result, restart } = useMovement();
	if (!result) return null;
	const { items, ignorados } = result.data;
	const natures = [...new Set(items.map((item) => item.natureza))];

	return (
		<MovementCard className="items-center gap-4 px-6 py-10 text-center">
			<span className="flex h-14 w-14 items-center justify-center rounded-full bg-success-surface text-success-surface-foreground">
				<CircleCheck className="h-7 w-7" />
			</span>
			<div className="flex flex-col gap-1">
				<h2 className="text-[22px] font-extrabold tracking-tight">{result.direction === "SAIDA" ? "Saída registrada" : "Entrada registrada"}</h2>
				<p className="max-w-md text-sm text-muted-foreground">{result.message}</p>
			</div>
			<p className="text-sm font-semibold">
				{items.length} {items.length === 1 ? "item" : "itens"} · {natures.map((natureza) => STOCK_MOVEMENT_NATURES[natureza].label).join(", ")}
				{ignorados.length > 0 ? ` · ${ignorados.length} sem saída` : ""}
			</p>
			<div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
				<Button type="button" variant="brand" className="h-12 gap-2 rounded-full px-6 font-bold" onClick={restart}>
					<Plus className="h-4 w-4" />
					NOVA MOVIMENTAÇÃO
				</Button>
				<Button asChild variant="outline" className="h-12 gap-2 rounded-full px-6 font-bold">
					<Link href={appRoutes.inventory.movements()}>
						<ScrollText className="h-4 w-4" />
						VER NO EXTRATO
					</Link>
				</Button>
			</div>
		</MovementCard>
	);
}
