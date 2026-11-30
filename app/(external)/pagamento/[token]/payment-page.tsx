"use client";
import { useQuery, useMutation } from "@tanstack/react-query";
import axios from "axios";
import { useState } from "react";
import type { TGetPublicPaymentChargeOutput, TCreatePublicPaymentOrderOutput } from "@/app/api/payment-charges/public/[token]/route";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getErrorMessage } from "@/lib/errors";
import { formatToMoney } from "@/lib/formatting";
import { CheckCircle2, LockKeyhole } from "lucide-react";
import Image from "next/image";
import HybridBoleto from "@/components/PaymentCharges/HybridBoleto";

const labels = {
	ABERTA: "Aguardando pagamento",
	PAGA: "Confirmando pagamento",
	CONSUMIDA: "Pagamento confirmado",
	ESTORNADA: "Pagamento devolvido",
	EXPIRADA: "Link expirado",
	CANCELADA: "Cobrança cancelada",
	INCERTA: "Pagamento em análise",
};
const checkoutProviderNames: Partial<Record<TGetPublicPaymentChargeOutput["data"]["provedor"], string>> = {
	PAGARME: "da Pagar.me",
	STRIPE_CONNECT: "da Stripe",
	ASAAS: "do Asaas",
};
export default function PaymentPage({ token }: { token: string }) {
	const [payer, setPayer] = useState({ nome: "", documento: "", email: "", telefone: "" });
	const charge = useQuery({
		queryKey: ["public-payment-charge", token],
		queryFn: async () => (await axios.get<TGetPublicPaymentChargeOutput>(`/api/payment-charges/public/${encodeURIComponent(token)}`)).data.data,
		refetchInterval: 10_000,
		retry: false,
	});
	const pay = useMutation({
		mutationFn: async () =>
			(
				await axios.post<TCreatePublicPaymentOrderOutput>(`/api/payment-charges/public/${encodeURIComponent(token)}`, {
					payer: { ...payer, documento: payer.documento.replace(/\D/g, ""), telefone: payer.telefone.replace(/\D/g, ""), versao: 1, endereco: null },
				})
			).data,
		onSuccess: (response) => {
			window.location.assign(response.data.url);
		},
	});
	const data = charge.data;
	const expired = data?.expirada;
	const open = data?.status === "ABERTA" && !expired;
	return (
		<main className="min-h-dvh bg-muted/30 px-4 py-8 sm:py-14">
			<div
				className="mx-auto flex w-full max-w-md flex-col gap-6 rounded-2xl border border-t-4 bg-background p-5 shadow-sm sm:p-8"
				style={{
					borderTopColor: data?.organizacao.corPrimaria && /^#[0-9a-f]{6}$/i.test(data.organizacao.corPrimaria) ? data.organizacao.corPrimaria : undefined,
				}}
			>
				{!data ? (
					<p role="status">{charge.isError ? getErrorMessage(charge.error) : "Carregando pagamento..."}</p>
				) : (
					<>
						<header className="flex items-center gap-3">
							{data.organizacao.logoUrl ? (
								<Image unoptimized width={48} height={48} className="h-12 w-12 shrink-0 rounded-lg object-contain" src={data.organizacao.logoUrl} alt="" />
							) : null}
							<div className="min-w-0">
								<p className="text-sm text-muted-foreground">Pagamento para</p>
								<h1 className="break-words text-xl font-semibold">{data.organizacao.nome}</h1>
							</div>
						</header>
						<div className="border-y py-5">
							<p className="text-3xl font-semibold tabular-nums">{formatToMoney(data.valor)}</p>
							<p className="mt-2 flex items-center gap-2 text-sm" role="status">
								{data.status === "CONSUMIDA" ? <CheckCircle2 className="size-4 text-green-600" /> : null}
								{expired ? "Link expirado" : labels[data.status]}
							</p>
						</div>
						<ul className="space-y-3">
							{data.itens.map((item) => (
								<li key={item.id} className="flex gap-3 text-sm">
									<span className="min-w-0 flex-1 break-words">
										{item.quantidade} × {item.nome}
									</span>
									<span className="shrink-0 tabular-nums">{formatToMoney(item.valor)}</span>
								</li>
							))}
						</ul>
						{open && data.boleto ? (
							<HybridBoleto boleto={data.boleto} valor={data.valor} />
						) : open ? (
							<form
								className="flex flex-col gap-4"
								onSubmit={(event) => {
									event.preventDefault();
									pay.mutate();
								}}
							>
								<p className="text-sm text-muted-foreground">Preencha os dados de quem vai pagar para continuar.</p>
								{(
									[
										{ key: "nome", label: "Nome completo", type: "text", auto: "name" },
										{ key: "documento", label: "CPF", type: "text", auto: "off" },
										{ key: "email", label: "E-mail", type: "email", auto: "email" },
										{ key: "telefone", label: "Telefone com DDD", type: "tel", auto: "tel" },
									] as const
								).map((field) => (
									<label key={field.key} className="flex flex-col gap-1.5 text-sm font-medium" htmlFor={field.key}>
										{field.label}
										<Input
											id={field.key}
											type={field.type}
											autoComplete={field.auto}
											required
											maxLength={field.key === "nome" ? 100 : field.key === "email" ? 254 : 20}
											value={payer[field.key]}
											onChange={(event) => setPayer((current) => ({ ...current, [field.key]: event.target.value }))}
										/>
									</label>
								))}
								{pay.isError ? (
									<p role="alert" className="text-sm text-destructive">
										{getErrorMessage(pay.error)}
									</p>
								) : null}
								<Button className="w-full" disabled={pay.isPending} type="submit">
									{pay.isPending ? "Preparando pagamento..." : "Pagar"}
								</Button>
								<p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
									<LockKeyhole className="size-3" /> Você continuará no checkout seguro {checkoutProviderNames[data.provedor] ?? "do provedor de pagamento"}.
								</p>
							</form>
						) : data.status === "CONSUMIDA" ? (
							<p className="text-sm">
								Recebemos {formatToMoney(data.valor)}
								{data.dataPagamento ? ` em ${new Date(data.dataPagamento).toLocaleString("pt-BR")}` : ""}. Guarde esta página como comprovante.
							</p>
						) : (
							<div className="text-sm">
								<p>Fale com a loja para acompanhar o pagamento.</p>
								{data.organizacao.telefone ? (
									<a
										className="mt-3 inline-block underline"
										href={`https://wa.me/55${data.organizacao.telefone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "")}`}
									>
										Fale com a loja
									</a>
								) : null}
							</div>
						)}
					</>
				)}
			</div>
		</main>
	);
}
