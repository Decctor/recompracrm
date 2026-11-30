"use client";
import { usePaymentChargesAvailability } from "@/lib/queries/payment-charges";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { usePagarmeIntegrations } from "@/lib/queries/payment-charges";
import { deletePagarmeIntegration } from "@/lib/mutations/payment-charges";
import { Button } from "@/components/ui/button";
import NewPagarmeIntegration from "@/components/Modals/Integrations/NewPagarmeIntegration";
import { PaymentProviderCard } from "@/components/PaymentCharges/PaymentProviderCard";
import { getErrorMessage } from "@/lib/errors";
import { toast } from "sonner";

export default function PagarmeConnections({ canManage }: { canManage: boolean }) {
	const [open, setOpen] = useState(false);
	const query = usePagarmeIntegrations();
	const availability = usePaymentChargesAvailability();
	const client = useQueryClient();
	const refresh = () => void client.invalidateQueries({ queryKey: query.queryKey });
	const disconnect = useMutation({
		mutationFn: deletePagarmeIntegration,
		onSuccess: (response) => {
			toast.success(response.message);
			refresh();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	if (!availability.enabled) return null;
	return (
		<PaymentProviderCard
			tipo="PAGARME"
			isLoading={query.isLoading}
			error={query.isError ? query.error : null}
			canManage={canManage}
			onConnect={() => setOpen(true)}
			contas={query.data?.map((integration) => ({
				id: integration.id,
				apelido: integration.apelido,
				ambiente: integration.configuracao?.tipo === "PAGARME" && integration.configuracao.ambiente === "SANDBOX" ? "TESTES" : "PRODUCAO",
				acoes: (
					<Button
						variant="ghost-destructive"
						size="sm"
						disabled={disconnect.isPending}
						onClick={() => disconnect.mutate({ integrationId: integration.id })}
					>
						DESCONECTAR
					</Button>
				),
			}))}
		>
			{open ? <NewPagarmeIntegration closeModal={() => setOpen(false)} onSuccess={refresh} /> : null}
		</PaymentProviderCard>
	);
}
