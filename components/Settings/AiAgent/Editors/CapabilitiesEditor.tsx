"use client";

import { CHAT_PRIORITY_LABEL } from "@/components/Chats/Board/config";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { appRoutes } from "@/lib/navigation/routes";
import type { TGetAiAgentOutput } from "@/app/api/ai-agents/route";
import { ChatAssignmentPriorityEnum } from "@/schemas/enums";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import {
	AgentEditDialog,
	AgentNote,
	AgentRadioList,
	AgentSection,
	AgentSegmented,
	AgentToggleItem,
	AgentToggleRow,
	type TAgentEditDialogControls,
} from "../design/agent-ui";
import {
	CatalogIcon,
	ChatAlertIcon,
	CoinsIcon,
	CouponIcon,
	HeadsetIcon,
	PriceTagIcon,
	QuoteIcon,
	ReceiptIcon,
	ShieldIcon,
	ToolboxIcon,
} from "../design/icons";
import { describeHandoffTargets } from "./handoff-summary";

type TCatalogReadiness = NonNullable<TGetAiAgentOutput["data"]>["diagnosticoComercial"];
type TRecipient = { id: string; nome: string; podeReceber: boolean };

type CapabilitiesEditorProps = {
	agent: TUseInternalAiAgentState;
	controls: TAgentEditDialogControls;
	catalog: TCatalogReadiness;
	recipients: TRecipient[] | undefined;
	/** Abre "Para quem ele passa" sem perder o que já mudou aqui. */
	onAdjustHandoff: () => void;
};

/**
 * "O que o agente pode fazer": cada ferramenta é um item com chave, e os ajustes dela só aparecem
 * com ela ligada. Os grupos seguem o que o cliente pede (venda, relacionamento, equipe) e a cor diz
 * o peso: azul consulta, dourado mexe com dinheiro, neutro é a equipe, vermelho tira a conversa do
 * agente sem resposta.
 */
