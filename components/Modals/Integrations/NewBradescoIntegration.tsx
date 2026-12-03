"use client";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import axios from "axios";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import TextInput from "@/components/Inputs/TextInput";
import SelectInput from "@/components/Inputs/SelectInput";
import NumberInput from "@/components/Inputs/NumberInput";
import DateInput from "@/components/Inputs/DateInput";
import { BradescoCertificateInput } from "@/components/Modals/Integrations/BradescoCertificateInput";
import { useBradescoIntegrationState } from "@/state-hooks/use-bradesco-integration-state";
import { createBradescoIntegration } from "@/lib/mutations/bradesco";
import type { TCreateBradescoIntegrationOutput } from "@/app/api/integrations/bradesco/route";
import type { TGetFinancialAccountsOutput } from "@/app/api/finances/financial-accounts/route";
import { getErrorMessage } from "@/lib/errors";
import { Banknote, Info, KeyRound, Landmark, Webhook } from "lucide-react";
import { toast } from "sonner";

const BRADESCO_ENVIRONMENT_OPTIONS = [
	{ id: "SANDBOX", value: "SANDBOX", label: "SANDBOX (TESTES)" },
	{ id: "PRODUCAO", value: "PRODUCAO", label: "PRODUÇÃO" },
];
const INTEREST_OPTIONS = [
	{ id: "NENHUM", value: "NENHUM", label: "SEM JUROS" },
	{ id: "MENSAL", value: "MENSAL", label: "PERCENTUAL MENSAL" },
	{ id: "DIARIO", value: "DIARIO", label: "PERCENTUAL DIÁRIO" },
];

