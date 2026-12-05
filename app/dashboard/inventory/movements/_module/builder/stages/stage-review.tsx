"use client";

import { STAGED_FLOW_TONE_CLASSES } from "@/components/StagedFlow/tones";
import { Textarea } from "@/components/ui/textarea";
import { formatToMoney } from "@/lib/formatting";
import { STOCK_LOSS_REASONS_LABELS, STOCK_MOVEMENT_NATURES } from "@/lib/stock/movement-natures";
import { cn } from "@/lib/utils";
import type { TStockMovementNatureEnum } from "@/schemas/enums";
import { CalendarClock, Info } from "lucide-react";
import { formatLineQuantity, type TMovementLine, type TResolvedMovementLine } from "../helpers/lines";
import { useMovement } from "../components/movement-provider";
import { formatDateTimeShort, ItemThumb, MovementCard, NATURE_ICONS, NATURE_TONES, TONE_CLASSES } from "../components/movement-ui";

type TReviewEntry = { line: TMovementLine; resolved: TResolvedMovementLine };

export default function StageReview() {
	const { direction, lines, resolvedByKey, movementDate, notes, setNotes, canViewCosts } = useMovement();
	const inflow = direction === "ENTRADA";

	const groups = new Map<TStockMovementNatureEnum, TReviewEntry[]>();
	const ignored: TMovementLine[] = [];
	for (const line of lines) {
		const resolved = resolvedByKey.get(line.key);
		if (!resolved) continue;
		if (resolved.ignored) {
			ignored.push(line);
			continue;
		}
		const group = groups.get(resolved.natureza) ?? [];
		group.push({ line, resolved });
		groups.set(resolved.natureza, group);
	}
	const hasSale = groups.has("VENDA");

	return (
		<section className="flex flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h2 className="text-[22px] font-extrabold tracking-tight">Confira antes de registrar</h2>
				<p className="text-sm text-muted-foreground">
					{inflow ? "As quantidades abaixo entram no estoque." : "As quantidades abaixo saem do estoque."} Toque em uma etapa acima para corrigir.
				</p>
			</div>

			{movementDate ? (
				<p className={cn("flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-medium", STAGED_FLOW_TONE_CLASSES.info)}>
					<CalendarClock className="mt-0.5 h-4 w-4 shrink-0" />
					Lançamento retroativo para {formatDateTimeShort(movementDate)}. O extrato mostra a data da movimentação e quando foi lançada.
				</p>
			) : null}
			{hasSale ? (
				<p className={cn("flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-medium", STAGED_FLOW_TONE_CLASSES.info)}>
					<Info className="mt-0.5 h-4 w-4 shrink-0" />
					Venda lançada aqui só baixa o estoque. Ela não registra receita nem aparece nos resultados de vendas.
				</p>
			) : null}

			{[...groups.entries()].map(([natureza, entries]) => (
				<NatureGroup key={natureza} natureza={natureza} entries={entries} canViewCosts={canViewCosts} />
			))}

			{ignored.length > 0 ? (
				<MovementCard>
					<span className="text-label text-muted-foreground">Ficam de fora</span>
					<p className="text-sm text-muted-foreground">Sobrou o saldo inteiro, então nada saiu destes itens:</p>
					<ul className="flex flex-wrap gap-1.5">
						{ignored.map((line) => (
							<li key={line.key} className="rounded-full bg-muted px-3 py-1 text-[0.8rem] font-semibold">
								{line.varianteNome ? `${line.nome} · ${line.varianteNome}` : line.nome}
							</li>
						))}
					</ul>
				</MovementCard>
			) : null}

			<MovementCard>
				<label className="flex flex-col gap-2">
					<span className="text-label text-muted-foreground">Observação</span>
					<Textarea
						value={notes}
						onChange={(event) => setNotes(event.target.value)}
						placeholder="Opcional. Ex.: fechamento do turno da tarde"
						className="min-h-20 rounded-xl text-base"
					/>
				</label>
			</MovementCard>
		</section>
	);
}

function NatureGroup({ natureza, entries, canViewCosts }: { natureza: TStockMovementNatureEnum; entries: TReviewEntry[]; canViewCosts: boolean }) {
	const Icon = NATURE_ICONS[natureza];
	const costs = entries.map(({ resolved }) => (resolved.unitCost != null && resolved.quantity != null ? resolved.unitCost * resolved.quantity : null));
	const costKnown = costs.every((cost) => cost != null);
	const total = costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0);
	const isLoss = natureza === "PERDA";

	return (
		<MovementCard>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<span className="flex items-center gap-2 text-base font-bold tracking-tight">
					<span className={cn("flex h-9 w-9 items-center justify-center rounded-xl", TONE_CLASSES[NATURE_TONES[natureza]].tile)}>
						<Icon className="h-[18px] w-[18px]" />
					</span>
					{STOCK_MOVEMENT_NATURES[natureza].label}
					<span className="text-sm font-semibold text-muted-foreground">
						· {entries.length} {entries.length === 1 ? "item" : "itens"}
					</span>
				</span>
				{canViewCosts && total > 0 ? (
					<span className="text-numeric text-sm font-bold">
						{costKnown ? "" : "a partir de "}
						{formatToMoney(total)}
					</span>
				) : null}
			</div>
			<ul className="flex flex-col divide-y divide-border">
				{entries.map(({ line, resolved }, index) => (
					<li key={line.key} className="flex items-center gap-3 py-2.5">
						<ItemThumb name={line.nome} imageUrl={line.imagemCapaUrl} />
						<span className="flex min-w-0 flex-1 flex-col">
							<span className="truncate text-sm font-semibold">{line.varianteNome ? `${line.nome} · ${line.varianteNome}` : line.nome}</span>
							<span className="truncate text-[0.8rem] text-muted-foreground">
								{[
									resolved.mode === "SOBROU" && line.remaining != null ? `sobrou ${formatLineQuantity(line.remaining, line.unidade)}` : null,
									isLoss && line.lossReason ? STOCK_LOSS_REASONS_LABELS[line.lossReason] : null,
									line.newLot ? (line.newLot.code.trim() ? `lote ${line.newLot.code.trim()}` : "lote novo") : null,
								]
									.filter(Boolean)
									.join(" · ")}
							</span>
						</span>
						<span className="flex shrink-0 flex-col items-end">
							<span className="text-numeric text-sm font-bold">{formatLineQuantity(resolved.quantity ?? 0, line.unidade)}</span>
							{canViewCosts && costs[index] != null ? (
								<span className="text-numeric text-[0.8rem] text-muted-foreground">{formatToMoney(costs[index] ?? 0)}</span>
							) : null}
						</span>
					</li>
				))}
			</ul>
		</MovementCard>
	);
}
