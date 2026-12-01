"use client";

import type { TGetPoiHubClientOutput } from "@/app/api/point-of-interaction/hub/client/route";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Section } from "@/components/ui/section";
import { getErrorMessage } from "@/lib/errors";
import { formatCashbackValue, formatNameAsInitials, formatToMoney, formatToPhone } from "@/lib/formatting";
import { createClientViaPointOfInteraction } from "@/lib/mutations/clients";
import { appRoutes } from "@/lib/navigation/routes";
import type { TPoiHubAccess } from "@/lib/point-of-interaction/hub-access";
import { usePoiHubClientById } from "@/lib/queries/poi-hub";
import { useClientsBySearch } from "@/lib/queries/clients";
import { cn } from "@/lib/utils";
import type { TPoiIdentificationKeyEnum } from "@/schemas/enums";
import { useMutation } from "@tanstack/react-query";
import dayjs from "dayjs";
import { ChevronRight, Clock3, ExternalLink, Loader2, Search, ShoppingCart, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";

type TPoiHubClient = TGetPoiHubClientOutput["data"];
export type TPoiHubTransactionClient = { telefone: string; cpfCnpj: string | null };

type TRecentClient = { id: string; nome: string };
const RECENT_CLIENTS_LIMIT = 4;

function recentClientsStorageKey(orgId: string) {
	return `poi-hub-recent-clients:${orgId}`;
}

function readRecentClients(orgId: string): TRecentClient[] {
	try {
		const raw = window.localStorage.getItem(recentClientsStorageKey(orgId));
		const parsed = raw ? (JSON.parse(raw) as TRecentClient[]) : [];
		return Array.isArray(parsed) ? parsed.slice(0, RECENT_CLIENTS_LIMIT) : [];
	} catch {
		return [];
	}
}

function writeRecentClients(orgId: string, clients: TRecentClient[]) {
	try {
		window.localStorage.setItem(recentClientsStorageKey(orgId), JSON.stringify(clients.slice(0, RECENT_CLIENTS_LIMIT)));
	} catch {
		// Conveniência: sem storage (aba anônima, bloqueio), a lista só não persiste.
	}
}

function describeCouponBenefit(coupon: TPoiHubClient["cupons"][number]) {
	const value = coupon.beneficioValor ?? 0;
	if (coupon.beneficioTipo === "DESCONTO_PERCENTUAL") return `${value}% de desconto`;
	if (coupon.beneficioTipo === "DESCONTO_FIXO") return `${formatToMoney(value)} de desconto`;
	if (coupon.beneficioTipo === "PRECO_FIXO") return `Preço especial de ${formatToMoney(value)}`;
	if (coupon.beneficioTipo === "BRINDE") return "Brinde";
	if (coupon.beneficioTipo === "FRETE_GRATIS") return "Frete grátis";
	return coupon.titulo;
}

/** Um termo só de dígitos (com máscara ou não) é telefone ou documento; o resto é nome. */
function seedFromSearchTerm(term: string, identificationKey: TPoiIdentificationKeyEnum) {
	const digits = term.replace(/\D/g, "");
	const isNumeric = digits.length >= 8 && digits.length === term.replace(/[\s().-]/g, "").length;
	if (!isNumeric) return { nome: term.trim(), telefone: "", cpfCnpj: "" };
	if (identificationKey === "CPF_CNPJ" && (digits.length === 11 || digits.length === 14)) return { nome: "", telefone: "", cpfCnpj: digits };
	return { nome: "", telefone: formatToPhone(digits), cpfCnpj: "" };
}

type PoiHubQuickSignupProps = {
	orgId: string;
	identificationKey: TPoiIdentificationKeyEnum;
	seed: { nome: string; telefone: string; cpfCnpj: string };
	title: string;
	onCreated: (client: { id: string; nome: string; telefone: string; cpfCnpj: string | null }, startTransaction: boolean) => void;
	onCancel: () => void;
};

/**
 * Cadastro rápido pelo `POST /api/point-of-interaction/new-client`: o mesmo do kiosk, então o
 * cliente já entra no clube (saldo zerado), com canal "PONTO DE INTERAÇÃO" e a mesma regra que barra
 * cadastro repetido pela chave de identificação da organização.
 */
function PoiHubQuickSignup({ orgId, identificationKey, seed, title, onCreated, onCancel }: PoiHubQuickSignupProps) {
	const [nome, setNome] = useState(seed.nome);
	const [telefone, setTelefone] = useState(seed.telefone);
	const [cpfCnpj, setCpfCnpj] = useState(seed.cpfCnpj);
	const [marketingConsent, setMarketingConsent] = useState(false);
	const documentRequired = identificationKey === "CPF_CNPJ";

	const { mutate, isPending, variables } = useMutation({
		mutationKey: ["poi-hub-create-client"],
		mutationFn: (startTransaction: boolean) =>
			createClientViaPointOfInteraction({
				orgId,
				client: { nome: nome.trim(), telefone, cpfCnpj: cpfCnpj.trim() || null, dataNascimento: null, autorVendedorId: null },
				marketingConsent,
			}).then((response) => ({ response, startTransaction })),
		onSuccess: ({ response, startTransaction }) => {
			toast.success(response.message);
			onCreated({ id: response.data.insertedClientId, nome: nome.trim(), telefone, cpfCnpj: cpfCnpj.trim() || null }, startTransaction);
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	const phoneComplete = telefone.replace(/\D/g, "").length >= 10;
	const documentComplete = !documentRequired || [11, 14].includes(cpfCnpj.replace(/\D/g, "").length);
	const canSubmit = nome.trim().length > 1 && phoneComplete && documentComplete && !isPending;

	return (
		<div className="flex flex-col gap-3 rounded-lg border border-dashed border-border p-3">
			<div className="flex items-center gap-2.5">
				<span className="flex h-9 w-9 min-w-9 items-center justify-center rounded-full bg-muted" aria-hidden="true">
					<UserPlus className="h-4 w-4" />
				</span>
				<div className="flex flex-col">
					<h3 className="text-sm font-bold">{title}</h3>
					<span className="text-[0.7rem] text-muted-foreground">O cliente entra no clube de benefícios com saldo zerado.</span>
				</div>
			</div>
			<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
				<label className="flex flex-col gap-1">
					<span className="text-[0.65rem] font-semibold uppercase">Nome</span>
					<Input value={nome} onChange={(event) => setNome(event.target.value)} placeholder="Nome do cliente" />
				</label>
				<label className="flex flex-col gap-1">
					<span className="text-[0.65rem] font-semibold uppercase">Telefone</span>
					<Input value={telefone} onChange={(event) => setTelefone(formatToPhone(event.target.value))} placeholder="(00) 00000-0000" inputMode="tel" />
				</label>
				<label className="flex flex-col gap-1">
					<span className="text-[0.65rem] font-semibold uppercase">CPF/CNPJ {documentRequired ? null : <span className="font-normal normal-case text-muted-foreground">(opcional)</span>}</span>
					<Input value={cpfCnpj} onChange={(event) => setCpfCnpj(event.target.value)} placeholder="Somente números" inputMode="numeric" />
				</label>
			</div>
			<label className="flex items-center gap-2 text-xs">
				<Checkbox checked={marketingConsent} onCheckedChange={(checked) => setMarketingConsent(checked === true)} />
				Aceita receber ofertas e avisos de saldo pelo WhatsApp
			</label>
			<div className="flex flex-wrap items-center justify-end gap-2">
				<Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={isPending}>
					CANCELAR
				</Button>
				<Button type="button" variant="outline" size="sm" onClick={() => mutate(false)} disabled={!canSubmit}>
					{isPending && variables === false ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
					SÓ CADASTRAR
				</Button>
				<Button type="button" size="sm" onClick={() => mutate(true)} disabled={!canSubmit}>
					{isPending && variables === true ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShoppingCart className="h-3.5 w-3.5" />}
					CADASTRAR E INICIAR TRANSAÇÃO
				</Button>
			</div>
		</div>
	);
}

function PoiHubClientCard({ client, onNewTransaction }: { client: TPoiHubClient; onNewTransaction: (client: TPoiHubTransactionClient) => void }) {
	const { cliente, cashback, historico, terminologia } = client;
	const metaParts = [
		cliente.telefone ? formatToPhone(cliente.telefone) : null,
		cliente.dataInsercao ? `cliente desde ${dayjs(cliente.dataInsercao).format("MM/YYYY")}` : null,
		historico.qtdeCompras > 0 ? `${historico.qtdeCompras} ${historico.qtdeCompras === 1 ? "compra" : "compras"}` : "sem compras",
		historico.qtdeCompras > 0 ? `ticket médio ${formatToMoney(historico.ticketMedio)}` : null,
		historico.ultimaCompraData ? `última compra ${dayjs(historico.ultimaCompraData).format("DD/MM")}` : null,
	].filter(Boolean);

	return (
		<div className="flex flex-col gap-3 rounded-lg border border-border p-3">
			<div className="flex flex-wrap items-center gap-2.5">
				<span className="flex h-9 w-9 min-w-9 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary" aria-hidden="true">
					{formatNameAsInitials(cliente.nome)}
				</span>
				<div className="flex min-w-0 flex-[1_1_220px] flex-col gap-0.5">
					<div className="flex flex-wrap items-center gap-1.5">
						<h3 className="text-sm font-bold">{cliente.nome}</h3>
						{cliente.analiseRFMTitulo ? (
							<span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-px text-[0.65rem] font-bold text-primary">{cliente.analiseRFMTitulo}</span>
						) : null}
					</div>
					<span className="text-[0.7rem] text-muted-foreground">{metaParts.join(" · ")}</span>
				</div>
				<div className="flex flex-wrap gap-1.5">
					<Button variant="outline" size="sm" asChild>
						<Link href={appRoutes.customers.details(cliente.id)}>
							<ExternalLink className="h-3.5 w-3.5" />
							FICHA DO CLIENTE
						</Link>
					</Button>
					<Button size="sm" onClick={() => onNewTransaction({ telefone: cliente.telefone ?? "", cpfCnpj: cliente.cpfCnpj })}>
						<ShoppingCart className="h-3.5 w-3.5" />
						NOVA TRANSAÇÃO
					</Button>
				</div>
			</div>

			<div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
				<div className="flex flex-col gap-1 rounded-lg border border-brand/35 bg-warning-surface px-3 py-2.5">
					<span className="text-[0.65rem] font-semibold uppercase text-warning-surface-foreground">Saldo de cashback</span>
					<span className="text-xl font-bold leading-tight">{formatCashbackValue(cashback.saldoDisponivel, terminologia)}</span>
					{cashback.expirando.valor > 0 && cashback.expirando.proximaExpiracaoData ? (
						<span className="flex items-center gap-1 text-[0.7rem] font-semibold text-warning-surface-foreground">
							<Clock3 className="h-3 w-3" />
							{formatCashbackValue(cashback.expirando.valor, terminologia)} expiram a partir de {dayjs(cashback.expirando.proximaExpiracaoData).format("DD/MM")}
						</span>
					) : null}
					<span className="mt-auto text-[0.65rem] text-muted-foreground">
						Acumulado {formatCashbackValue(cashback.totalAcumulado, terminologia)} · usado {formatCashbackValue(cashback.totalResgatado, terminologia)}
					</span>
				</div>

				<div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2.5">
					<span className="text-[0.65rem] font-semibold uppercase text-muted-foreground">Cupons disponíveis · {client.cupons.length}</span>
					{client.cupons.length === 0 ? <span className="text-xs text-muted-foreground">Nenhum cupom para este cliente.</span> : null}
					{client.cupons.slice(0, 3).map((coupon) => (
						<div key={coupon.id} className="flex flex-wrap items-baseline gap-1.5">
							{coupon.codigo ? (
								<span className="rounded-md border border-dashed border-brand px-1.5 text-[0.7rem] font-bold text-warning-surface-foreground">{coupon.codigo}</span>
							) : null}
							<span className="text-xs">
								{describeCouponBenefit(coupon)}
								{coupon.vigenciaFim ? ` · até ${dayjs(coupon.vigenciaFim).format("DD/MM")}` : ""}
							</span>
						</div>
					))}
				</div>

				<div className="flex flex-col gap-1.5 rounded-lg border border-border px-3 py-2.5">
					<span className="text-[0.65rem] font-semibold uppercase text-muted-foreground">Recompensas</span>
					{client.recompensas.length === 0 ? <span className="text-xs text-muted-foreground">Nenhuma recompensa no catálogo.</span> : null}
					{client.recompensas.map((prize) => (
						<div key={prize.id} className="flex flex-col gap-1">
							<div className="flex items-center gap-1.5 text-xs">
								<span className="min-w-0 flex-1 truncate">
									{prize.titulo} · {formatCashbackValue(prize.valor, terminologia)}
								</span>
								{prize.disponivel ? (
									<span className="text-[0.65rem] font-bold text-green-700 dark:text-green-400">DISPONÍVEL</span>
								) : (
									<span className="text-[0.65rem] text-muted-foreground">faltam {formatCashbackValue(prize.valorFaltante, terminologia)}</span>
								)}
							</div>
							{!prize.disponivel ? (
								<div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
									<div className="h-full rounded-full bg-chart-2" style={{ width: `${Math.min(100, (cashback.saldoDisponivel / prize.valor) * 100)}%` }} />
								</div>
							) : null}
						</div>
					))}
				</div>

				<div className="flex flex-col gap-1 rounded-lg border border-border px-3 py-2.5">
					<div className="flex items-center justify-between">
						<span className="text-[0.65rem] font-semibold uppercase text-muted-foreground">Últimas movimentações</span>
						{/* O extrato é a aba CASHBACK da ficha; sem o parâmetro a ficha abre em ESTATÍSTICAS. */}
						<Link href={`${appRoutes.customers.details(cliente.id)}?tab=cashback`} className="text-[0.7rem] font-semibold text-primary hover:underline">
							Extrato
						</Link>
					</div>
					{client.movimentacoes.length === 0 ? <span className="text-xs text-muted-foreground">Nenhuma movimentação de saldo.</span> : null}
					{client.movimentacoes.map((movement) => (
						<div key={movement.id} className="flex items-center gap-2 text-xs">
							<span className="w-10 text-muted-foreground">{dayjs(movement.data).format("DD/MM")}</span>
							<span className="min-w-0 flex-1 truncate">
								{movement.recompensaDescricao ?? (movement.vendaValorTotal != null ? `Venda ${formatToMoney(movement.vendaValorTotal)}` : "Movimentação")}
							</span>
							{movement.saldoUsado > 0 ? (
								<span className="font-semibold text-violet-700 dark:text-violet-300">− {formatCashbackValue(movement.saldoUsado, terminologia)}</span>
							) : (
								<span className="font-semibold text-green-700 dark:text-green-400">+ {formatCashbackValue(movement.cashbackGerado, terminologia)}</span>
							)}
						</div>
					))}
				</div>
			</div>
		</div>
	);
}

type PoiHubClientLookupProps = {
	orgId: string;
	access: Pick<TPoiHubAccess, "consultarClientes" | "cadastrarClientes">;
	identificationKey: TPoiIdentificationKeyEnum;
	/** Pedido de cadastro vindo do botão "Cadastrar cliente" do topo; um número novo reabre o formulário. */
	signupRequest: number;
	onNewTransaction: (client: TPoiHubTransactionClient | null) => void;
};

export function PoiHubClientLookup({ orgId, access, identificationKey, signupRequest, onNewTransaction }: PoiHubClientLookupProps) {
	const { search, debouncedSearch, isSearchPending, updateSearch, data: results = [], isFetching } = useClientsBySearch({});
	const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
	const [recentClients, setRecentClients] = useState<TRecentClient[]>([]);
	const [manualSignup, setManualSignup] = useState(false);
	const { data: client, isLoading: isLoadingClient, isError, error } = usePoiHubClientById({ clientId: selectedClientId });

	useEffect(() => setRecentClients(readRecentClients(orgId)), [orgId]);
	useEffect(() => {
		if (signupRequest > 0) setManualSignup(true);
	}, [signupRequest]);

	function selectClient(entry: TRecentClient) {
		setSelectedClientId(entry.id);
		setManualSignup(false);
		updateSearch("");
		setRecentClients((prev) => {
			const next = [entry, ...prev.filter((item) => item.id !== entry.id)].slice(0, RECENT_CLIENTS_LIMIT);
			writeRecentClients(orgId, next);
			return next;
		});
	}

	const searching = debouncedSearch.length >= 2;
	const searchSettled = searching && !isSearchPending && !isFetching;
	const showResults = searching && results.length > 0;
	const showNoResultSignup = access.cadastrarClientes && searchSettled && results.length === 0;

	if (!access.consultarClientes) return null;

	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon>
					<Search />
				</Section.Icon>
				<Section.Title>Consultar cliente</Section.Title>
				<Section.Actions>
					<Button variant="ghost" size="sm" asChild>
						<Link href={appRoutes.customers.root()}>
							TODOS OS CLIENTES
							<ChevronRight className="h-3.5 w-3.5" />
						</Link>
					</Button>
				</Section.Actions>
				<p className="basis-full text-[0.65rem] text-muted-foreground">Saldo, cupons e recompensas do cliente antes de registrar a transação.</p>
			</Section.Header>
			<Section.Body>
				<div className="flex flex-wrap items-center gap-3">
					<div className="relative w-full max-w-lg">
						<Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
						<Input
							aria-label="Buscar cliente por nome, telefone ou CPF"
							value={search}
							onChange={(event) => updateSearch(event.target.value)}
							placeholder="Nome, telefone ou CPF"
							className="pl-9"
						/>
						{searching && (isSearchPending || isFetching) ? (
							<Loader2 className="absolute top-1/2 right-3 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden="true" />
						) : null}
					</div>
					{recentClients.length > 0 ? (
						<div className="flex flex-wrap items-center gap-1.5">
							<span className="text-[0.7rem] text-muted-foreground">Recentes</span>
							{recentClients.map((recent) => (
								<button
									key={recent.id}
									type="button"
									onClick={() => selectClient(recent)}
									className={cn(
										"h-7 rounded-full border border-border px-2.5 text-xs font-medium transition-colors hover:bg-muted",
										recent.id === selectedClientId && "border-primary/40 bg-primary/10 text-primary",
									)}
								>
									{recent.nome}
								</button>
							))}
						</div>
					) : null}
				</div>

				{showResults ? (
					<ul className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border">
						{results.map((result) => (
							<li key={result.id}>
								<button
									type="button"
									onClick={() => selectClient({ id: result.id, nome: result.nome })}
									className="flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-muted/60"
								>
									<span className="flex h-7 w-7 min-w-7 items-center justify-center rounded-full bg-primary/10 text-[0.65rem] font-bold text-primary" aria-hidden="true">
										{formatNameAsInitials(result.nome)}
									</span>
									<span className="min-w-0 flex-1 truncate text-sm font-medium">{result.nome}</span>
									<span className="text-xs text-muted-foreground">{result.telefone ? formatToPhone(result.telefone) : (result.cpfCnpj ?? "")}</span>
								</button>
							</li>
						))}
					</ul>
				) : null}

				{searchSettled && results.length === 0 && !access.cadastrarClientes ? (
					<p className="text-xs text-muted-foreground">Nenhum cliente encontrado para "{debouncedSearch}".</p>
				) : null}

				{showNoResultSignup || (manualSignup && access.cadastrarClientes) ? (
					<PoiHubQuickSignup
						// Um termo novo é um formulário novo, com o termo como ponto de partida.
						key={showNoResultSignup ? `busca:${debouncedSearch}` : `manual:${signupRequest}`}
						orgId={orgId}
						identificationKey={identificationKey}
						seed={showNoResultSignup ? seedFromSearchTerm(debouncedSearch, identificationKey) : { nome: "", telefone: "", cpfCnpj: "" }}
						title={showNoResultSignup ? `Nenhum cliente encontrado para "${debouncedSearch}"` : "Cadastrar cliente"}
						onCreated={(created, startTransaction) => {
							selectClient({ id: created.id, nome: created.nome });
							if (startTransaction) onNewTransaction({ telefone: created.telefone, cpfCnpj: created.cpfCnpj });
						}}
						onCancel={() => {
							setManualSignup(false);
							updateSearch("");
						}}
					/>
				) : null}

				{!searching && !manualSignup && selectedClientId ? (
					isLoadingClient ? (
						<div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
							<Loader2 className="h-4 w-4 animate-spin" /> Carregando cliente...
						</div>
					) : isError ? (
						<p className="py-2 text-sm text-destructive">{getErrorMessage(error)}</p>
					) : client ? (
						<PoiHubClientCard client={client} onNewTransaction={onNewTransaction} />
					) : null
				) : null}

				{!searching && !manualSignup && !selectedClientId ? (
					<p className="text-xs text-muted-foreground">Busque um cliente para ver saldo, cupons e recompensas antes de registrar.</p>
				) : null}
			</Section.Body>
		</Section.Root>
	);
}
