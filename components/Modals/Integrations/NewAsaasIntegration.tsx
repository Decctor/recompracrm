"use client";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import TextInput from "@/components/Inputs/TextInput";
import SelectInput from "@/components/Inputs/SelectInput";
import NumberInput from "@/components/Inputs/NumberInput";
import CheckboxInput from "@/components/Inputs/CheckboxInput";
import {
	PAYMENT_ENVIRONMENT_OPTIONS,
	PAYMENT_METHOD_LABELS,
	WebhookSetupInstructions,
} from "@/components/Modals/Integrations/WebhookSetupInstructions";
import { useAsaasIntegrationState } from "@/state-hooks/use-asaas-integration-state";
import { createAsaasIntegration } from "@/lib/mutations/payment-charges";
import { getErrorMessage } from "@/lib/errors";
import { useMutation } from "@tanstack/react-query";
import { KeyRound, Wallet } from "lucide-react";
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
			menuTitle="CONECTAR ASAAS"
			menuDescription="Receba por link na conta Asaas da sua empresa."
			menuActionButtonText={webhook ? "CONCLUIR" : "CONECTAR"}
			menuCancelButtonText="FECHAR"
			actionFunction={() => (webhook ? closeModal() : create.mutate(state))}
			actionIsLoading={create.isPending}
			stateIsLoading={false}
			closeMenu={closeModal}
		>
			{webhook ? (
				<WebhookSetupInstructions
					provider="Asaas"
					url={webhook.url}
					eventos={webhook.eventos}
					token={{ label: "Token de autenticação (Auth Token)", value: webhook.token }}
				/>
			) : (
				<>
					<ResponsiveMenuSection title="CONTA" icon={<KeyRound className="w-4 h-4" />}>
						<TextInput
							label="APELIDO"
							value={state.apelido}
							placeholder="Ex.: Asaas loja centro"
							handleChange={(apelido) => updateIntegration({ apelido })}
						/>
						<SelectInput
							label="AMBIENTE"
							value={state.ambiente}
							options={PAYMENT_ENVIRONMENT_OPTIONS}
							resetOptionLabel="SANDBOX (TESTES)"
							handleChange={(value) => updateIntegration({ ambiente: value as "SANDBOX" | "PRODUCAO" })}
							onReset={() => updateIntegration({ ambiente: "SANDBOX" })}
						/>
						<TextInput
							label="CHAVE DE API"
							inputType="password"
							autoComplete="off"
							value={state.chaveSecreta}
							placeholder="$aact_..."
							handleChange={(chaveSecreta) => updateIntegration({ chaveSecreta })}
						/>
					</ResponsiveMenuSection>
					<ResponsiveMenuSection title="COBRANÇA" icon={<Wallet className="w-4 h-4" />}>
						<p className="text-sm text-muted-foreground">
							Um método por cobrança e cartão à vista. Boleto exige devolução assistida no Asaas. Marque só os métodos que sua conta aceita.
						</p>
						<div className="flex flex-col">
							{(["PIX", "CARTAO_CREDITO", "BOLETO"] as const).map((method) => (
								<CheckboxInput
									key={method}
									justify="justify-start"
									padding="0.5rem 0"
									labelTrue={PAYMENT_METHOD_LABELS[method]}
									labelFalse={PAYMENT_METHOD_LABELS[method]}
									checked={state.cobranca.metodos.includes(method)}
									handleChange={(checked) =>
										updateIntegration({
											cobranca: {
												...state.cobranca,
												metodos: checked ? [...state.cobranca.metodos, method] : state.cobranca.metodos.filter((value) => value !== method),
											},
										})
									}
								/>
							))}
						</div>
						<NumberInput
							label="PRAZO DE VENCIMENTO (DIAS)"
							value={state.cobranca.prazoVencimentoDias}
							placeholder="3"
							handleChange={(prazoVencimentoDias) => updateIntegration({ cobranca: { ...state.cobranca, prazoVencimentoDias } })}
						/>
					</ResponsiveMenuSection>
				</>
			)}
		</ResponsiveMenu>
	);
}
