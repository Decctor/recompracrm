"use client";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAsaasIntegrationState } from "@/state-hooks/use-asaas-integration-state";
import { createAsaasIntegration } from "@/lib/mutations/payment-charges";
import { getErrorMessage } from "@/lib/errors";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

export default function NewAsaasIntegration({ closeModal, onSuccess }: { closeModal: () => void; onSuccess: () => void }) {
	const { state, updateIntegration } = useAsaasIntegrationState();
	const [webhook, setWebhook] = useState<{ url: string; eventos: string[]; token: string } | null>(null);
	const create = useMutation({
		mutationFn: createAsaasIntegration,
		onSuccess: (response) => {
			setWebhook({ url: `${window.location.origin}${response.data.webhookPath}`, eventos: response.data.eventos, token: response.data.webhookToken });
			updateIntegration({ chaveSecreta: "" });
			onSuccess();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	return (
		<ResponsiveMenu
			menuTitle="Conectar Asaas"
			menuDescription="Receba por link na conta Asaas da sua empresa."
			menuActionButtonText={webhook ? "CONCLUIR" : "CONECTAR"}
			menuCancelButtonText="FECHAR"
			actionFunction={() => (webhook ? closeModal() : create.mutate(state))}
			actionIsLoading={create.isPending}
			stateIsLoading={false}
			closeMenu={closeModal}
		>
			{webhook ? (
				<div className="flex flex-col gap-4">
					<p className="text-sm">Cadastre esta URL no painel da Asaas. Ela só será exibida agora.</p>
					<p className="break-all rounded-lg bg-muted p-3 text-sm">{webhook.url}</p>
					<Button variant="outline" onClick={() => void navigator.clipboard.writeText(webhook.url).then(() => toast.success("URL copiada."))}>
						Copiar URL
					</Button>
					<p className="text-sm">Token de autenticação (Auth Token), exibido apenas agora:</p>
					<p className="break-all rounded-lg bg-muted p-3 text-sm">{webhook.token}</p>
					<p className="text-sm font-semibold">Eventos para habilitar</p>
					<ul className="space-y-1 text-sm">
						{webhook.eventos.map((event) => (
							<li key={event}>{event}</li>
						))}
					</ul>
				</div>
			) : (
				<div className="flex flex-col gap-4">
					<label className="space-y-1 text-sm">
						Apelido
						<Input value={state.apelido} onChange={(event) => updateIntegration({ apelido: event.target.value })} />
					</label>
					<label className="space-y-1 text-sm">
						Ambiente
						<select
							className="h-10 w-full rounded-md border bg-background px-3"
							value={state.ambiente}
							onChange={(event) => updateIntegration({ ambiente: event.target.value as "SANDBOX" | "PRODUCAO" })}
						>
							<option value="SANDBOX">Sandbox (testes)</option>
							<option value="PRODUCAO">Produção</option>
						</select>
					</label>
					<label className="space-y-1 text-sm">
						Chave secreta
						<Input
							type="password"
							autoComplete="off"
							value={state.chaveSecreta}
							onChange={(event) => updateIntegration({ chaveSecreta: event.target.value })}
						/>
					</label>

					<p className="text-sm text-muted-foreground">
						Um método por cobrança. Cartão à vista. Boleto exige devolução assistida. Configure abaixo os métodos que sua conta aceita.
					</p>
					<label className="flex flex-col gap-1 text-sm">
						Prazo de vencimento (dias)
						<Input
							type="number"
							min={1}
							max={365}
							value={state.cobranca.prazoVencimentoDias}
							onChange={(event) => updateIntegration({ cobranca: { ...state.cobranca, prazoVencimentoDias: Number(event.target.value) } })}
						/>
					</label>
					<fieldset className="space-y-2">
						<legend className="mb-2 text-sm font-medium">Métodos aceitos</legend>
						{(["PIX", "CARTAO_CREDITO", "BOLETO"] as const).map((method) => (
							<label key={method} className="flex items-center gap-2 text-sm">
								<input
									type="checkbox"
									checked={state.cobranca.metodos.includes(method)}
									onChange={(event) =>
										updateIntegration({
											cobranca: {
												...state.cobranca,
												metodos: event.target.checked ? [...state.cobranca.metodos, method] : state.cobranca.metodos.filter((value) => value !== method),
											},
										})
									}
								/>
								{method === "PIX" ? "Pix" : method === "BOLETO" ? "Boleto" : "Cartão de crédito"}
							</label>
						))}
					</fieldset>
				</div>
			)}
		</ResponsiveMenu>
	);
}
