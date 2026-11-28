"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePaymentChargesAvailability, useStripeConnectIntegrations } from "@/lib/queries/payment-charges";
import { deleteStripeConnectIntegration } from "@/lib/mutations/stripe-connect";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import ControlStripeConnectIntegration from "@/components/Modals/Integrations/ControlStripeConnectIntegration";
import { getErrorMessage } from "@/lib/errors";
import { toast } from "sonner";

export default function StripeConnections({ canManage }: { canManage: boolean }) {
	const availability = usePaymentChargesAvailability();
	const query = useStripeConnectIntegrations(availability.enabled);
	const [editing, setEditing] = useState<string | null>(null);
	const client = useQueryClient();
	const refresh = () => void client.invalidateQueries({ queryKey: query.queryKey });
	const disconnect = useMutation({
		mutationFn: deleteStripeConnectIntegration,
		onSuccess: (response) => {
			toast.success(response.message);
			refresh();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	useEffect(() => {
		const url = new URL(window.location.href);
		const result = url.searchParams.get("stripe");
		if (!result) return;
		if (result === "conectado") toast.success("Stripe conectado com sucesso.");
		else
			toast.error(result === "expirado" ? "A autorização expirou. Conecte a conta novamente." : "Não foi possível conectar a Stripe. Tente novamente.");
		url.searchParams.delete("stripe");
		window.history.replaceState(window.history.state, "", url);
	}, []);
	if (!availability.enabled) return null;
	const selected = query.data?.find((row) => row.id === editing);
	return (
		<section className="flex flex-col gap-3 rounded-xl border p-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 className="flex items-center gap-2 font-semibold">
						<Image src="/integrations/stripe-wordmark.svg" width={77} height={32} alt="Stripe" className="h-8 w-auto" unoptimized />
						<span>Connect</span>
					</h2>
					<p className="text-sm text-muted-foreground">Links com cartão à vista, Pix e boleto, na conta Stripe da sua empresa.</p>
				</div>
				{canManage ? (
					<Button variant="outline" onClick={() => window.location.assign("/api/integrations/stripe-connect/oauth/start")}>
						Conectar conta Stripe
					</Button>
				) : null}
			</div>
			{query.isLoading ? <Skeleton className="h-10 w-full" /> : null}
			{query.isError ? (
				<p role="alert" className="text-sm text-destructive">
					{getErrorMessage(query.error)}
				</p>
			) : null}
			{query.data?.map((row) => (
				<div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3" key={row.id}>
					<p className="text-sm">
						{row.apelido} · {row.configuracao.livemode ? "Produção" : "Testes"}
					</p>
					{canManage ? (
						<div className="flex flex-wrap gap-2">
							<Button variant="outline" onClick={() => setEditing(row.id)}>
								Configurar
							</Button>
							<Button variant="ghost-destructive" disabled={disconnect.isPending} onClick={() => disconnect.mutate({ integrationId: row.id })}>
								Desconectar
							</Button>
						</div>
					) : null}
				</div>
			))}
			{selected ? (
				<ControlStripeConnectIntegration key={selected.id} integration={selected} closeModal={() => setEditing(null)} onSuccess={refresh} />
			) : null}
		</section>
	);
}
