"use client";

import { LoadingButton } from "@/components/loading-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getErrorMessage } from "@/lib/errors";
import { formatDateAsLocale, formatToMoney } from "@/lib/formatting";
import { deleteSale } from "@/lib/mutations/sales";
import { formatPaymentMethod } from "@/lib/payments/labels";
import { useSaleDeletionPreview } from "@/lib/queries/sales";
import type { TSaleDeletionPreview } from "@/lib/sales/sale-deletion";
import { useMutation } from "@tanstack/react-query";
import { AlertTriangle, Ban, Loader2 } from "lucide-react";
import { toast } from "sonner";

type DeleteSaleDialogProps = {
	saleId: string;
	idExterno: string;
	valorTotal: number;
	clienteNome?: string | null;
	closeModal: () => void;
	onSuccess?: () => void | Promise<void>;
};

const TRANSACTION_SITUATION_LABELS: Record<TSaleDeletionPreview["consequencias"]["recebimentos"][number]["situacao"], string> = {
	ESTORNADO: "estornado",
	CANCELADO: "cancelado",
	PENDENTE: "não recebido",
	ATIVO: "em vigor",
};

export function DeleteSaleDialog({ saleId, idExterno, valorTotal, clienteNome, closeModal, onSuccess }: DeleteSaleDialogProps) {
	const { data: preview, isLoading, error } = useSaleDeletionPreview({ saleId });

	const { mutate, isPending } = useMutation({
		mutationKey: ["delete-sale", saleId],
		mutationFn: deleteSale,
		onSuccess: async (data) => {
			await onSuccess?.();
			toast.success(data.message);
			closeModal();
		},
		onError: (err) => toast.error(getErrorMessage(err)),
	});

	return (
		<Dialog open onOpenChange={(open) => (!open && !isPending ? closeModal() : null)}>
			<DialogContent className="max-w-lg">
				<DialogHeader>
					<div className="flex items-center gap-2 text-destructive">
						<AlertTriangle className="h-5 w-5" />
						<DialogTitle>Excluir venda?</DialogTitle>
					</div>
					<DialogDescription>
						A venda é apagada permanentemente, junto com o cashback que ela gerou e as conversões de campanha atribuídas a ela. Não há como desfazer.
					</DialogDescription>
				</DialogHeader>

				<div className="flex flex-col gap-3 rounded-2xl border border-destructive/20 bg-destructive/5 p-4">
					<SummaryRow label="Identificador" value={idExterno} />
					<SummaryRow label="Valor" value={formatToMoney(valorTotal)} />
					<SummaryRow label="Cliente" value={clienteNome ?? "AO CONSUMIDOR"} />
				</div>

				{isLoading ? (
					<div className="flex items-center gap-2 text-sm text-muted-foreground">
						<Loader2 className="h-4 w-4 animate-spin" />
						Verificando o que a exclusão afeta...
					</div>
				) : error ? (
					<p className="text-sm font-medium text-destructive">{getErrorMessage(error)}</p>
				) : preview ? (
					preview.podeExcluir ? (
						<DeletionConsequences preview={preview} />
					) : (
						<DeletionBlockers preview={preview} />
					)
				) : null}

				<DialogFooter>
					<Button variant="outline" disabled={isPending} onClick={closeModal}>
						{preview && !preview.podeExcluir ? "FECHAR" : "CANCELAR"}
					</Button>
					<LoadingButton variant="destructive" loading={isPending} disabled={!preview?.podeExcluir} onClick={() => mutate({ id: saleId })}>
						EXCLUIR DEFINITIVAMENTE
					</LoadingButton>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

function SummaryRow({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex items-center justify-between gap-3 text-sm">
			<span className="text-muted-foreground">{label}</span>
			<span className="font-bold">{value}</span>
		</div>
	);
}

function DeletionBlockers({ preview }: { preview: TSaleDeletionPreview }) {
	return (
		<div className="flex flex-col gap-2 text-sm">
			<div className="flex items-center gap-2 font-semibold text-destructive">
				<Ban className="h-4 w-4" />
				Esta venda não pode ser excluída
			</div>
			<ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">
				{preview.bloqueios.map((blocker) => (
					<li key={blocker.codigo}>{blocker.mensagem}</li>
				))}
			</ul>
		</div>
	);
}

function DeletionConsequences({ preview }: { preview: TSaleDeletionPreview }) {
	const { recebimentos, sessao, cancelamento } = preview.consequencias;
	// Cartão, pix e afins estornados: o sistema não sabe se o valor chegou a passar na maquininha.
	const hasReversedNonCash = recebimentos.some((receipt) => receipt.situacao === "ESTORNADO" && receipt.metodo !== "DINHEIRO");
	const sessionIsOpen = sessao?.status === "ABERTA";

	return (
		<div className="flex flex-col gap-3 text-sm">
			<span className="font-semibold">Também será apagado:</span>
			<ul className="flex list-disc flex-col gap-2 pl-5 text-muted-foreground">
				{recebimentos.map((receipt) => (
					<li key={receipt.id}>
						{receipt.tipo === "SAIDA" ? "Devolução" : "Recebimento"} de{" "}
						<span className="font-medium text-foreground">
							{formatToMoney(receipt.valor)} em {formatPaymentMethod(receipt.metodo).toLowerCase()}
						</span>{" "}
						({TRANSACTION_SITUATION_LABELS[receipt.situacao]}){receipt.contaNome ? ` na conta ${receipt.contaNome}` : ""}.
					</li>
				))}
				{sessao ? (
					<li>
						{sessionIsOpen ? "O caixa aberto" : "A conferência do caixa aberto"} em {formatDateAsLocale(sessao.dataAbertura, true)}
						{sessionIsOpen ? " deixa de contar esses movimentos: " : " (já fechado) é recalculada: "}
						{sessao.ajustes.map((adjustment, index) => (
							<span key={adjustment.metodo}>
								{index > 0 ? "; " : ""}
								esperado em {formatPaymentMethod(adjustment.metodo).toLowerCase()}{" "}
								{adjustment.esperadoAtual !== null && adjustment.esperadoNovo !== null ? (
									<span className="font-medium text-foreground">
										{formatToMoney(adjustment.esperadoAtual)} → {formatToMoney(adjustment.esperadoNovo)}
									</span>
								) : (
									<span className="font-medium text-foreground">
										{adjustment.delta < 0 ? "diminui" : "aumenta"} {formatToMoney(Math.abs(adjustment.delta))}
									</span>
								)}
							</span>
						))}
						.{sessionIsOpen ? "" : " A correção fica registrada nas observações do fechamento."}
					</li>
				) : null}
				{cancelamento ? (
					<li>
						O registro do cancelamento
						{cancelamento.data ? ` de ${formatDateAsLocale(cancelamento.data, true)}` : ""}
						{cancelamento.motivo ? `, com o motivo "${cancelamento.motivo}",` : ""} deixa de existir.
					</li>
				) : null}
			</ul>
			{hasReversedNonCash ? (
				<p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-900 dark:text-amber-200">
					O sistema não tem como saber se o pagamento chegou a ser passado na maquininha. Se foi, o registro dele no sistema some junto com a venda.
				</p>
			) : null}
		</div>
	);
}
