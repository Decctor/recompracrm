"use client";

import { LoadingButton } from "@/components/loading-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { TriangleAlert } from "lucide-react";

type SubmitMessageTemplateDialogProps = {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Um nome ou, no envio em lote, a quantidade. */
	templateLabel: string;
	/** Números conectados que vão receber. */
	phoneNumbers: string[];
	/** Algum número já tem a versão aprovada: o envio volta o template para análise. */
	hasApprovedVersion: boolean;
	confirmLabel?: string;
	loading: boolean;
	onConfirm: () => void;
};

/**
 * Confirmação antes de qualquer envio à Meta. Diz para onde vai e, quando o template já está aprovado,
 * que ele volta para análise — o que salvar, sozinho, nunca faz.
 */
export function SubmitMessageTemplateDialog({
	open,
	onOpenChange,
	templateLabel,
	phoneNumbers,
	hasApprovedVersion,
	confirmLabel = "ENVIAR",
	loading,
	onConfirm,
}: SubmitMessageTemplateDialogProps) {
	return (
		<Dialog
			open={open}
			onOpenChange={(nextOpen) => {
				if (loading) return;
				onOpenChange(nextOpen);
			}}
		>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>{hasApprovedVersion ? "Enviar alterações para aprovação?" : "Enviar para aprovação da Meta?"}</DialogTitle>
					<DialogDescription>
						<strong className="text-foreground">{templateLabel}</strong>{" "}
						{phoneNumbers.length === 1 ? "vai para análise no número conectado:" : "vai para análise nos números conectados:"}
					</DialogDescription>
				</DialogHeader>
				<ul className="flex flex-col gap-1 rounded-lg border border-border bg-muted/30 px-3 py-2 font-mono text-xs">
					{phoneNumbers.length > 0 ? (
						phoneNumbers.map((phoneNumber) => <li key={phoneNumber}>{phoneNumber}</li>)
					) : (
						<li className="font-sans text-muted-foreground">Nenhum número conectado.</li>
					)}
				</ul>
				{hasApprovedVersion ? (
					<div className="flex gap-2 rounded-lg border border-warning/35 bg-warning-surface p-3 text-xs leading-relaxed text-warning-surface-foreground">
						<TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
						<p>Ele já está aprovado. Ao enviar, volta para análise, e a Meta limita quantas vezes um template aprovado pode ser editado.</p>
					</div>
				) : (
					<p className="text-xs leading-relaxed text-muted-foreground">
						A análise pode levar até 24 h. Enquanto isso, o template não dispara por WhatsApp.
					</p>
				)}
				<DialogFooter>
					<Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
						VOLTAR
					</Button>
					<LoadingButton onClick={onConfirm} loading={loading} disabled={phoneNumbers.length === 0}>
						{confirmLabel}
					</LoadingButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