export default function NewBradescoIntegration({ closeModal, onSuccess }: { closeModal: () => void; onSuccess: () => void }) {
	const { state, updateIntegration } = useBradescoIntegrationState();
	const [webhook, setWebhook] = useState<TCreateBradescoIntegrationOutput["data"]["webhook"] | null>(null);
	const accounts = useQuery({
		queryKey: ["bradesco-bank-accounts"],
		queryFn: async () =>
			(await axios.get<TGetFinancialAccountsOutput>("/api/finances/financial-accounts")).data.data.default?.accounts.filter(
				(account) => account.ativo && account.tipo === "BANCO",
			),
	});
	const mutation = useMutation({
		mutationFn: createBradescoIntegration,
		onSuccess: (response) => {
			setWebhook(response.data.webhook);
			updateIntegration({ clientSecret: "", certificado: "", certificadoSenha: "" });
			onSuccess();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	const updateCharge = (changes: Partial<typeof state.cobranca>) => updateIntegration({ cobranca: { ...state.cobranca, ...changes } });
	return (
		<ResponsiveMenu
			menuTitle="CONECTAR BRADESCO"
			menuDescription="Emita boletos com QR Pix na conta da sua empresa."
			menuActionButtonText={webhook ? "CONCLUIR" : "VALIDAR E CONECTAR"}
			menuCancelButtonText="FECHAR"
			actionFunction={() => (webhook ? closeModal() : mutation.mutate(state))}
			actionIsLoading={mutation.isPending}
			stateIsLoading={false}
			closeMenu={closeModal}
		>
			{webhook ? (
				<ResponsiveMenuSection title="AVISOS DE PAGAMENTO" icon={<Webhook className="w-4 h-4" />}>
					{webhook.cadastrado ? (
						<p className="text-sm text-muted-foreground">
							Webhook cadastrado no Bradesco. Pagamentos por boleto chegam na hora e os por Pix em até 20 minutos.
						</p>
					) : (
						<>
							<p className="text-sm text-muted-foreground">
								Não foi possível cadastrar o webhook no Bradesco. Os boletos continuam sendo consultados a cada hora (a cada 15 minutos perto do vencimento);
								peça ao suporte do banco para cadastrar o endereço abaixo.
							</p>
							{webhook.aviso ? <p className="text-sm text-destructive">{webhook.aviso}</p> : null}
							<p className="break-all rounded-lg bg-muted p-3 text-sm">{webhook.url}</p>
						</>
					)}
				</ResponsiveMenuSection>
			) : (
				<>
					<ResponsiveMenuSection title="ANTES DE COMEÇAR" icon={<Info className="w-4 h-4" />}>
						<p className="text-sm text-muted-foreground">
							Tenha conta PJ, contrato de cobrança com os indicadores 175 (registro via webservice) e 182 (QR Code), chave Pix cadastrada no convênio,
							primeiro acesso ao Net Empresa feito e certificado A1 da empresa com mais de 60 dias de validade. O client ID e o secret saem da aplicação que
							a empresa cria no Bradesco Developers, com o certificado público cadastrado nela.
						</p>
					</ResponsiveMenuSection>
					<ResponsiveMenuSection title="ACESSO À API" icon={<KeyRound className="w-4 h-4" />}>
						<TextInput
							label="APELIDO"
							value={state.apelido}
							placeholder="Ex.: Bradesco conta principal"
							handleChange={(apelido) => updateIntegration({ apelido })}
						/>
						<SelectInput
							label="AMBIENTE"
							value={state.ambiente}
							options={BRADESCO_ENVIRONMENT_OPTIONS}
							resetOptionLabel="SANDBOX (TESTES)"
							handleChange={(value) => updateIntegration({ ambiente: value as "SANDBOX" | "PRODUCAO" })}
							onReset={() => updateIntegration({ ambiente: "SANDBOX" })}
						/>
						<TextInput
							label="CLIENT ID"
							autoComplete="off"
							value={state.clientId}
							placeholder="Client ID"
							handleChange={(clientId) => updateIntegration({ clientId })}
						/>
						<TextInput
							label="CLIENT SECRET"
							inputType="password"
							autoComplete="off"
							value={state.clientSecret}
							placeholder="Client secret"
							handleChange={(clientSecret) => updateIntegration({ clientSecret })}
						/>
						<BradescoCertificateInput onChange={(certificado) => updateIntegration({ certificado })} />
						<TextInput
							label="SENHA DO CERTIFICADO"
							inputType="password"
							autoComplete="off"
							value={state.certificadoSenha}
							placeholder="Senha do A1"
							handleChange={(certificadoSenha) => updateIntegration({ certificadoSenha })}
						/>
						<DateInput
							label="VALIDADE DO CERTIFICADO"
							value={state.certificadoValidade.slice(0, 10) || undefined}
							handleChange={(value) => updateIntegration({ certificadoValidade: value ? `${value}T23:59:59.000Z` : "" })}
						/>
					</ResponsiveMenuSection>
					<ResponsiveMenuSection title="CONTA DE COBRANÇA" icon={<Landmark className="w-4 h-4" />}>
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
							<TextInput
								label="AGÊNCIA"
								autoComplete="off"
								value={state.agencia}
								placeholder="0000"
								handleChange={(agencia) => updateIntegration({ agencia })}
							/>
							<TextInput label="CONTA" autoComplete="off" value={state.conta} placeholder="0000000" handleChange={(conta) => updateIntegration({ conta })} />
							<TextInput
								label="CARTEIRA"
								autoComplete="off"
								value={state.carteira}
								placeholder="09"
								handleChange={(carteira) => updateIntegration({ carteira })}
							/>
						</div>
						<TextInput
							label="CPF/CNPJ DO TITULAR DO CONVÊNIO"
							autoComplete="off"
							value={state.documentoBeneficiario}
							placeholder="Somente números"
							handleChange={(value) => updateIntegration({ documentoBeneficiario: value.replace(/\D/g, "") })}
						/>
						<TextInput
							label="NEGOCIAÇÃO (18 DÍGITOS)"
							autoComplete="off"
							value={state.negociacao}
							placeholder="000000000000000000"
							handleChange={(negociacao) => updateIntegration({ negociacao })}
						/>
						<TextInput
							label="CHAVE PIX DO CONVÊNIO"
							autoComplete="off"
							value={state.chavePix}
							placeholder="Chave Pix da conta"
							handleChange={(chavePix) => updateIntegration({ chavePix })}
						/>
						<SelectInput
							label="CONTA BANCÁRIA QUE RECEBE"
							value={state.contaFinanceiraId || null}
							options={accounts.data?.map((account) => ({ id: account.id, value: account.id, label: account.nome })) ?? null}
							resetOptionLabel="SELECIONE A CONTA"
							handleChange={(contaFinanceiraId) => updateIntegration({ contaFinanceiraId })}
							onReset={() => updateIntegration({ contaFinanceiraId: "" })}
						/>
						{accounts.isError ? (
							<p role="alert" className="text-sm text-destructive">
								{getErrorMessage(accounts.error)}
							</p>
						) : null}
					</ResponsiveMenuSection>
					<ResponsiveMenuSection title="REGRAS DO BOLETO" icon={<Banknote className="w-4 h-4" />}>
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<NumberInput
								label="VENCIMENTO EM DIAS"
								value={state.cobranca.prazoVencimentoDias}
								placeholder="3"
								handleChange={(prazoVencimentoDias) => updateCharge({ prazoVencimentoDias })}
							/>
							<NumberInput
								label="LIMITE APÓS VENCIMENTO (DIAS)"
								value={state.cobranca.diasLimitePagamentoAposVencimento}
								placeholder="0"
								handleChange={(diasLimitePagamentoAposVencimento) => updateCharge({ diasLimitePagamentoAposVencimento })}
							/>
							<NumberInput
								label="MULTA (%)"
								value={state.cobranca.multaPercentual}
								placeholder="0"
								handleChange={(multaPercentual) => updateCharge({ multaPercentual })}
							/>
							<NumberInput
								label="ENCARGOS APÓS (DIAS)"
								value={state.cobranca.diasAposVencimentoParaEncargos}
								placeholder="1"
								handleChange={(diasAposVencimentoParaEncargos) => updateCharge({ diasAposVencimentoParaEncargos })}
							/>
							<SelectInput
								label="JUROS"
								value={state.cobranca.juros.tipo}
								options={INTEREST_OPTIONS}
								resetOptionLabel="SEM JUROS"
								handleChange={(tipo) => updateCharge({ juros: { ...state.cobranca.juros, tipo: tipo as "NENHUM" | "MENSAL" | "DIARIO" } })}
								onReset={() => updateCharge({ juros: { ...state.cobranca.juros, tipo: "NENHUM" } })}
							/>
							<NumberInput
								label="PERCENTUAL DE JUROS"
								value={state.cobranca.juros.percentual}
								placeholder="0"
								handleChange={(percentual) => updateCharge({ juros: { ...state.cobranca.juros, percentual } })}
							/>
						</div>
						<NumberInput
							label="TARIFA FIXA POR BOLETO (OPCIONAL)"
							value={state.cobranca.tarifaPorBoleto}
							placeholder="Sem tarifa"
							// Zero e vazio são a mesma coisa aqui: sem tarifa a descontar.
							handleChange={(tarifa) => updateCharge({ tarifaPorBoleto: tarifa > 0 ? tarifa : null })}
						/>
						<TextInput
							label="INSTRUÇÕES"
							value={state.cobranca.instrucoes ?? ""}
							placeholder="Texto impresso no boleto (opcional)"
							handleChange={(instrucoes) => updateCharge({ instrucoes: instrucoes || null })}
						/>
					</ResponsiveMenuSection>
				</>
			)}
		</ResponsiveMenu>
	);
}
