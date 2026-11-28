"use client";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import axios from "axios";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import { formatToMoney } from "@/lib/formatting";
import type { TGetAdminPaymentChargesOutput, TResumePaymentChargeInput, TResumePaymentChargeOutput } from "@/app/api/admin/payment-charges/route";
import PaymentAttemptsAdminPage from "./payment-attempts-page";

function RemoteCharges() {
	const query = useQuery({
		queryKey: ["admin-payment-charges"],
		queryFn: async () => (await axios.get<TGetAdminPaymentChargesOutput>("/api/admin/payment-charges")).data.data,
		refetchInterval: 15_000,
	});
	const resume = useMutation({
		mutationFn: async (input: TResumePaymentChargeInput) => (await axios.post<TResumePaymentChargeOutput>("/api/admin/payment-charges", input)).data,
		onSuccess: () => void query.refetch(),
	});
	return (
		<div className="flex flex-col gap-3">
			{query.isError || resume.isError ? (
				<p role="alert" className="text-sm text-destructive">
					{getErrorMessage(query.error ?? resume.error)}
				</p>
			) : null}
			{query.isPending ? <p>Carregando cobranças...</p> : null}
			{query.data?.length === 0 ? <p className="p-6 text-muted-foreground">Nenhuma cobrança exige atenção.</p> : null}
			{query.data?.map((charge) => (
				<article key={charge.id} className="flex flex-col gap-3 rounded-xl border p-4">
					{charge.avisoCertificado ? (
						<p role="alert" className="text-sm text-destructive">
							{charge.avisoCertificado}
						</p>
					) : null}
					<div className="flex flex-wrap justify-between gap-2">
						<div>
							<p className="font-semibold">
								{charge.organizacao} · {formatToMoney(charge.valor)}
							</p>
							<p className="text-sm text-muted-foreground">
								Venda #{charge.vendaId.slice(-8)} · {charge.status}
							</p>
						</div>
						{charge.status === "PAGA" ? (
							<Button disabled={resume.isPending} onClick={() => resume.mutate({ chargeId: charge.id, action: "RETOMAR_CONSUMO" })}>
								Retomar consumo
							</Button>
						) : null}
						{charge.estornoPendente ? (
							<Button variant="outline" disabled={resume.isPending} onClick={() => resume.mutate({ chargeId: charge.id, action: "RETENTAR_ESTORNO" })}>
								Consultar devolução de novo
							</Button>
						) : null}
					</div>
					{charge.estornoPendente ? (
						<p className="text-sm text-destructive">
							{charge.estornoFalhou
								? "Venda cancelada e devolução não concluída. Devolva pelo portal do provedor e consulte de novo para fechar a cobrança."
								: "Venda cancelada com devolução ainda sem confirmação do provedor."}
						</p>
					) : null}
					{charge.devolvidoNoCancelamento ? (
						<p className="text-sm text-muted-foreground">
							O cliente pagou enquanto a cobrança era cancelada e a Pagar.me devolveu o valor. Nada a efetivar; confira se a loja recebeu de outra forma.
						</p>
					) : null}
					{charge.taxasIndisponiveis ? (
						<p className="text-sm text-muted-foreground">
							A Pagar.me não informou as taxas desta cobrança em 7 dias. Lance a taxa manualmente se ela aparecer no extrato.
						</p>
					) : null}
					{charge.contestado ? (
						<p className="text-sm text-destructive">Pagamento contestado (chargeback). Acompanhe a disputa no portal Pagar.me.</p>
					) : null}
					{charge.excedente ? (
						<p className="text-sm text-destructive">Pagamento excedente: concilie a devolução no portal do provedor. Não efetive a venda novamente.</p>
					) : null}
					{charge.registros.map((order, index) => (
						<p key={`${order.provedorPedidoId}-${index}`} className="break-all text-xs text-muted-foreground">
							{order.provedorPedidoId ?? "Registro pendente"} · {order.status}
							{order.erroMensagem ? ` · ${order.erroMensagem}` : ""}
						</p>
					))}
				</article>
			))}
		</div>
	);
}
export default function PaymentChargesTabs() {
	const [tab, setTab] = useState("REMOTAS");
	return (
		<div className="flex flex-col gap-4 p-3">
			<h1 className="text-xl font-semibold">Cobranças</h1>
			<div className="flex gap-2" role="tablist" aria-label="Executor da cobrança">
				<Button role="tab" aria-selected={tab === "REMOTAS"} variant={tab === "REMOTAS" ? "default" : "outline"} onClick={() => setTab("REMOTAS")}>
					Links e boletos
				</Button>
				<Button role="tab" aria-selected={tab === "TERMINAL"} variant={tab === "TERMINAL" ? "default" : "outline"} onClick={() => setTab("TERMINAL")}>
					Maquininha
				</Button>
			</div>
			{tab === "REMOTAS" ? <RemoteCharges /> : <PaymentAttemptsAdminPage />}
		</div>
	);
}
