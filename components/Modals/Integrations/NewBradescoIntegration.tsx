"use client";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import axios from "axios";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useBradescoIntegrationState } from "@/state-hooks/use-bradesco-integration-state";
import { createBradescoIntegration } from "@/lib/mutations/bradesco";
import type { TGetFinancialAccountsOutput } from "@/app/api/finances/financial-accounts/route";
import { getErrorMessage } from "@/lib/errors";
import { toast } from "sonner";

export default function NewBradescoIntegration({ closeModal, onSuccess }: { closeModal: () => void; onSuccess: () => void }) {
	const { state, updateIntegration } = useBradescoIntegrationState();
	const [webhook, setWebhook] = useState<string | null>(null);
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
			setWebhook(`${window.location.origin}${response.data.webhookPath}`);
			updateIntegration({ clientSecret: "", certificado: "", certificadoSenha: "" });
			onSuccess();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	return (
		<ResponsiveMenu
			menuTitle="Conectar Bradesco"
			menuDescription="Emita boletos com QR Pix na conta da sua empresa."
			menuActionButtonText={webhook ? "CONCLUIR" : "VALIDAR E CONECTAR"}
			menuCancelButtonText="FECHAR"
			actionFunction={() => (webhook ? closeModal() : mutation.mutate(state))}
			actionIsLoading={mutation.isPending}
			stateIsLoading={false}
			closeMenu={closeModal}
		>
			{webhook ? (
				<div className="flex flex-col gap-3">
					<p>Cadastre esta URL no portal Bradesco. Ela só aparece agora.</p>
					<p className="break-all text-sm">{webhook}</p>
					<Button variant="outline" onClick={() => void navigator.clipboard.writeText(webhook).then(() => toast.success("URL copiada."))}>
						Copiar URL
					</Button>
				</div>
			) : (
				<div className="flex flex-col gap-4 text-sm">
					<p>
						Tenha uma conta PJ, contrato de cobrança com indicadores 175 e 182, novo convênio para a API, chave Pix, certificado A1 com mais de 60 dias de
						validade e aplicativo próprio da empresa no portal (client ID e secret).
					</p>
					<p role="status">Produção aguarda confirmação do host e homologação do contrato pelo banco.</p>
					{(
						[
							["apelido", "Apelido"],
							["clientId", "Client ID"],
							["clientSecret", "Client secret"],
							["agencia", "Agência"],
							["conta", "Conta"],
							["carteira", "Carteira"],
							["negociacao", "Negociação (18 dígitos)"],
							["chavePix", "Chave Pix"],
							["certificadoSenha", "Senha do certificado"],
						] as const
					).map(([key, label]) => (
						<label className="flex flex-col gap-1" key={key}>
							{label}
							<Input
								autoComplete="off"
								type={key === "clientSecret" || key === "certificadoSenha" ? "password" : "text"}
								value={state[key]}
								onChange={(event) => updateIntegration({ [key]: event.target.value })}
							/>
						</label>
					))}
					<label className="flex flex-col gap-1">
						Ambiente
						<select value={state.ambiente} onChange={(event) => updateIntegration({ ambiente: event.target.value as "SANDBOX" | "PRODUCAO" })}>
							<option value="SANDBOX">Sandbox</option>
							<option value="PRODUCAO">Produção (aguarda homologação)</option>
						</select>
					</label>
					<label className="flex flex-col gap-1">
						Certificado A1 (.pfx)
						<Input
							type="file"
							accept=".pfx,.p12"
							onChange={(event) => {
								const file = event.target.files?.[0];
								if (!file) return;
								if (file.size > 2_000_000) {
									toast.error("Certificado deve ter até 2 MB.");
									return;
								}
								const reader = new FileReader();
								reader.onload = () => updateIntegration({ certificado: String(reader.result).split(",")[1] ?? "" });
								reader.readAsDataURL(file);
							}}
						/>
					</label>
					<label className="flex flex-col gap-1">
						Validade do certificado (confira no A1)
						<Input
							type="date"
							value={state.certificadoValidade.slice(0, 10)}
							onChange={(event) => updateIntegration({ certificadoValidade: event.target.value ? `${event.target.value}T23:59:59.000Z` : "" })}
						/>
					</label>
					<label className="flex flex-col gap-1">
						Conta bancária que recebe
						<select value={state.contaFinanceiraId} onChange={(event) => updateIntegration({ contaFinanceiraId: event.target.value })}>
							<option value="">Selecione</option>
							{accounts.data?.map((account) => (
								<option key={account.id} value={account.id}>
									{account.nome}
								</option>
							))}
						</select>
					</label>
					{accounts.isError ? <p role="alert">{getErrorMessage(accounts.error)}</p> : null}
					{(
						[
							["prazoVencimentoDias", "Vencimento em dias"],
							["diasLimitePagamentoAposVencimento", "Limite de dias após vencimento"],
							["multaPercentual", "Multa (%)"],
							["diasAposVencimentoParaEncargos", "Iniciar encargos após quantos dias"],
							["tarifaPorBoleto", "Tarifa fixa por boleto (opcional)"],
						] as const
					).map(([key, label]) => (
						<label className="flex flex-col gap-1" key={key}>
							{label}
							<Input
								type="number"
								min={0}
								step={key === "tarifaPorBoleto" || key === "multaPercentual" ? "0.01" : "1"}
								value={state.cobranca[key] ?? ""}
								onChange={(event) =>
									updateIntegration({
										cobranca: { ...state.cobranca, [key]: event.target.value === "" && key === "tarifaPorBoleto" ? null : Number(event.target.value) },
									})
								}
							/>
						</label>
					))}
					<label className="flex flex-col gap-1">
						Juros
						<select
							value={state.cobranca.juros.tipo}
							onChange={(event) =>
								updateIntegration({
									cobranca: { ...state.cobranca, juros: { ...state.cobranca.juros, tipo: event.target.value as "NENHUM" | "MENSAL" | "DIARIO" } },
								})
							}
						>
							<option value="NENHUM">Sem juros</option>
							<option value="MENSAL">Percentual mensal</option>
							<option value="DIARIO">Percentual diário</option>
						</select>
					</label>
					<label className="flex flex-col gap-1">
						Percentual de juros
						<Input
							type="number"
							min={0}
							max={100}
							step="0.00001"
							value={state.cobranca.juros.percentual}
							onChange={(event) =>
								updateIntegration({ cobranca: { ...state.cobranca, juros: { ...state.cobranca.juros, percentual: Number(event.target.value) } } })
							}
						/>
					</label>
					<label className="flex flex-col gap-1">
						Instruções
						<Input
							value={state.cobranca.instrucoes ?? ""}
							onChange={(event) => updateIntegration({ cobranca: { ...state.cobranca, instrucoes: event.target.value || null } })}
						/>
					</label>
				</div>
			)}
		</ResponsiveMenu>
	);
}