export function CapabilitiesEditor({ agent, controls, catalog, recipients, onAdjustHandoff }: CapabilitiesEditorProps) {
	const { state, toggleTool, updatePrices, updateStock, updateQuotes, updateTriageSettings } = agent;
	const { ferramentas, comercial, triagem } = state.agente.capacidades;
	const isOn = (name: keyof typeof ferramentas) => ferramentas[name]?.habilitada === true;
	const stockHidden = comercial.estoque.visibilidade === "OCULTO";
	const handoffOn = isOn("atendimento.transferir_para_humano");
	const pendingItems = catalog.itensAtivos - catalog.aptos;
	const handoffTargets = describeHandoffTargets(state.agente.capacidades.transferencia, recipients);

	return (
		<AgentEditDialog
			icon={ToolboxIcon}
			tone="blue"
			title="O que o agente pode fazer"
			description="Ligue o que o cliente pode perguntar. Os ajustes de cada item só aparecem quando ele está ligado."
			{...controls}
		>
			<AgentSection label="VENDA">
				<AgentToggleItem
					icon={CatalogIcon}
					tone="blue"
					title="Catálogo de produtos"
					quote="Vocês têm esse produto? Quanto custa?"
					checked={isOn("produtos.consultar")}
					onCheckedChange={(checked) => toggleTool("produtos.consultar", checked)}
				>
					<AgentToggleRow
						icon={PriceTagIcon}
						tone="gold"
						title="Informar preço de venda"
						description={
							isOn("orcamentos.criar")
								? "Necessário para criar orçamentos."
								: comercial.precos.visiveis
									? "Ele diz o preço de cada item consultado."
									: "Desligado, ele consulta o catálogo sem dizer valores."
						}
						checked={comercial.precos.visiveis}
						// Orçamento sem preço não existe: com orçamentos ligados, a chave fica presa.
						disabled={isOn("orcamentos.criar")}
						onCheckedChange={(checked) => updatePrices({ visiveis: checked })}
					/>
					<AgentRadioList
						legend="Sobre estoque, ele diz"
						value={comercial.estoque.visibilidade}
						onChange={(visibilidade) => updateStock({ visibilidade })}
						options={[
							{ value: "OCULTO", label: "Nada", description: "A equipe confirma a disponibilidade." },
							{ value: "DISPONIBILIDADE", label: "Se tem ou não", description: "Sem dizer quantas unidades." },
							{ value: "QUANTIDADE", label: "A quantidade exata", description: "Útil para atacado e encomendas." },
						]}
					/>
					{catalog.itensAtivos > 0 && pendingItems > 0 ? (
						<Callout.Root tone="warning">
							<Callout.Title>
								<TriangleAlert className="size-3.5" />
								{catalog.aptos} de {catalog.itensAtivos} itens prontos
							</Callout.Title>
							<Callout.Description>
								{describeCatalogGaps(catalog)}{" "}
								<Link href={appRoutes.catalog.products()} className="font-medium underline underline-offset-2">
									Ver itens
								</Link>
							</Callout.Description>
						</Callout.Root>
					) : null}
				</AgentToggleItem>

				<AgentToggleItem
					icon={QuoteIcon}
					tone="gold"
					title="Criar orçamentos"
					quote="Me manda um orçamento desses dois itens."
					checked={isOn("orcamentos.criar")}
					onCheckedChange={(checked) => toggleTool("orcamentos.criar", checked)}
				>
					<p className="text-xs text-muted-foreground">
						O orçamento não confirma a venda nem reserva estoque. Ligar orçamentos liga também o preço de venda.
					</p>
					<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<AgentRadioList
							legend="Se o pedido passar do estoque"
							value={comercial.estoque.excedente}
							onChange={(excedente) => updateStock({ excedente })}
							options={[
								{ value: "PERMITIR", label: "Seguir sem conferir" },
								// Avisar exige que o agente possa falar de estoque: a opção sai da lista em vez de
								// ser rebaixada em silêncio depois da escolha.
								...(stockHidden ? [] : [{ value: "AVISAR" as const, label: "Criar e avisar o cliente" }]),
								{ value: "BLOQUEAR", label: "Não criar o orçamento" },
							]}
						/>
						<AgentRadioList
							legend="Se um item não puder entrar"
							value={comercial.orcamentos.bloqueio}
							onChange={(bloqueio) => updateQuotes({ bloqueio })}
							options={[
								{ value: "TRANSFERIR", label: "Passar para a equipe", description: handoffOn ? undefined : "Liga também “Passar para a equipe”." },
								{ value: "INFORMAR", label: "Avisar que não tem" },
							]}
						/>
					</div>
				</AgentToggleItem>
			</AgentSection>

			<AgentSection label="RELACIONAMENTO">
				<AgentToggleItem
					icon={ReceiptIcon}
					tone="blue"
					title="Histórico de compras"
					quote="Qual foi o produto que eu levei da última vez?"
					checked={isOn("clientes.consultar_compras")}
					onCheckedChange={(checked) => toggleTool("clientes.consultar_compras", checked)}
				/>
				<AgentToggleItem
					icon={CoinsIcon}
					tone="gold"
					title="Cashback"
					quote="Quanto eu tenho de saldo?"
					description="Precisa de um programa de cashback ativo."
					checked={isOn("cashback.consultar")}
					onCheckedChange={(checked) => toggleTool("cashback.consultar", checked)}
				/>
				<AgentToggleItem
					icon={CouponIcon}
					tone="gold"
					title="Cupons"
					quote="O meu cupom ainda vale?"
					checked={isOn("cupons.consultar")}
					onCheckedChange={(checked) => toggleTool("cupons.consultar", checked)}
				/>
			</AgentSection>

			<AgentSection label="EQUIPE">
				<AgentToggleItem
					icon={HeadsetIcon}
					tone="neutral"
					title="Passar para a equipe"
					quote="Quero falar com uma pessoa."
					description={handoffOn ? undefined : "Desligado, quem pedir uma pessoa fica sem resposta até alguém da equipe abrir a conversa."}
					checked={handoffOn}
					onCheckedChange={(checked) => toggleTool("atendimento.transferir_para_humano", checked)}
				>
					<div className="flex flex-wrap items-center gap-3">
						<div className="flex min-w-0 grow basis-48 flex-col gap-0.5">
							<span className="text-sm font-bold tracking-tight">{handoffTargets.title}</span>
							{handoffTargets.detail ? <span className="text-xs leading-relaxed text-muted-foreground">{handoffTargets.detail}</span> : null}
						</div>
						<Button type="button" variant="outline" size="sm" onClick={onAdjustHandoff}>
							AJUSTAR
						</Button>
					</div>

					<AgentToggleRow
						icon={ChatAlertIcon}
						tone="red"
						title="Reclamações vão direto, sem ele responder"
						description="Também negociações e mensagens para alguém da equipe."
						checked={triagem.habilitada && triagem.handoffDireto}
						onCheckedChange={(checked) => updateTriageSettings({ handoffDireto: checked, ...(checked ? { habilitada: true } : {}) })}
					/>
					{triagem.habilitada && triagem.handoffDireto ? (
						<div className="flex flex-col gap-2 pl-11">
							<span className="text-[10px] font-bold tracking-wide text-muted-foreground">PRIORIDADE DESSAS CONVERSAS</span>
							<AgentSegmented
								label="Prioridade das reclamações encaminhadas"
								value={triagem.prioridadeReclamacao}
								onChange={(prioridadeReclamacao) => updateTriageSettings({ prioridadeReclamacao })}
								options={ChatAssignmentPriorityEnum.options.map((prioridade) => ({ value: prioridade, label: CHAT_PRIORITY_LABEL[prioridade] }))}
							/>
							{triagem.prioridadeReclamacao === null ? (
								<span className="text-xs text-muted-foreground">Sem escolha, a conversa mantém a prioridade que já tinha.</span>
							) : null}
						</div>
					) : null}
				</AgentToggleItem>
			</AgentSection>

			<AgentNote icon={ShieldIcon}>Ele nunca informa custo, margem ou markup ao cliente.</AgentNote>
		</AgentEditDialog>
	);
}

function describeCatalogGaps(catalog: TCatalogReadiness) {
	const gaps: string[] = [];
	if (catalog.semPreco > 0) gaps.push(`${catalog.semPreco} sem preço`);
	if (catalog.comAdicionais > 0) gaps.push(`${catalog.comAdicionais} com adicionais`);
	const parts = [gaps.length > 0 ? `${joinWithAnd(gaps)}: esses ele não orça.` : null];
	if (catalog.semRastreamento > 0) parts.push(`${catalog.semRastreamento} sem controle de estoque: desses ele nunca diz que tem ou que falta.`);
	return parts.filter(Boolean).join(" ");
}

function joinWithAnd(items: string[]) {
	if (items.length <= 1) return items.join("");
	return `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}
