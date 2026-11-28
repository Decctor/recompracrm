"use client";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePagarmeIntegrationState } from "@/state-hooks/use-pagarme-integration-state";
import { createPagarmeIntegration } from "@/lib/mutations/payment-charges";
import { getErrorMessage } from "@/lib/errors";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

export default function NewPagarmeIntegration({ closeModal, onSuccess }: { closeModal: () => void; onSuccess: () => void }) {
	const { state, updateIntegration } = usePagarmeIntegrationState();
	const [webhook, setWebhook] = useState<{ url: string; eventos: string[] } | null>(null);
	const create = useMutation({
		mutationFn: createPagarmeIntegration,
		onSuccess: (response) => {
			setWebhook({ url: `${window.location.origin}${response.data.webhookPath}`, eventos: response.data.eventos });
			updateIntegration({ chaveSecreta: "" });
			onSuccess();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	return (
		<ResponsiveMenu
			menuTitle="Conectar Pagar.me"
			menuDescription="Receba por link na conta Pagar.me da sua empresa."
			menuActionButtonText={webhook ? "CONCLUIR" : "CONECTAR"}
			menuCancelButtonText="FECHAR"
			actionFunction={() => (webhook ? closeModal() : create.mutate(state))}
			actionIsLoading={create.isPending}
			stateIsLoading={false}
			closeMenu={closeModal}
		>
			{webhook ? (
				<div className="flex flex-col gap-4">
					<p className="text-sm">Cadastre esta URL no painel da Pagar.me. Ela só será exibida agora.</p>
					<p className="break-all rounded-lg bg-muted p-3 text-sm">{webhook.url}</p>
					<Button variant="outline" onClick={() => void navigator.clipboard.writeText(webhook.url).then(() => toast.success("URL copiada."))}>
						Copiar URL
					</Button>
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
					<label className="space-y-1 text-sm">
						ID da conta no painel Pagar.me
						<Input value={state.contaPagarmeId} onChange={(event) => updateIntegration({ contaPagarmeId: event.target.value })} />
					</label>
					<fieldset className="space-y-2">
						<legend className="mb-2 text-sm font-medium">Métodos aceitos</legend>
						{(["PIX", "CARTAO_CREDITO"] as const).map((method) => (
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
								{method === "PIX" ? "Pix" : "Cartão de crédito"}
							</label>
						))}
					</fieldset>
					<label className="space-y-1 text-sm">
						Parcelas máximas (sem juros)
						<Input
							type="number"
							min={1}
							max={12}
							value={state.cobranca.parcelasMaximas}
							onChange={(event) =>
								updateIntegration({
									cobranca: { ...state.cobranca, parcelasMaximas: Number(event.target.value), parcelasSemJuros: Number(event.target.value) },
								})
							}
						/>
					</label>
					<label className="space-y-1 text-sm">
						Validade de cada checkout (minutos)
						<Input
							type="number"
							min={1}
							value={state.cobranca.validadeRegistroMinutos}
							onChange={(event) => updateIntegration({ cobranca: { ...state.cobranca, validadeRegistroMinutos: Number(event.target.value) } })}
						/>
					</label>
					<label className="space-y-1 text-sm">
						Validade do link em horas (vazio = até pagar ou cancelar)
						<Input
							type="number"
							min={1}
							value={state.cobranca.validadeLinkHoras ?? ""}
							onChange={(event) =>
								updateIntegration({ cobranca: { ...state.cobranca, validadeLinkHoras: event.target.value ? Number(event.target.value) : null } })
							}
						/>
					</label>
				</div>
			)}
		</ResponsiveMenu>
	);
}
