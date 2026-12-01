"use client";

import type React from "react";
import { Button } from "@/components/ui/button";
import { formatToMoney } from "@/lib/formatting";
import { cn } from "@/lib/utils";
import { CheckCircle2 } from "lucide-react";

type StatItem = {
	label: string;
	value: number;
	variant: "green" | "brand";
	formatValue?: (value: number) => string;
};

type ActionButton = {
	label: string;
	onClick: () => void;
};

type SuccessCelebrationProps = {
	title: string;
	subtitle: string;
	stats: StatItem[];
	primaryAction: ActionButton;
	secondaryAction: ActionButton;
	children?: React.ReactNode;
	/** Caminho de volta ao extrato (QR no totem, "salvar meu acesso" no celular), antes das ações. */
	access?: React.ReactNode;
};

export function SuccessCelebration({ title, subtitle, stats, primaryAction, secondaryAction, children, access }: SuccessCelebrationProps) {
	return (
		<div className="flex flex-col items-center text-center gap-6 short:gap-2 animate-in fade-in duration-300 motion-reduce:animate-none">
			<div className="bg-success p-5 short:p-3 rounded-full text-white">
				<CheckCircle2 className="w-16 h-16 short:w-8 short:h-8" aria-hidden="true" />
			</div>

			<div className="flex flex-col gap-1.5 short:gap-0.5">
				<h2 className="text-3xl short:text-lg font-extrabold tracking-tight text-success-strong dark:text-success text-balance">{title}</h2>
				<p className="text-muted-foreground font-medium text-lg short:text-sm">{subtitle}</p>
			</div>

			{children}

			<div className="w-full flex flex-col md:flex-row gap-2 flex-wrap justify-center text-numeric">
				{stats.map((stat) => (
					<div
						key={stat.label}
						className={cn(
							"rounded-2xl short:rounded-xl px-5 py-4 short:p-2",
							stat.variant === "green" ? "bg-success-surface text-success-surface-foreground" : "bg-brand/5 border border-brand/20 text-foreground",
						)}
					>
						<p className={cn("text-label mb-1.5 short:mb-0", stat.variant === "green" ? "opacity-80" : "text-muted-foreground")}>{stat.label}</p>
						<p className="text-4xl short:text-xl font-black">{stat.formatValue ? stat.formatValue(stat.value) : formatToMoney(stat.value)}</p>
					</div>
				))}
			</div>

			{access}

			<div className="flex flex-col sm:flex-row gap-3 short:gap-2 w-full max-w-xl">
				<Button onClick={primaryAction.onClick} size="lg" className="flex-1 rounded-2xl short:rounded-lg h-12 short:h-11 text-base font-bold">
					{primaryAction.label}
				</Button>
				<Button
					onClick={secondaryAction.onClick}
					variant="outline"
					size="lg"
					className="flex-1 rounded-2xl short:rounded-lg h-12 short:h-11 text-base font-bold"
				>
					{secondaryAction.label}
				</Button>
			</div>
		</div>
	);
}
