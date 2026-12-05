"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import { ChevronDown, Plus } from "lucide-react";
import { useState } from "react";
import { AgentEditDialog, AgentIconTile, AgentSection, type TAgentEditDialogControls } from "../design/agent-ui";
import { BookIcon, CalendarIcon, CardIcon, ClockIcon, CouponIcon, ExchangeIcon, type TAgentIcon, TruckIcon } from "../design/icons";
import { plural } from "./summaries";

/**
 * Ícone pelo assunto, para a lista se ler de relance. Só um palpite pelo título: o que não casar
 * fica com o livro, que é o ícone do bloco inteiro.
 */
const SUBJECT_ICONS: Array<{ pattern: RegExp; icon: TAgentIcon }> = [
	{ pattern: /hor[áa]rio|funcionamento|abre|fecha|expediente/i, icon: ClockIcon },
	{ pattern: /pagamento|pix|cart[ãa]o|parcel|boleto/i, icon: CardIcon },
	{ pattern: /entrega|frete|retirada|envio/i, icon: TruckIcon },
	{ pattern: /troca|devolu|garantia/i, icon: ExchangeIcon },
	{ pattern: /promo|desconto|oferta|black|cupom/i, icon: CouponIcon },
	{ pattern: /agend|reserva|servi[çc]o/i, icon: CalendarIcon },
];

export function knowledgeSubjectIcon(titulo: string): TAgentIcon {
	return SUBJECT_ICONS.find((subject) => subject.pattern.test(titulo))?.icon ?? BookIcon;
}

/**
 * "O que ele sabe": blocos de texto injetados no prompt. Um assunto desligado continua salvo, mas
 * sai do contexto — é o caminho para promoções sazonais e políticas temporárias.
 */
export function KnowledgeEditor({ agent, controls }: { agent: TUseInternalAiAgentState; controls: TAgentEditDialogControls }) {
	const { state, addKnowledgeBlock, updateKnowledgeBlock, removeKnowledgeBlock } = agent;
	// Assuntos marcados para remoção seguem no estado (para o backend apagá-los), mas somem daqui.
	const visible = state.conhecimento.map((block, index) => ({ block, index })).filter(({ block }) => !block.deletar);
	const activeCount = visible.filter(({ block }) => block.ativo).length;
	const [openIndex, setOpenIndex] = useState<number | null>(null);

	function addSubject() {
		addKnowledgeBlock();
		// O novo assunto entra no fim do array: abre-o para escrever.
		setOpenIndex(state.conhecimento.length);
	}

	return (
		<AgentEditDialog
			icon={BookIcon}
			tone="gold"
			title="O que o agente sabe"
			description="Assuntos que ele trata como verdade sobre a loja. Escreva como explicaria a um funcionário novo, um assunto por vez."
			{...controls}
		>
			<AgentSection label="ASSUNTOS" aside={visible.length > 0 ? plural(activeCount, "ligado", "ligados") : undefined}>
				{visible.length === 0 ? (
					<div className="flex flex-col items-center gap-1 rounded-[10px] border border-dashed border-border px-4 py-8 text-center">
						<span className="text-sm font-medium">Nenhum assunto ainda</span>
						<span className="text-xs text-muted-foreground">
							Horário, formas de pagamento, entrega, trocas. Sem isso, ele só sabe o que está nas instruções e no seu sistema.
						</span>
					</div>
				) : (
					<div className="flex flex-col divide-y divide-border rounded-[10px] border border-border">
						{visible.map(({ block, index }) => {
							// Quem só lê vê tudo aberto: o botão de expandir fica travado junto com o resto.
							const open = !controls.canEdit || openIndex === index;
							const contentId = `assunto-${index}`;
							return (
								<div key={block.id ?? `novo-${index}`} className="flex flex-col">
									<div className="flex items-center gap-3 px-4 py-3">
										<AgentIconTile icon={knowledgeSubjectIcon(block.titulo)} tone="gold" size="sm" off={!block.ativo} />
										<button
											type="button"
											aria-expanded={open}
											aria-controls={contentId}
											onClick={() => setOpenIndex(open ? null : index)}
											className="flex min-w-0 grow items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
										>
											<span className="flex min-w-0 grow flex-col">
												<span className={cn("truncate text-sm font-bold tracking-tight", !block.ativo && "text-muted-foreground")}>
													{block.titulo || "Assunto sem título"}
												</span>
												<span className="truncate text-xs text-muted-foreground">{block.ativo ? block.conteudo || "Sem texto ainda." : "Desligado"}</span>
											</span>
											<ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
										</button>
										<Switch
											checked={block.ativo}
											onCheckedChange={(ativo) => updateKnowledgeBlock(index, { ativo })}
											aria-label={`${block.titulo || "Assunto"}: ${block.ativo ? "ligado" : "desligado"}`}
										/>
									</div>
									{open ? (
										<div id={contentId} className="flex flex-col gap-3 bg-muted/30 px-4 py-4">
											<label className="flex flex-col gap-1.5">
												<span className="text-[10px] font-bold tracking-wide text-muted-foreground">ASSUNTO</span>
												<Input
													value={block.titulo}
													onChange={(event) => updateKnowledgeBlock(index, { titulo: event.target.value })}
													placeholder="Ex.: Horário de funcionamento"
												/>
											</label>
											<label className="flex flex-col gap-1.5">
												<span className="text-[10px] font-bold tracking-wide text-muted-foreground">O QUE ELE DEVE SABER</span>
												<Textarea
													value={block.conteudo}
													onChange={(event) => updateKnowledgeBlock(index, { conteudo: event.target.value })}
													placeholder="Ex.: Seg a sex, 8h às 19h. Sáb, 8h às 17h. Dom e feriados, 9h às 13h."
													rows={5}
												/>
												<span className="text-xs text-muted-foreground">Ele usa isso quando o cliente pergunta sobre o assunto.</span>
											</label>
											<Button
												type="button"
												variant="ghost"
												size="sm"
												className="w-fit text-destructive hover:text-destructive"
												onClick={() => {
													removeKnowledgeBlock(index);
													setOpenIndex(null);
												}}
											>
												REMOVER
											</Button>
										</div>
									) : null}
								</div>
							);
						})}
					</div>
				)}
				<Button type="button" variant="outline" size="sm" className="w-fit" onClick={addSubject}>
					<Plus className="size-4" />
					NOVO ASSUNTO
				</Button>
			</AgentSection>
		</AgentEditDialog>
	);
}
