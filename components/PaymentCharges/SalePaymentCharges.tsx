"use client";
import { useState } from "react";
import { usePaymentChargesAvailability, useSalePaymentCharges } from "@/lib/queries/payment-charges";
import { Button } from "@/components/ui/button";
import { formatToMoney } from "@/lib/formatting";
import { getErrorMessage } from "@/lib/errors";
import PaymentChargeShare from "./PaymentChargeShare";
import ControlPaymentCharge from "@/components/Modals/Sales/ControlPaymentCharge";
import { useRouter } from "next/navigation";
import { appRoutes } from "@/lib/navigation/routes";
import { toast } from "sonner";

const labels = {
	ABERTA: "Link disponível",
	PAGA: "Pago, confirmando recebimento",
	CONSUMIDA: "Pagamento confirmado",
	INCERTA: "Pagamento exige conciliação",
	CANCELADA: "Cobrança cancelada",
	EXPIRADA: "Link expirado",
	ESTORNADA: "Pagamento devolvido",
};
export default function SalePaymentCharges({
	saleId,
	canManage = false,
	payments = [],
}: {
	saleId: string;
	canManage?: boolean;
	payments?: { id: string; valor: number; dataEfetivacao?: Date | string | null; provedorStatus?: string | null; tipo?: string }[];
}) {
	const query = useSalePaymentCharges(saleId);
	const availability = usePaymentChargesAvailability();
	const router = useRouter();
	const [action, setAction] = useState<{
		action: "GERAR" | "CANCELAR" | "RECEBER" | "ALTERAR_VENCIMENTO" | "REEMITIR";
		chargeId?: string;
		transactionId?: string;
	} | null>(null);
	const pending = (availability.enabled ? payments : []).filter(
		(payment) =>
			!payment.dataEfetivacao &&
			payment.tipo !== "SAIDA" &&
			!["CANCELADO", "ESTORNADO"].includes(payment.provedorStatus ?? "") &&
			!query.data?.some((charge) => charge.transacaoFinanceiraId === payment.id && ["ABERTA", "PAGA", "INCERTA"].includes(charge.status)),
	);
	if (!query.data?.length && !pending.length && !query.isError) return null;
	return (
		<section className="flex flex-col gap-4 rounded-xl border bg-card p-4">
			<h2 className="font-semibold">Cobrança</h2>
			{query.isError ? (
				<p role="alert" className="text-sm text-destructive">
					{getErrorMessage(query.error)}
				</p>
			) : null}
			{query.data?.map((charge) => (
				<article className="flex min-w-0 flex-col gap-3 border-t pt-3" key={charge.id}>
					<div className="flex flex-wrap justify-between gap-2 text-sm">
						<p>
							{charge.cancelamentoPendente
								? "Cancelamento em andamento"
								: charge.boleto && charge.status === "ABERTA" && charge.registros[0]?.dataVencimento
									? `Boleto vence ${new Date(charge.registros[0].dataVencimento).toLocaleDateString("pt-BR", { timeZone: "UTC" })}`
									: charge.devolucao
										? "Devolução solicitada ao provedor"
										: labels[charge.status]}
						</p>
						<strong>{formatToMoney(charge.valor)}</strong>
					</div>
					{charge.cancelamentoPendente ? (
						<p className="text-sm text-muted-foreground">
							O link já não aceita pagamento. O provedor ainda não confirmou o cancelamento; tentamos de novo automaticamente.
						</p>
					) : null}
					{charge.devolucao?.falhou ? (
						<p role="alert" className="text-sm text-destructive">
							A devolução ao cliente não foi concluída no provedor. Devolva pelo portal do provedor; o suporte fecha a cobrança em seguida.
						</p>
					) : null}
					{charge.excedente ? (
						<p className="text-sm text-destructive">
							Recebido a mais: consulte o pedido no portal Pagar.me para devolver o excedente. Não receba esta venda novamente.
						</p>
					) : null}
					{charge.urlPublica && charge.status === "ABERTA" && !charge.cancelamentoPendente ? <PaymentChargeShare url={charge.urlPublica} /> : null}
					{charge.boleto && charge.status === "ABERTA" && !charge.cancelamentoPendente && charge.registros[0]?.linhaDigitavel ? (
						<div className="flex min-w-0 flex-col gap-2">
							<p className="break-all font-mono text-xs">{charge.registros[0].linhaDigitavel}</p>
							<div className="flex flex-wrap gap-2">
								<Button
									size="sm"
									variant="outline"
									onClick={() => void navigator.clipboard.writeText(charge.registros[0].linhaDigitavel!).then(() => toast.success("Linha digitável copiada."))}
								>
									Copiar linha digitável
								</Button>
								{charge.urlPublica ? (
									<Button size="sm" variant="outline" asChild>
										<a target="_blank" rel="noreferrer" href={charge.urlPublica}>
											Abrir para imprimir
										</a>
									</Button>
								) : null}
							</div>
						</div>
					) : null}
					<details className="text-xs">
						<summary className="cursor-pointer">Histórico de registros ({charge.registros.length})</summary>
						{charge.registros.map((order) => (
							<p className="mt-2 break-all text-muted-foreground" key={order.id}>
								{order.provedorPedidoId ?? "Aguardando registro"} · {order.status}
								{order.erroMensagem ? ` · ${order.erroMensagem}` : ""}
							</p>
						))}
					</details>
					{canManage && charge.status === "ABERTA" ? (
						<div className="flex flex-wrap gap-2">
							{charge.boleto ? (
								<>
									<Button size="sm" variant="outline" onClick={() => setAction({ action: "ALTERAR_VENCIMENTO", chargeId: charge.id })}>
										Alterar vencimento
									</Button>
									<Button size="sm" variant="outline" onClick={() => setAction({ action: "REEMITIR", chargeId: charge.id })}>
										Emitir novo boleto
									</Button>
								</>
							) : null}
							<Button size="sm" variant="outline" onClick={() => setAction({ action: "CANCELAR", chargeId: charge.id })}>
								Cancelar cobrança e editar
							</Button>
							<Button size="sm" variant="outline" onClick={() => setAction({ action: "RECEBER", chargeId: charge.id })}>
								Receber de outra forma
							</Button>
						</div>
					) : null}
					{canManage && ["CANCELADA", "EXPIRADA"].includes(charge.status) && charge.transacaoFinanceiraId ? (
						<Button size="sm" variant="outline" onClick={() => setAction({ action: "GERAR", transactionId: charge.transacaoFinanceiraId! })}>
							Gerar de novo
						</Button>
					) : null}
				</article>
			))}
			{canManage
				? pending.map((payment) => (
						<Button variant="outline" key={payment.id} onClick={() => setAction({ action: "GERAR", transactionId: payment.id })}>
							Gerar cobrança de {formatToMoney(payment.valor)}
						</Button>
					))
				: null}
			{action ? (
				<ControlPaymentCharge
					{...action}
					saleId={saleId}
					closeModal={() => setAction(null)}
					onSuccess={() => {
						void query.refetch();
						if (action.action === "CANCELAR") router.push(appRoutes.sales.edit(saleId));
					}}
				/>
			) : null}
		</section>
	);
}
