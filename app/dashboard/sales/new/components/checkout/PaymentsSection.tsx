import { Button } from "@/components/ui/button";
import {
	DropdownMenuGroup,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InteractiveInput } from "@/components/ui/interactive-input";
import { formatDateAsLocale, formatDateOnInputChange } from "@/lib/formatting";
import { getPaymentInstallmentsOptions } from "@/lib/payments/defaults";
import { getTodayDateInputValue, isPaymentTerminalMethod } from "@/lib/payments/schemas";
import { type TPaymentTerminalListItem, usePaymentTerminals } from "@/lib/queries/payment-terminals";
import { formatToMoney } from "@/lib/formatting";
import { STORE_CREDIT_METHOD } from "@/lib/finances/store-credit/constants";
import type { TStoreCreditGuard } from "@/lib/hooks/use-store-credit-guard";
import { parseDecimalInput, useDecimalDraft } from "@/lib/hooks/use-decimal-draft";
import type { ClassifiedPayment } from "@/lib/sales/utils";
import type { TUseSaleState } from "@/state-hooks/use-sale-state";
import { SalePaymentMethodsOptions } from "@/utils/select-options";
import { CalendarClock, Check, CheckCheck, Clock, Landmark, Plus, Wallet, X } from "lucide-react";
import TerminalPicker from "./TerminalPicker";
import { useOnlinePaymentIntegrations } from "@/lib/queries/payment-charges";
import type { TGetPagarmeIntegrationsOutput } from "@/app/api/integrations/pagarme/route";
import { useBradescoIntegrations } from "@/lib/queries/bradesco";
import { useClientById } from "@/lib/queries/clients";
import { isValidCpfCnpj } from "@/lib/validation";

type PaymentsSectionProps = {
	saleState: TUseSaleState;
	// Modo edição: transações já efetivadas, exibidas travadas — nunca entram nos splits editáveis.
	pagamentosEfetivados?: Pick<ClassifiedPayment, "id" | "metodo" | "valor" | "parcela" | "totalParcelas">[];
	// Cobrança na maquininha só nasce na confirmação (não na edição de venda confirmada).
	allowTerminal?: boolean;
	// Liberação de fiado do cliente, avaliada pela tela (a mesma avaliação que decide a aprovação).
	storeCredit?: TStoreCreditGuard | null;
};

type PaymentCardProps = {
	saleState: TUseSaleState;
	payment: TUseSaleState["state"]["pagamentos"][number];
	terminals: TPaymentTerminalListItem[];
	integrations: TGetPagarmeIntegrationsOutput["data"];
	boletoBlockedReason?: string | null;
	storeCredit?: TStoreCreditGuard | null;
};

/**
 * Uma linha sob o cartão de fiado: quanto o cliente ainda pode pendurar, ou por que vai precisar da
 * liberação de um gestor. Só informa — editar o pagamento nunca é bloqueado aqui.
 */
function StoreCreditHint({ storeCredit }: { storeCredit: TStoreCreditGuard }) {
	if (storeCredit.status === "INATIVO") return null;
	if (storeCredit.status === "VERIFICANDO")
		return <p className="text-micro text-right text-muted-foreground">Verificando a liberação de fiado do cliente...</p>;
	if (storeCredit.status === "FALHOU") {
		return <p className="text-micro text-right text-muted-foreground">Não foi possível verificar a liberação de fiado. A finalização confere.</p>;
	}
	if (storeCredit.denialText) {
		return (
			<p className="text-micro rounded-md bg-warning-surface px-2 py-1 text-right font-semibold text-warning-surface-foreground">
				{storeCredit.denialText} A finalização pedirá a liberação de um gestor.
			</p>
		);
	}
	const limite = storeCredit.position?.fiadoLimite ?? null;
	return (
		<p className="text-micro text-right text-muted-foreground">
			{storeCredit.disponivel === null || limite === null
				? "Fiado sem limite para este cliente."
				: `Disponível: ${formatToMoney(storeCredit.disponivel)} de ${formatToMoney(limite)}`}
		</p>
	);
}

