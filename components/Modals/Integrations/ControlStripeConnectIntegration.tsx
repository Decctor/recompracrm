"use client";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel, FieldSet, FieldLegend } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useStripeConnectIntegrationState } from "@/state-hooks/use-stripe-connect-integration-state";
import { useFinancesAccounts } from "@/lib/queries/finances";
import { updateStripeConnectIntegration } from "@/lib/mutations/stripe-connect";
import type { TGetStripeConnectIntegrationsOutput } from "@/app/api/integrations/stripe-connect/route";
import { useMutation } from "@tanstack/react-query";
import { getErrorMessage } from "@/lib/errors";
import { toast } from "sonner";

export default function ControlStripeConnectIntegration({
	integration,
	closeModal,
	onSuccess,
}: {
	integration: TGetStripeConnectIntegrationsOutput["data"][number];
	closeModal: () => void;
	onSuccess: () => void;
}) {
	const { state, updateIntegration } = useStripeConnectIntegrationState({
		integrationId: integration.id,
		cobranca: integration.configuracao.cobranca,
		contaFinanceiraId: integration.configuracao.contaFinanceiraId,
	});
	const accounts = useFinancesAccounts({ initialFilters: { activeOnly: true, stats: false } });
	const save = useMutation({
		mutationFn: updateStripeConnectIntegration,
		onSuccess: (response) => {
			toast.success(response.message);
			onSuccess();
			closeModal();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	return (
		<ResponsiveMenu
			menuTitle="Configurar Stripe"
			menuDescription="Recebimentos na conta Stripe da sua empresa."
			menuActionButtonText="SALVAR"
			menuCancelButtonText="CANCELAR"
			actionFunction={() => save.mutate(state)}
			actionIsLoading={save.isPending}
			stateIsLoading={accounts.isLoading}
			stateError={accounts.isError ? getErrorMessage(accounts.error) : null}
			closeMenu={closeModal}
		>
			<FieldGroup>
				<FieldSet>
					<FieldLegend>Métodos aceitos</FieldLegend>
					<FieldGroup>
						{(
							[
								["CARTAO_CREDITO", "Cartão de crédito à vista"],
								["PIX", "Pix (requer habilitação na Stripe)"],
								["BOLETO", "Boleto"],
							] as const
						).map(([method, label]) => (
							<Field orientation="horizontal" key={method}>
								<Checkbox
									id={`stripe-${method}`}
									checked={state.cobranca.metodos.includes(method)}
									onCheckedChange={(checked) =>
										updateIntegration({
											cobranca: {
												...state.cobranca,
												metodos: checked === true ? [...state.cobranca.metodos, method] : state.cobranca.metodos.filter((value) => value !== method),
											},
										})
									}
								/>
								<FieldLabel htmlFor={`stripe-${method}`}>{label}</FieldLabel>
							</Field>
						))}
					</FieldGroup>
				</FieldSet>
				<Field>
					<FieldLabel htmlFor="stripe-expiry">Validade de cada checkout (30 a 1.440 minutos)</FieldLabel>
					<Input
						id="stripe-expiry"
						type="number"
						min={30}
						max={1440}
						value={state.cobranca.validadeRegistroMinutos}
						onChange={(event) => updateIntegration({ cobranca: { ...state.cobranca, validadeRegistroMinutos: Number(event.target.value) } })}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor="stripe-financial-account">Conta financeira de repasse</FieldLabel>
					<Select
						value={state.contaFinanceiraId}
						onValueChange={(value) => {
							if (value) updateIntegration({ contaFinanceiraId: value });
						}}
					>
						<SelectTrigger id="stripe-financial-account">
							<SelectValue placeholder="Selecione a conta" />
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								{accounts.data?.accounts.map((account) => (
									<SelectItem key={account.id} value={account.id}>
										{account.nome}
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</Field>
				<p className="text-sm text-muted-foreground">
					Boleto aceita R$ 5 a R$ 49.999,99. Pix e boleto têm retenção de 2 dias antes do repasse. O prazo do voucher do boleto é definido pela Stripe.
				</p>
			</FieldGroup>
		</ResponsiveMenu>
	);
}
