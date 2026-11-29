"use client";
import { usePaymentChargesAvailability } from "@/lib/queries/payment-charges";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAsaasIntegrations } from "@/lib/queries/payment-charges";
import { deleteAsaasIntegration } from "@/lib/mutations/payment-charges";
import { Button } from "@/components/ui/button";
import NewAsaasIntegration from "@/components/Modals/Integrations/NewAsaasIntegration";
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
		<section className="flex flex-col gap-3 rounded-xl border p-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 className="font-semibold">Asaas</h2>
					<p className="text-sm text-muted-foreground">Links de pagamento com Pix, cartão e boleto, na conta da sua empresa.</p>
				</div>
				{canManage ? (
					<Button variant="outline" onClick={() => setOpen(true)}>
						Conectar conta
					</Button>
				) : null}
			</div>
			{query.isError ? (
				<p role="alert" className="text-sm text-destructive">
					{getErrorMessage(query.error)}
				</p>
			) : null}
			{query.data?.map((integration) => (
				<div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3" key={integration.id}>
					<p className="text-sm">
						{integration.apelido} · {integration.configuracao?.tipo === "ASAAS" ? integration.configuracao.ambiente : ""}
					</p>
					{canManage ? (
						<Button variant="ghost-destructive" disabled={disconnect.isPending} onClick={() => disconnect.mutate({ integrationId: integration.id })}>
							Desconectar
						</Button>
					) : null}
				</div>
			))}
			{open ? <NewAsaasIntegration closeModal={() => setOpen(false)} onSuccess={refresh} /> : null}
		</section>
	);
}
