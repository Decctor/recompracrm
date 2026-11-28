"use client";
import { usePaymentChargesAvailability } from "@/lib/queries/payment-charges";
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useBradescoIntegrations } from "@/lib/queries/bradesco";
import { deleteBradescoIntegration } from "@/lib/mutations/bradesco";
import NewBradescoIntegration from "@/components/Modals/Integrations/NewBradescoIntegration";
import { Button } from "@/components/ui/button";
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
		<section className="flex flex-col gap-3 rounded-xl border p-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h2 className="font-semibold">Bradesco · boleto com Pix</h2>
					<p className="text-sm text-muted-foreground">Boletos registrados na conta bancária da empresa.</p>
				</div>
				{canManage ? (
					<Button variant="outline" onClick={() => setOpen(true)}>
						Conectar conta
					</Button>
				) : null}
			</div>
			{query.isError ? <p role="alert">{getErrorMessage(query.error)}</p> : null}
			{query.data?.map((row) => (
				<div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3" key={row.id}>
					<div>
						<p>{row.apelido}</p>
						{row.avisoCertificado ? (
							<p role="alert" className="text-sm text-destructive">
								{row.avisoCertificado}
							</p>
						) : null}
					</div>
					{canManage && row.configuracao?.tipo === "BRADESCO_COBRANCA" ? (
						<Button
							variant="outline"
							onClick={() => setRenew({ id: row.id, clientId: row.configuracao!.tipo === "BRADESCO_COBRANCA" ? row.configuracao.clientId : "" })}
						>
							Renovar certificado
						</Button>
					) : null}
					{canManage ? (
						<Button variant="ghost-destructive" disabled={disconnect.isPending} onClick={() => disconnect.mutate({ integrationId: row.id })}>
							Desconectar
						</Button>
					) : null}
				</div>
			))}
			{open ? <NewBradescoIntegration closeModal={() => setOpen(false)} onSuccess={() => void query.refetch()} /> : null}
			{renew ? (
				<ControlBradescoCredentials
					integrationId={renew.id}
					clientId={renew.clientId}
					closeModal={() => setRenew(null)}
					onSuccess={() => void query.refetch()}
				/>
			) : null}
		</section>
	);
}
