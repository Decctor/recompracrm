"use client";
import { usePaymentChargesAvailability } from "@/lib/queries/payment-charges";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAsaasIntegrations } from "@/lib/queries/payment-charges";
import { deleteAsaasIntegration } from "@/lib/mutations/payment-charges";
import { Button } from "@/components/ui/button";
import NewAsaasIntegration from "@/components/Modals/Integrations/NewAsaasIntegration";
import { PaymentProviderCard } from "@/components/PaymentCharges/PaymentProviderCard";
import { getErrorMessage } from "@/lib/errors";
import { toast } from "sonner";

export default function AsaasConnections({ canManage }: { canManage: boolean }) {
	const [open, setOpen] = useState(false);
	const availability = usePaymentChargesAvailability();
	const query = useAsaasIntegrations(availability.enabled);
	const client = useQueryClient();
	const refresh = () => void client.invalidateQueries({ queryKey: query.queryKey });
	const disconnect = useMutation({
		mutationFn: deleteAsaasIntegration,
		onSuccess: (response) => {
			toast.success(response.message);
			refresh();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	if (!availability.enabled) return null;
	return (
		<PaymentProviderCard
			tipo="ASAAS"
			isLoading={query.isLoading}
			error={query.isError ? query.error : null}
			canManage={canManage}
			onConnect={() => setOpen(true)}
			contas={query.data?.map((integration) => ({
				id: integration.id,
				apelido: integration.apelido,
				ambiente: integration.configuracao?.tipo === "ASAAS" && integration.configuracao.ambiente === "SANDBOX" ? "TESTES" : "PRODUCAO",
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
			{open ? <NewAsaasIntegration closeModal={() => setOpen(false)} onSuccess={refresh} /> : null}
		</PaymentProviderCard>
	);
}
