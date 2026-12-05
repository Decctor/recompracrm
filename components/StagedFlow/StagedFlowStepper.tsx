"use client";

import { cn } from "@/lib/utils";
import { Check } from "lucide-react";

export type TStagedFlowStage<TId extends string> = {
	id: TId;
	label: string;
	/** Resumo do que já foi escolhido na etapa, ou o que falta escolher. */
	subLabel: string;
	locked: boolean;
};

type StagedFlowStepperProps<TId extends string> = {
	ariaLabel: string;
	stages: TStagedFlowStage<TId>[];
	current: TId;
	onSelect: (id: TId) => void;
};

/** Etapas lado a lado; o subtítulo resume o que já foi escolhido em cada uma. */
export function StagedFlowStepper<TId extends string>({ ariaLabel, stages, current, onSelect }: StagedFlowStepperProps<TId>) {
	const currentIdx = stages.findIndex((stage) => stage.id === current);

	return (
		<nav aria-label={ariaLabel} className="w-full lg:ml-auto lg:w-auto lg:min-w-[480px] lg:max-w-[680px] lg:flex-1">
			<ol className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(0, 1fr))` }}>
				{stages.map((item, idx) => {
					const isActive = item.id === current;
					const isDone = idx < currentIdx;
					return (
						<li key={item.id} className="min-w-0">
							<button
								type="button"
								onClick={() => onSelect(item.id)}
								disabled={item.locked}
								aria-current={isActive ? "step" : undefined}
								className={cn(
									"flex min-h-14 w-full items-center gap-2.5 rounded-[14px] border px-3 py-2 text-left transition-colors",
									isActive ? "border-primary bg-primary/5" : "border-border bg-background hover:bg-muted/40",
									item.locked && "cursor-not-allowed opacity-50 hover:bg-background",
								)}
							>
								<span
									className={cn(
										"flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[0.8rem] font-bold",
										isActive && "bg-primary text-primary-foreground",
										!isActive && isDone && "bg-brand text-brand-foreground",
										!isActive && !isDone && "bg-muted text-muted-foreground",
									)}
								>
									{isDone && !isActive ? <Check className="h-3.5 w-3.5" /> : idx + 1}
								</span>
								<span className="flex min-w-0 flex-col gap-px">
									<span className={cn("truncate text-[0.65rem] font-bold uppercase tracking-wider", isActive ? "text-primary" : "text-muted-foreground")}>
										{item.label}
									</span>
									<span className="truncate text-[0.8rem] font-semibold">{item.subLabel}</span>
								</span>
							</button>
						</li>
					);
				})}
			</ol>
		</nav>
	);
}
