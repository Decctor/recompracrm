"use client";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePaymentChargesAvailability, useStripeConnectIntegrations } from "@/lib/queries/payment-charges";
import { deleteStripeConnectIntegration } from "@/lib/mutations/stripe-connect";
import { Button } from "@/components/ui/button";
import ControlStripeConnectIntegration from "@/components/Modals/Integrations/ControlStripeConnectIntegration";
import { PaymentProviderCard } from "@/components/PaymentCharges/PaymentProviderCard";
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
		<PaymentProviderCard
			tipo="STRIPE_CONNECT"
			isLoading={query.isLoading}
			error={query.isError ? query.error : null}
			canManage={canManage}
			onConnect={() => window.location.assign("/api/integrations/stripe-connect/oauth/start")}
			contas={query.data?.map((row) => ({
				id: row.id,
				apelido: row.apelido,
				ambiente: row.configuracao.livemode ? "PRODUCAO" : "TESTES",
				acoes: (
					<>
						<Button variant="ghost" size="sm" onClick={() => setEditing(row.id)}>
							CONFIGURAR
						</Button>
						<Button variant="ghost-destructive" size="sm" disabled={disconnect.isPending} onClick={() => disconnect.mutate({ integrationId: row.id })}>
							DESCONECTAR
						</Button>
					</>
				),
			}))}
		>
			{selected ? (
				<ControlStripeConnectIntegration key={selected.id} integration={selected} closeModal={() => setEditing(null)} onSuccess={refresh} />
			) : null}
		</PaymentProviderCard>
	);
}
