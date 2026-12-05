"use client";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Input } from "@/components/ui/input";
import { formatNameAsInitials, formatToPhone } from "@/lib/formatting";
import { useClientsByIds, useClientsBySearch } from "@/lib/queries/clients";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import { Plus, Search, TriangleAlert, X } from "lucide-react";
import { useMemo } from "react";
import { AgentEditDialog, AgentNote, AgentOptionCards, AgentSection, type TAgentEditDialogControls } from "../design/agent-ui";
import { PeopleCheckIcon, PeopleIcon, PeopleTalkIcon, PeopleXIcon } from "../design/icons";

/** "Quem ele atende": todos, só uma lista ou todos menos uma lista. */
export function ScopeEditor({ agent, controls }: { agent: TUseInternalAiAgentState; controls: TAgentEditDialogControls }) {
	const { state, updateScope, toggleScopeClient } = agent;
	const { escopo } = state.agente;
	const selectedIds = escopo.clienteIds;
	const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
	const { data: selectedClients } = useClientsByIds({ clientIds: selectedIds });
	const { data: found, search, updateSearch, isLoading: isSearching } = useClientsBySearch({ initialSearch: "" });

	const listed = selectedIds.map((id) => selectedClients?.find((client) => client.id === id) ?? { id, nome: "Cliente", telefone: null });
	const results = (found ?? []).filter((client) => !selectedSet.has(client.id)).slice(0, 6);

	return (
		<AgentEditDialog
			icon={PeopleIcon}
			tone="blue"
			title="Quem o agente atende"
			description="Escolha quem conversa com ele. Quem fica de fora vai direto para a equipe."
			{...controls}
		>
			<AgentSection label="QUEM CONVERSA COM ELE">
				<AgentOptionCards
					label="Quem conversa com o agente"
					value={escopo.tipo}
					onChange={(tipo) => updateScope({ tipo })}
					options={[
						{ value: "TODOS", label: "Todos", description: "Todo cliente que escrever.", icon: PeopleIcon, tone: "blue" },
						{ value: "INCLUIR", label: "Só alguns", description: "Só os clientes da lista.", icon: PeopleCheckIcon, tone: "blue" },
						{ value: "EXCLUIR", label: "Todos menos alguns", description: "A lista fica sempre com a equipe.", icon: PeopleXIcon, tone: "blue" },
					]}
				/>
			</AgentSection>

			{escopo.tipo !== "TODOS" ? (
				<AgentSection
					label={escopo.tipo === "INCLUIR" ? "CLIENTES QUE ELE ATENDE" : "CLIENTES QUE FICAM COM A EQUIPE"}
					aside={selectedIds.length > 0 ? `${selectedIds.length} na lista` : undefined}
				>
					<div className="relative">
						<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
						<Input
							value={search}
							onChange={(event) => updateSearch(event.target.value)}
							placeholder="Buscar cliente por nome ou telefone"
							aria-label="Buscar cliente"
							className="pl-9"
						/>
					</div>

					{search.trim().length >= 2 ? (
						<div className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
							{isSearching ? <span className="px-4 py-3 text-xs text-muted-foreground">Buscando…</span> : null}
							{!isSearching && results.length === 0 ? (
								<span className="px-4 py-3 text-xs text-muted-foreground">Nenhum cliente encontrado fora da lista.</span>
							) : null}
							{results.map((client) => (
								<ClientRow key={client.id} nome={client.nome} telefone={client.telefone}>
									<Button
										type="button"
										variant="outline"
										size="sm"
										onClick={() => {
											toggleScopeClient(client.id);
											updateSearch("");
										}}
									>
										<Plus className="size-3.5" />
										ADICIONAR
									</Button>
								</ClientRow>
							))}
						</div>
					) : null}

					{listed.length > 0 ? (
						<div className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
							{listed.map((client) => (
								<ClientRow key={client.id} nome={client.nome} telefone={client.telefone}>
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										onClick={() => toggleScopeClient(client.id)}
										aria-label={`Tirar ${client.nome} da lista`}
									>
										<X className="size-4" />
									</Button>
								</ClientRow>
							))}
						</div>
					) : escopo.tipo === "INCLUIR" ? (
						<Callout.Root tone="warning">
							<Callout.Title>
								<TriangleAlert className="size-3.5" />
								ELE NÃO VAI ATENDER NINGUÉM
							</Callout.Title>
							<Callout.Description>Com a lista vazia, todas as conversas ficam com a equipe. Busque acima para adicionar clientes.</Callout.Description>
						</Callout.Root>
					) : (
						<div className="flex flex-col items-center gap-1 rounded-[10px] border border-dashed border-border px-4 py-6 text-center">
							<span className="text-sm font-medium">Ninguém na lista</span>
							<span className="text-xs text-muted-foreground">Busque acima para adicionar clientes.</span>
						</div>
					)}
				</AgentSection>
			) : null}

			<AgentNote icon={PeopleTalkIcon}>
				A mudança vale a partir da próxima mensagem, inclusive em conversas em andamento. Tirar um cliente devolve a conversa dele para a fila da equipe.
				O teste do agente funciona em qualquer modo.
			</AgentNote>
		</AgentEditDialog>
	);
}

function ClientRow({ nome, telefone, children }: { nome: string; telefone: string | null; children: React.ReactNode }) {
	return (
		<div className="flex items-center gap-3 px-4 py-2.5">
			<Avatar size="sm">
				<AvatarFallback className="text-[0.6rem]">{formatNameAsInitials(nome)}</AvatarFallback>
			</Avatar>
			<div className="flex min-w-0 grow flex-col">
				<span className="truncate text-sm font-medium">{nome}</span>
				{telefone ? <span className="text-xs text-muted-foreground">{formatToPhone(telefone)}</span> : null}
			</div>
			{children}
		</div>
	);
}
