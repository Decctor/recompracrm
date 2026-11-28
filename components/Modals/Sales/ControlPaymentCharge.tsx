"use client";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { usePaymentChargeActionState } from "@/state-hooks/use-payment-charge-action-state";
import { runPaymentChargeAction } from "@/lib/mutations/payment-charges";
import { usePagarmeIntegrations } from "@/lib/queries/payment-charges";
import { useMutation, useQuery } from "@tanstack/react-query";
import axios from "axios";
import { getErrorMessage } from "@/lib/errors";
import { toast } from "sonner";
import type { TGetFinancialAccountsOutput } from "@/app/api/finances/financial-accounts/route";

export default function ControlPaymentCharge({
	saleId,
	chargeId,
	transactionId,
	action,
	closeModal,
	onSuccess,
}: {
	saleId: string;
	chargeId?: string;
	transactionId?: string;
	action: "GERAR" | "CANCELAR" | "RECEBER";
	closeModal: () => void;
	onSuccess: (data: { id: string; urlPublica: string | null }) => void;
}) {
	const { state, updateCharge } = usePaymentChargeActionState();
	const integrations = usePagarmeIntegrations(action === "GERAR");
	const accounts = useQuery({
		queryKey: ["payment-charge-receipt-accounts"],
		enabled: action === "RECEBER",
		queryFn: async () =>
			(await axios.get<TGetFinancialAccountsOutput>("/api/finances/financial-accounts")).data.data.default?.accounts.filter((account) => account.ativo),
	});
	const mutation = useMutation({
		mutationFn: runPaymentChargeAction,
		onSuccess: (response) => {
			onSuccess(response.data);
			toast.success(response.message);
			closeModal();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	return (
		<ResponsiveMenu
			menuTitle={action === "GERAR" ? "Gerar cobrança" : action === "RECEBER" ? "Receber de outra forma" : "Cancelar cobrança"}
			menuDescription="O pagamento externo precisa ser encerrado antes de mudar a forma de recebimento."
			menuActionButtonText={action === "GERAR" ? "GERAR LINK" : action === "RECEBER" ? "RECEBER" : "CANCELAR COBRANÇA"}
			menuCancelButtonText="VOLTAR"
			actionFunction={() =>
				mutation.mutate({
					saleId,
					chargeId,
					action,
					transactionId,
					integrationId: state.integracaoId,
					methods: state.metodosAceitos,
					idempotencyKey: state.chaveIdempotencia,
					metodo: state.metodo,
					contaFinanceiraId: state.contaFinanceiraId || undefined,
				})
			}
			actionIsLoading={mutation.isPending}
			stateIsLoading={false}
			closeMenu={closeModal}
		>
			<div className="flex flex-col gap-4 text-sm">
				{action === "GERAR" ? (
					<>
						<label className="space-y-1">
							Conta Pagar.me
							<select
								className="w-full rounded-md border bg-background p-2"
								value={state.integracaoId}
								onChange={(event) => {
									const integration = integrations.data?.find((row) => row.id === event.target.value);
									updateCharge({
										integracaoId: event.target.value,
										metodosAceitos:
											integration?.configuracao?.tipo === "PAGARME"
												? integration.configuracao.cobranca.metodos.filter((method) => method !== "BOLETO")
												: ["PIX"],
									});
								}}
							>
								<option value="">Selecione</option>
								{integrations.data?.map((integration) => (
									<option key={integration.id} value={integration.id}>
										{integration.apelido}
									</option>
								))}
							</select>
						</label>
						<label className="space-y-1">
							Métodos
							<select
								className="w-full rounded-md border bg-background p-2"
								value={state.metodosAceitos.length > 1 ? "ESCOLHE" : state.metodosAceitos[0]}
								onChange={(event) =>
									updateCharge({
										metodosAceitos: event.target.value === "ESCOLHE" ? ["PIX", "CARTAO_CREDITO"] : [event.target.value as "PIX" | "CARTAO_CREDITO"],
									})
								}
							>
								<option value="PIX">Pix</option>
								<option value="CARTAO_CREDITO">Cartão</option>
								<option value="ESCOLHE">Cliente escolhe</option>
							</select>
						</label>
					</>
				) : action === "RECEBER" ? (
					<>
						<p>O link será cancelado no provedor antes de efetivar o recebimento. Se o cliente já pagou pelo link, a operação será interrompida.</p>
						<label>
							Método
							<select
								className="mt-1 w-full rounded-md border bg-background p-2"
								value={state.metodo}
								onChange={(event) => updateCharge({ metodo: event.target.value as "PIX" | "DINHEIRO" | "CARTAO_CREDITO" })}
							>
								<option value="PIX">Pix</option>
								<option value="DINHEIRO">Dinheiro</option>
								<option value="CARTAO_CREDITO">Cartão</option>
							</select>
						</label>
						<label>
							Conta financeira
							<select
								className="mt-1 w-full rounded-md border bg-background p-2"
								value={state.contaFinanceiraId}
								onChange={(event) => updateCharge({ contaFinanceiraId: event.target.value })}
							>
								<option value="">Selecione</option>
								{accounts.data?.map((account) => (
									<option value={account.id} key={account.id}>
										{account.nome}
									</option>
								))}
							</select>
						</label>
						{accounts.isError ? (
							<p role="alert" className="text-destructive">
								{getErrorMessage(accounts.error)}
							</p>
						) : null}
					</>
				) : (
					<p>
						O link deixará de aceitar pagamentos. A venda continuará confirmada com a transação pendente. Depois você poderá editar a venda ou gerar uma
						nova cobrança.
					</p>
				)}
			</div>
		</ResponsiveMenu>
	);
}
