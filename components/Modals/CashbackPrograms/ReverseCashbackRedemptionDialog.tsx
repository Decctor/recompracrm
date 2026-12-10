"use client";

import type { TCashbackTransactionCardData } from "@/components/CashbackPrograms/CashbackTransactionCard";
import { LoadingButton } from "@/components/loading-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getErrorMessage } from "@/lib/errors";
import { formatCashbackValue, formatDateAsLocale } from "@/lib/formatting";
import { createCashbackRedemptionReversal } from "@/lib/mutations/cashback-programs";
import type { TCashbackProgramTerminologyEnum } from "@/schemas/enums";
import { useMutation } from "@tanstack/react-query";
import { Undo2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type ReverseCashbackRedemptionDialogProps = {
	transaction: TCashbackTransactionCardData;
	terminology: TCashbackProgramTerminologyEnum;
	closeModal: () => void;
	callbacks?: {
		onSuccess?: () => void;
		onSettled?: () => void;
	};
};

/**
 * Estorno de um resgate sem venda (resgate rápido ou recompensa avulsa). O servidor devolve só o
 * que ainda valeria: o que veio de acúmulo vencido ou de venda cancelada não volta, e a mensagem
 * de retorno diz quando isso aconteceu.
 */
export function ReverseCashbackRedemptionDialog({ transaction, terminology, closeModal, callbacks }: ReverseCashbackRedemptionDialogProps) {
	const [reason, setReason] = useState("");
	const reasonIsValid = reason.trim().length >= 3;
	const prize = transaction.resgateRecompensa?.titulo ?? transaction.resgateRecompensaDescricao ?? null;

	const { mutate, isPending } = useMutation({
		mutationKey: ["create-cashback-redemption-reversal", transaction.id],
		mutationFn: createCashbackRedemptionReversal,
		onSuccess: (data) => {
			callbacks?.onSuccess?.();
			toast.success(data.message);
			closeModal();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: () => callbacks?.onSettled?.(),
	});

	return (
		<Dialog open onOpenChange={(open) => (!isPending && !open ? closeModal() : null)}>
			<DialogContent className="max-w-lg">
				<DialogHeader>
					<div className="flex items-center gap-2">
						<Undo2 className="h-5 w-5" />
						<DialogTitle>Estornar resgate?</DialogTitle>
					</div>
					<DialogDescription>
						O valor volta ao saldo do cliente, com a validade que tinha antes. O que já teria vencido, ou que veio de uma venda cancelada depois, não volta.
						O resgate continua no histórico, marcado como estornado.
					</DialogDescription>
				</DialogHeader>
				<div className="flex flex-col gap-2 rounded-2xl border bg-muted/40 p-4 text-sm">
					<div className="flex items-center justify-between gap-3">
						<span className="text-muted-foreground">Cliente</span>
						<span className="truncate font-bold">{transaction.cliente?.nome ?? "—"}</span>
					</div>
					<div className="flex items-center justify-between gap-3">
						<span className="text-muted-foreground">Valor resgatado</span>
						<span className="font-bold">{formatCashbackValue(Math.abs(transaction.valor), terminology)}</span>
					</div>
					{prize ? (
						<div className="flex items-center justify-between gap-3">
							<span className="text-muted-foreground">Prêmio</span>
							<span className="truncate font-bold">{prize}</span>
						</div>
					) : null}
					<div className="flex items-center justify-between gap-3">
						<span className="text-muted-foreground">Data</span>
						<span className="font-bold">{formatDateAsLocale(new Date(transaction.dataInsercao), true)}</span>
					</div>
					{transaction.operadorVendedor ? (
						<div className="flex items-center justify-between gap-3">
							<span className="text-muted-foreground">Operador</span>
							<span className="truncate font-bold">{transaction.operadorVendedor.nome}</span>
						</div>
					) : null}
				</div>
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="reverse-redemption-reason">Motivo do estorno</Label>
					<Textarea
						id="reverse-redemption-reason"
						placeholder="Ex.: resgate lançado no cliente errado, prêmio não entregue..."
						value={reason}
						onChange={(event) => setReason(event.target.value)}
						disabled={isPending}
						maxLength={500}
					/>
				</div>
				<DialogFooter>
					<Button variant="outline" disabled={isPending} onClick={closeModal}>
						VOLTAR
					</Button>
					<LoadingButton loading={isPending} disabled={!reasonIsValid} onClick={() => mutate({ transactionId: transaction.id, reason: reason.trim() })}>
						ESTORNAR RESGATE
					</LoadingButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