// Regra do MVP (docs/10, decisão 4): um único pagamento em cartão cobrindo o total. O motivo
// aparece no próprio botão em vez de sumir com ele — o operador entende o que precisa mudar.
function resolveTerminalBlockedReason(saleState: TUseSaleState, payment: PaymentCardProps["payment"]): string | null {
	if (!isPaymentTerminalMethod(payment.metodo)) return "A maquininha só cobra cartão de débito ou crédito.";
	if (saleState.paymentsToCharge.length > 1) return "A maquininha exige um único pagamento cobrindo o total da venda.";
	if (saleState.state.pagamentosEfetivadosTotal > 0) return "A maquininha não cobra vendas com pagamentos já recebidos.";
	if (Math.abs(payment.valor - saleState.valorAposEfetivados) > 0.01) return "O pagamento na maquininha precisa cobrir exatamente o total da venda.";
	return null;
}

function PaymentCard({ saleState, payment, terminals, integrations, storeCredit, boletoBlockedReason }: PaymentCardProps) {
	const paymentMethodConfig = saleState.organizationPaymentMethodsConfig[payment.metodo];
	const selectedMethod = SalePaymentMethodsOptions.find((method) => method.value === payment.metodo);
	const selectedForecastDate = payment.dataPrevisao ? new Date(payment.dataPrevisao) : undefined;
	const supportedMethodOptions = SalePaymentMethodsOptions.filter((method) => saleState.organizationPaymentMethodsConfig[method.value]?.suportado);
	const installmentOptions = getPaymentInstallmentsOptions(paymentMethodConfig);
	const shouldShowInstallments = installmentOptions.length > 0 && !payment.cobrancaRemota;
	// Conta financeira: só aparece nos métodos configurados como editáveis (ex.: PIX recebido em
	// conta diferente nas vendas B2B). A padrão já vem selecionada.
	const accountOptions = saleState.organizationFinancialAccounts;
	const shouldShowAccount = !payment.cobrancaRemota && (paymentMethodConfig?.contaFinanceiraEditavel ?? false) && accountOptions.length > 0;
	const selectedAccount = accountOptions.find((account) => account.id === payment.contaFinanceiraId);
	const terminalBlockedReason = terminals.length > 0 ? resolveTerminalBlockedReason(saleState, payment) : null;
	const shouldShowTerminal = !payment.cobrancaRemota && terminals.length > 0 && (isPaymentTerminalMethod(payment.metodo) || !!payment.dispositivoId);
	const isTerminalCharge = !!payment.dispositivoId;
	// RESTANTE acompanha o total sozinho (desconto, item, cupom); digitar o valor o torna FIXO.
	const isRemaining = payment.valorModo === "RESTANTE";
	const { display, setDraft } = useDecimalDraft(payment.valor);
	// "Usar restante" só onde há algo a resolver: falta cobrir, ou o excesso não é troco (fora do
	// dinheiro, onde o excesso é a nota entregue e o troco é legítimo).
	const canUseRemaining =
		!isRemaining && (saleState.valorRestante > 0.01 || (saleState.troco > 0 && !saleState.trocoCobertoPorDinheiro && payment.metodo !== "DINHEIRO"));
	return (
		<div className="w-full flex flex-col gap-2 rounded-lg border px-2 py-2">
			<div className="flex flex-wrap items-center gap-1.5 justify-between">
				<div className="flex items-center gap-1.5">
					<DropdownMenu>
						<DropdownMenuTrigger
							render={
								<Button
									disabled={!!payment.cobrancaRemota}
									variant={payment.efetivacaoTipo === "IMEDIATA" ? "success-light" : "warning-light"}
									size="fit"
									className="px-2 py-1 rounded-lg"
								>
									{payment.efetivacaoTipo === "IMEDIATA" ? <CheckCheck className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
								</Button>
							}
						/>
						<DropdownMenuContent>
							<DropdownMenuGroup>
								<DropdownMenuLabel>EFETIVAÇÃO</DropdownMenuLabel>
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							<DropdownMenuGroup>
								<DropdownMenuItem
									onClick={() =>
										saleState.updatePagamento(payment.id, {
											efetivacaoTipo: "IMEDIATA",
											dataPrevisao: getTodayDateInputValue(),
										})
									}
								>
									<CheckCheck className="w-3 h-3" />
									RECEBER AGORA
								</DropdownMenuItem>
								<DropdownMenuItem
									onClick={() =>
										saleState.updatePagamento(payment.id, {
											efetivacaoTipo: "PENDENTE",
											dataPrevisao: payment.dataPrevisao ?? getTodayDateInputValue(),
										})
									}
								>
									<Clock className="w-3 h-3" />
									RECEBER DEPOIS
								</DropdownMenuItem>
							</DropdownMenuGroup>
						</DropdownMenuContent>
					</DropdownMenu>

					<DropdownMenu>
						<DropdownMenuTrigger
							render={
								<Button disabled={!!payment.cobrancaRemota} variant="ghost" size="sm" className="flex items-center gap-1.5 uppercase text-xs">
									{selectedMethod?.icon ?? <Wallet className="w-4 h-4" />}
									{selectedMethod?.label ?? payment.metodo}
								</Button>
							}
						/>
						<DropdownMenuContent>
							<DropdownMenuGroup>
								<DropdownMenuLabel>MÉTODO</DropdownMenuLabel>
							</DropdownMenuGroup>
							<DropdownMenuSeparator />
							<DropdownMenuGroup>
								{supportedMethodOptions.map((method) => (
									<DropdownMenuItem key={method.value} onClick={() => saleState.updatePagamento(payment.id, { metodo: method.value })}>
										<div className="flex items-center gap-2 w-full justify-between">
											<div className="flex items-center gap-2">
												{method.icon}
												{method.label}
											</div>
											{method.value === payment.metodo ? <Check className="w-4 h-4" /> : null}
										</div>
									</DropdownMenuItem>
								))}
							</DropdownMenuGroup>
						</DropdownMenuContent>
					</DropdownMenu>
				</div>

				<div className="ml-auto flex items-center gap-1.5">
					{isRemaining ? (
						<span
							className="text-micro rounded-full bg-info-surface px-2 py-1 text-info-surface-foreground"
							title="Acompanha o total: muda sozinho quando o total muda."
						>
							RESTANTE
						</span>
					) : canUseRemaining ? (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							className="h-8 px-2 text-[0.7rem] font-bold"
							onClick={() => saleState.setPagamentoRestante(payment.id)}
						>
							USAR RESTANTE
						</Button>
					) : null}
					<label className="flex h-8 w-28 items-center gap-1 rounded-lg border border-border bg-card px-2 transition-colors focus-within:border-primary focus-within:ring-3 focus-within:ring-primary/15">
						<span className="text-[0.7rem] font-semibold text-muted-foreground">R$</span>
						<input
							inputMode="decimal"
							aria-label={`Valor do pagamento em ${selectedMethod?.label ?? payment.metodo}`}
							placeholder="0,00"
							value={display}
							onChange={(event) => {
								setDraft(event.target.value);
								saleState.updatePagamento(payment.id, { valor: parseDecimalInput(event.target.value) });
							}}
							onBlur={() => setDraft(null)}
							className="min-w-0 flex-1 bg-transparent text-right text-xs font-bold outline-none"
						/>
					</label>
					<Button type="button" variant="ghost-destructive" size="icon" className="h-8 w-8" onClick={() => saleState.removePagamento(payment.id)}>
						<X className="w-3 h-3" />
					</Button>
				</div>
			</div>
			{isRemaining && payment.valor <= 0.01 ? (
				<p className="text-micro text-right text-muted-foreground">Nada a cobrar: os outros pagamentos já cobrem o total.</p>
			) : null}
			{storeCredit && payment.metodo === STORE_CREDIT_METHOD ? <StoreCreditHint storeCredit={storeCredit} /> : null}
			{integrations.length > 0 ? (
				<label className="flex flex-wrap items-center justify-end gap-2 text-xs">
					Como cobrar
					<select
						aria-label="Como cobrar este pagamento"
						className="max-w-full rounded-md border bg-background p-2"
						value={
							payment.cobrancaRemota
								? `${payment.cobrancaRemota.integracaoId}:${payment.cobrancaRemota.metodosAceitos.length > 1 ? "ESCOLHE" : payment.cobrancaRemota.metodosAceitos[0]}`
								: "LOCAL"
						}
						onChange={(event) => {
							if (event.target.value === "LOCAL") {
								saleState.updatePagamento(payment.id, { cobrancaRemota: null, metodo: "PIX", efetivacaoTipo: "IMEDIATA" });
								return;
							}
							const [id, option] = event.target.value.split(":");
							const config = integrations.find((integration) => integration.id === id)?.configuracao;
							if (config?.tipo === "BRADESCO_COBRANCA") {
								if (boletoBlockedReason) return;
								const due = new Date();
								due.setDate(due.getDate() + config.cobranca.prazoVencimentoDias);
								const date = due.toISOString().slice(0, 10);
								saleState.updatePagamento(payment.id, {
									cobrancaRemota: { integracaoId: id, metodosAceitos: ["BOLETO", "PIX"], dataVencimento: `${date}T12:00:00.000Z` },
									metodo: "BOLETO",
									dispositivoId: null,
									efetivacaoTipo: "PENDENTE",
									totalParcelas: null,
									contaFinanceiraId: config.contaFinanceiraId,
									dataPrevisao: date,
								});
								return;
							}
							if (config?.tipo !== "PAGARME" && config?.tipo !== "STRIPE_CONNECT" && config?.tipo !== "ASAAS") return;
							const methods =
								option === "ESCOLHE" ? config.cobranca.metodos.filter((method) => method !== "BOLETO") : [option as "PIX" | "CARTAO_CREDITO" | "BOLETO"];
							saleState.updatePagamento(payment.id, {
								cobrancaRemota: { integracaoId: id, metodosAceitos: methods },
								metodo: methods.length === 1 ? methods[0] : "A_DEFINIR",
								dispositivoId: null,
								efetivacaoTipo: "PENDENTE",
								totalParcelas: null,
								contaFinanceiraId: null,
								dataPrevisao: getTodayDateInputValue(),
							});
						}}
					>
						<option value="LOCAL">Receber na loja</option>
						{integrations.flatMap((integration) =>
							integration.configuracao?.tipo === "PAGARME" ||
							integration.configuracao?.tipo === "STRIPE_CONNECT" ||
							integration.configuracao?.tipo === "ASAAS"
								? [
										(integration.configuracao.tipo === "STRIPE_CONNECT" || integration.configuracao.tipo === "ASAAS") &&
										integration.configuracao.cobranca.metodos.includes("BOLETO") ? (
											<option key={`${integration.id}:BOLETO`} value={`${integration.id}:BOLETO`}>
												Enviar link boleto · {integration.apelido}
											</option>
										) : null,
										integration.configuracao.cobranca.metodos.includes("PIX") ? (
											<option key={`${integration.id}:PIX`} value={`${integration.id}:PIX`}>
												Enviar link Pix · {integration.apelido}
											</option>
										) : null,
										integration.configuracao.cobranca.metodos.includes("CARTAO_CREDITO") ? (
											<option key={`${integration.id}:CARTAO_CREDITO`} value={`${integration.id}:CARTAO_CREDITO`}>
												Enviar link cartão · {integration.apelido}
											</option>
										) : null,
										integration.configuracao.tipo !== "ASAAS" &&
										integration.configuracao.cobranca.metodos.filter((method) => method !== "BOLETO").length > 1 ? (
											<option key={`${integration.id}:ESCOLHE`} value={`${integration.id}:ESCOLHE`}>
												Enviar link · cliente escolhe · {integration.apelido}
											</option>
										) : null,
									]
								: integration.configuracao?.tipo === "BRADESCO_COBRANCA"
									? [
											<option key={`${integration.id}:ESCOLHE`} value={`${integration.id}:ESCOLHE`} disabled={!!boletoBlockedReason}>
												Emitir boleto · {integration.apelido}
												{boletoBlockedReason ? ` · ${boletoBlockedReason}` : ""}
											</option>,
										]
									: [],
						)}
					</select>
				</label>
			) : null}
			{payment.cobrancaRemota?.metodosAceitos.includes("BOLETO") &&
			integrations.find((row) => row.id === payment.cobrancaRemota?.integracaoId)?.configuracao?.tipo === "BRADESCO_COBRANCA" ? (
				<label className="flex flex-col gap-1 text-xs">
					Vencimento do boleto
					<input
						type="date"
						value={payment.cobrancaRemota.dataVencimento?.slice(0, 10) ?? ""}
						onChange={(event) =>
							saleState.updatePagamento(payment.id, {
								cobrancaRemota: { ...payment.cobrancaRemota!, dataVencimento: `${event.target.value}T12:00:00.000Z` },
								dataPrevisao: event.target.value,
							})
						}
					/>
				</label>
			) : null}
			{boletoBlockedReason && integrations.some((row) => row.configuracao?.tipo === "BRADESCO_COBRANCA") ? (
				<p className="text-xs text-muted-foreground">
					{boletoBlockedReason}.{" "}
					<a
						className="underline"
						href={saleState.state.cliente ? `/dashboard/customers/${encodeURIComponent(saleState.state.cliente.id)}` : "/dashboard/customers?view=database"}
						target="_blank"
						rel="noreferrer"
					>
						Completar cadastro do cliente
					</a>
				</p>
			) : null}

			{shouldShowAccount || shouldShowInstallments || shouldShowTerminal || payment.efetivacaoTipo === "PENDENTE" ? (
				<div className="w-full flex flex-wrap justify-end items-center gap-x-3 gap-y-1">
					{/* Ordem do modificador mais estrutural para o mais temporal: onde cai → como divide → quando entra. */}
					{shouldShowTerminal ? (
						<TerminalPicker
							terminals={terminals}
							value={payment.dispositivoId}
							blockedReason={terminalBlockedReason}
							onChange={(dispositivoId) => saleState.updatePagamento(payment.id, { dispositivoId })}
						/>
					) : null}
					{shouldShowAccount ? (
						<DropdownMenu>
							<DropdownMenuTrigger
								render={
									<Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-[0.7rem] min-w-0">
										<Landmark className="w-3.5 h-3.5 shrink-0" />
										{/* O nome é dado do usuário: preserva a capitalização que a organização escreveu. */}
										<span className="truncate max-w-[11rem]">{selectedAccount?.nome ?? "DEFINIR CONTA"}</span>
									</Button>
								}
							/>
							<DropdownMenuContent align="end">
								<DropdownMenuGroup>
									<DropdownMenuLabel>CONTA FINANCEIRA</DropdownMenuLabel>
								</DropdownMenuGroup>
								<DropdownMenuSeparator />
								<DropdownMenuGroup>
									{accountOptions.map((account) => (
										<DropdownMenuItem key={account.id} onClick={() => saleState.updatePagamento(payment.id, { contaFinanceiraId: account.id })}>
											<div className="flex items-center gap-2 w-full justify-between">
												{account.nome}
												{account.id === payment.contaFinanceiraId ? <Check className="w-4 h-4" /> : null}
											</div>
										</DropdownMenuItem>
									))}
								</DropdownMenuGroup>
							</DropdownMenuContent>
						</DropdownMenu>
					) : null}
					{shouldShowInstallments ? (
						<DropdownMenu>
							<DropdownMenuTrigger
								render={
									<Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-[0.7rem]">
										{payment.totalParcelas ? `${payment.totalParcelas}x` : "PARCELAS"}
									</Button>
								}
							/>
							<DropdownMenuContent align="end">
								<DropdownMenuGroup>
									<DropdownMenuLabel>PARCELAMENTO</DropdownMenuLabel>
								</DropdownMenuGroup>
								<DropdownMenuSeparator />
								<DropdownMenuGroup>
									{installmentOptions.map((parcelas) => (
										<DropdownMenuItem key={parcelas} onClick={() => saleState.updatePagamento(payment.id, { totalParcelas: parcelas })}>
											<div className="flex items-center gap-2 w-full justify-between">
												<span>{parcelas}x</span>
												{payment.totalParcelas === parcelas ? <Check className="w-4 h-4" /> : null}
											</div>
										</DropdownMenuItem>
									))}
								</DropdownMenuGroup>
							</DropdownMenuContent>
						</DropdownMenu>
					) : null}
					{payment.efetivacaoTipo === "PENDENTE" && !isTerminalCharge ? (
						<InteractiveInput.Root>
							<InteractiveInput.Trigger>
								<Button type="button" variant="ghost" size="sm" className="h-8 gap-1.5 text-[0.7rem]">
									<CalendarClock className="w-3.5 h-3.5 text-amber-600" />
									{payment.dataPrevisao ? `PREVISÃO: ${formatDateAsLocale(payment.dataPrevisao)}` : "DEFINIR PREVISÃO"}
								</Button>
							</InteractiveInput.Trigger>
							<InteractiveInput.Content align="end">
								<InteractiveInput.DateContent
									value={selectedForecastDate}
									onChange={(nextDate) =>
										saleState.updatePagamento(payment.id, {
											dataPrevisao: formatDateOnInputChange(nextDate?.toISOString()) ?? null,
										})
									}
								/>
							</InteractiveInput.Content>
						</InteractiveInput.Root>
					) : null}
				</div>
			) : null}
		</div>
	);
}

export default function PaymentsSection({ saleState, pagamentosEfetivados, allowTerminal = true, storeCredit }: PaymentsSectionProps) {
	const supportedMethodOptions = SalePaymentMethodsOptions.filter((method) => saleState.organizationPaymentMethodsConfig[method.value]?.suportado);
	const hasSettledPayments = (pagamentosEfetivados?.length ?? 0) > 0;
	// Uma consulta por checkout; organização sem maquininha recebe lista vazia e nenhum controle novo.
	const { data: terminals = [] } = usePaymentTerminals({ enabled: allowTerminal });
	const { data: remoteIntegrations = [] } = useOnlinePaymentIntegrations(allowTerminal);
	const { data: boletoIntegrations = [] } = useBradescoIntegrations(allowTerminal);
	const { data: boletoClient } = useClientById({ id: boletoIntegrations.length ? (saleState.state.cliente?.id ?? "") : "" });
	const boletoBlockedReason = !saleState.state.cliente
		? "Selecione um cliente"
		: !isValidCpfCnpj(boletoClient?.cpfCnpj ?? "") ||
			  !boletoClient?.localizacaoLogradouro ||
			  !boletoClient.localizacaoNumero ||
			  !boletoClient.localizacaoBairro ||
			  !boletoClient.localizacaoCidade ||
			  !boletoClient.localizacaoEstado ||
			  !boletoClient.localizacaoCep
			? "Cliente precisa de CPF/CNPJ válido e endereço completo"
			: null;
	const hasTerminalCharge = saleState.state.pagamentos.some((payment) => payment.dispositivoId);

	return (
		<div className="bg-card border-border flex w-full flex-col gap-3 rounded-xl border px-3 py-3 shadow-2xs">
			<div className="flex items-center gap-1.5 justify-between">
				<div className="flex items-center gap-1.5">
					<Wallet className="w-4 h-4 text-foreground" />
					<h3 className="font-bold text-xs tracking-wide">PAGAMENTO</h3>
				</div>
				<Button
					type="button"
					size="fit"
					className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs"
					variant="ghost-brand"
					onClick={() => saleState.addPagamento({ metodo: supportedMethodOptions[0]?.value ?? "DINHEIRO" })}
				>
					<Plus className="w-4 h-4" /> ADICIONAR
				</Button>
			</div>

			{hasSettledPayments ? (
				<div className="flex flex-col gap-1.5">
					{pagamentosEfetivados?.map((payment) => {
						const methodLabel = SalePaymentMethodsOptions.find((method) => method.value === payment.metodo)?.label ?? payment.metodo;
						const installmentLabel = payment.parcela && payment.totalParcelas ? ` ${payment.parcela}/${payment.totalParcelas}` : "";
						return (
							<div key={payment.id} className="w-full flex items-center justify-between rounded-lg border border-green-600/25 bg-green-500/10 px-2 py-1.5">
								<div className="flex items-center gap-1.5 text-xs font-semibold text-green-700 dark:text-green-400 uppercase">
									<CheckCheck className="w-3 h-3 min-w-3 min-h-3" />
									{methodLabel}
									{installmentLabel} · JÁ RECEBIDO
								</div>
								<span className="text-xs font-bold text-green-700 dark:text-green-400">{formatToMoney(payment.valor)}</span>
							</div>
						);
					})}
					<p className="text-[11px] text-muted-foreground">Pagamentos já recebidos permanecem intactos e não podem ser alterados aqui.</p>
				</div>
			) : null}

			{saleState.state.pagamentos.length === 0 && !hasSettledPayments ? (
				supportedMethodOptions.length > 0 ? (
					<div className="rounded-lg border border-dashed p-3 flex flex-col gap-2.5">
						<div className="text-xs text-muted-foreground flex items-center gap-2">
							<CalendarClock className="w-4 h-4 min-w-4 min-h-4" />
							Nenhum pagamento adicionado. Toque em um método para adicionar o valor restante.
						</div>
						<div className="flex flex-wrap gap-1.5">
							{supportedMethodOptions.map((method) => (
								<Button
									key={method.value}
									type="button"
									variant="outline"
									size="fit"
									className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs"
									onClick={() => saleState.addPagamento({ metodo: method.value })}
								>
									{method.renderIcon("w-3.5 h-3.5")}
									{method.label}
								</Button>
							))}
						</div>
					</div>
				) : (
					<div className="rounded-lg border border-dashed p-4 text-xs text-muted-foreground flex items-center gap-2">
						<CalendarClock className="w-4 h-4 min-w-4 min-h-4" />
						Nenhum pagamento adicionado. Você pode registrar recebimento imediato ou previsto.
					</div>
				)
			) : null}

			{saleState.state.pagamentos.map((payment) => (
				<PaymentCard
					key={payment.id}
					saleState={saleState}
					payment={payment}
					terminals={allowTerminal ? terminals : []}
					integrations={allowTerminal ? [...remoteIntegrations, ...boletoIntegrations] : []}
					boletoBlockedReason={boletoBlockedReason}
					storeCredit={storeCredit}
				/>
			))}
			{hasTerminalCharge ? (
				<p className="text-[11px] text-muted-foreground">
					A venda será confirmada e a cobrança enviada para a maquininha. O pagamento fica pendente até a aprovação no terminal.
				</p>
			) : null}
		</div>
	);
}
