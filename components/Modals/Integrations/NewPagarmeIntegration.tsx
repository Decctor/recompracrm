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
import { usePagarmeIntegrationState } from "@/state-hooks/use-pagarme-integration-state";
import { createPagarmeIntegration } from "@/lib/mutations/payment-charges";
import { getErrorMessage } from "@/lib/errors";
import { useMutation } from "@tanstack/react-query";
import { KeyRound, Wallet } from "lucide-react";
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
			menuTitle="CONECTAR PAGAR.ME"
			menuDescription="Receba por link na conta Pagar.me da sua empresa."
			menuActionButtonText={webhook ? "CONCLUIR" : "CONECTAR"}
			menuCancelButtonText="FECHAR"
			actionFunction={() => (webhook ? closeModal() : create.mutate(state))}
			actionIsLoading={create.isPending}
			stateIsLoading={false}
			closeMenu={closeModal}
		>
			{webhook ? (
				<WebhookSetupInstructions provider="Pagar.me" url={webhook.url} eventos={webhook.eventos} />
			) : (
				<>
					<ResponsiveMenuSection title="CONTA" icon={<KeyRound className="w-4 h-4" />}>
						<TextInput
							label="APELIDO"
							value={state.apelido}
							placeholder="Ex.: Pagar.me loja centro"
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
							label="CHAVE SECRETA"
							inputType="password"
							autoComplete="off"
							value={state.chaveSecreta}
							placeholder="sk_..."
							handleChange={(chaveSecreta) => updateIntegration({ chaveSecreta })}
						/>
						<TextInput
							label="ID DA CONTA NO PAINEL PAGAR.ME"
							value={state.contaPagarmeId}
							placeholder="acc_..."
							handleChange={(contaPagarmeId) => updateIntegration({ contaPagarmeId })}
						/>
					</ResponsiveMenuSection>
					<ResponsiveMenuSection title="COBRANÇA" icon={<Wallet className="w-4 h-4" />}>
						<div className="flex flex-col">
							{(["PIX", "CARTAO_CREDITO"] as const).map((method) => (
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
							label="PARCELAS MÁXIMAS (SEM JUROS)"
							value={state.cobranca.parcelasMaximas}
							placeholder="1"
							handleChange={(parcelas) => updateIntegration({ cobranca: { ...state.cobranca, parcelasMaximas: parcelas, parcelasSemJuros: parcelas } })}
						/>
						<NumberInput
							label="VALIDADE DE CADA CHECKOUT (MINUTOS)"
							value={state.cobranca.validadeRegistroMinutos}
							placeholder="60"
							handleChange={(validadeRegistroMinutos) => updateIntegration({ cobranca: { ...state.cobranca, validadeRegistroMinutos } })}
						/>
						<NumberInput
							label="VALIDADE DO LINK (HORAS)"
							value={state.cobranca.validadeLinkHoras}
							placeholder="Vazio: até pagar ou cancelar"
							// Zero ou vazio = sem prazo: o link vale até ser pago ou cancelado.
							handleChange={(horas) => updateIntegration({ cobranca: { ...state.cobranca, validadeLinkHoras: horas > 0 ? horas : null } })}
						/>
					</ResponsiveMenuSection>
				</>
			)}
		</ResponsiveMenu>
	);
}
