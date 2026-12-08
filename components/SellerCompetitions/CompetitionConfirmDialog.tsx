"use client";

import { LoadingButton } from "@/components/loading-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type CompetitionConfirmDialogProps = {
	icon: LucideIcon;
	title: string;
	description: ReactNode;
	confirmText: string;
	cancelText?: string;
	tone?: "primary" | "destructive";
	isPending: boolean;
	onConfirm: () => void;
	closeModal: () => void;
};

/** Confirmação das ações sem volta da competição (publicar, cancelar, excluir), no lugar do `window.confirm`. */
export function CompetitionConfirmDialog({
	icon: Icon,
	title,
	description,
	confirmText,
	cancelText = "VOLTAR",
	tone = "primary",
	isPending,
	onConfirm,
	closeModal,
}: CompetitionConfirmDialogProps) {
	return (
		<Dialog open onOpenChange={(open) => (!open && !isPending ? closeModal() : undefined)}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<span
							className={cn(
								"flex size-8 items-center justify-center rounded-lg",
								tone === "destructive" ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary",
							)}
						>
							<Icon className="size-4" aria-hidden />
						</span>
						{title}
					</DialogTitle>
					<DialogDescription className="leading-relaxed">{description}</DialogDescription>
				</DialogHeader>
				<DialogFooter className="gap-2">
					<Button type="button" variant="outline" disabled={isPending} onClick={closeModal}>
						{cancelText}
					</Button>
					<LoadingButton type="button" variant={tone === "destructive" ? "destructive" : "default"} loading={isPending} onClick={onConfirm}>
						{confirmText}
					</LoadingButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
