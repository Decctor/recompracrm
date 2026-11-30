"use client";
import { usePaymentChargesAvailability } from "@/lib/queries/payment-charges";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useBradescoIntegrations } from "@/lib/queries/bradesco";
import { deleteBradescoIntegration } from "@/lib/mutations/bradesco";
import NewBradescoIntegration from "@/components/Modals/Integrations/NewBradescoIntegration";
import { Button } from "@/components/ui/button";
import { PaymentProviderCard } from "@/components/PaymentCharges/PaymentProviderCard";
import { getErrorMessage } from "@/lib/errors";
import { toast } from "sonner";
import ControlBradescoCredentials from "@/components/Modals/Integrations/ControlBradescoCredentials";
export default function BradescoConnections({ canManage }: { canManage: boolean }) {
	const [open, setOpen] = useState(false);
	const [renew, setRenew] = useState<{ id: string; clientId: string } | null>(null);
	const query = useBradescoIntegrations();
	const availability = usePaymentChargesAvailability();
	const disconnect = useMutation({
		mutationFn: deleteBradescoIntegration,
		onSuccess: () => {
			void query.refetch();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	if (!availability.enabled) return null;
	return (
		<PaymentProviderCard
			tipo="BRADESCO_COBRANCA"
			isLoading={query.isLoading}
			error={query.isError ? query.error : null}
			canManage={canManage}
			onConnect={() => setOpen(true)}
			contas={query.data?.map((row) => {
				const config = row.configuracao?.tipo === "BRADESCO_COBRANCA" ? row.configuracao : null;
				return {
					id: row.id,
					apelido: row.apelido,
					ambiente: config?.ambiente === "SANDBOX" ? "TESTES" : "PRODUCAO",
					aviso: row.avisoCertificado,
					acoes: (
						<>
							{config ? (
								<Button variant="ghost" size="sm" onClick={() => setRenew({ id: row.id, clientId: config.clientId })}>
									RENOVAR CERTIFICADO
								</Button>
							) : null}
							<Button variant="ghost-destructive" size="sm" disabled={disconnect.isPending} onClick={() => disconnect.mutate({ integrationId: row.id })}>
								DESCONECTAR
							</Button>
						</>
					),
				};
			})}
		>
			{open ? <NewBradescoIntegration closeModal={() => setOpen(false)} onSuccess={() => void query.refetch()} /> : null}
			{renew ? (
				<ControlBradescoCredentials
					integrationId={renew.id}
					clientId={renew.clientId}
					closeModal={() => setRenew(null)}
					onSuccess={() => void query.refetch()}
				/>
			) : null}
		</PaymentProviderCard>
	);
}
