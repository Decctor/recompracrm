"use client";

import { PageHeader } from "@/components/Layouts/PageHeader";
import AgentConfigForm from "@/components/Settings/AiAgent/AgentConfigForm";
import AgentPlayground from "@/components/Settings/AiAgent/AgentPlayground";
import AgentResultsBlock from "@/components/Settings/AiAgent/AgentResultsBlock";
import AgentRunsList from "@/components/Settings/AiAgent/AgentRunsList";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { Button } from "@/components/ui/button";
import { MessageSquare } from "lucide-react";
import { parseAsBoolean, useQueryState } from "nuqs";

type AiAgentPageProps = {
	canEdit: boolean;
	/** Admin da plataforma: escolhe o modelo e vê consumo. A loja nunca vê quanto o agente custa. */
	isPlatformAdmin: boolean;
	canViewResults: boolean;
};

/**
 * Página do agente de IA, sem abas: o que ele entregou, como está configurado e o que fez,
 * de cima para baixo. A configuração vem recolhida em seções com o estado de cada uma, e o teste
 * abre num painel por cima da página para dar para conferir a configuração enquanto se conversa.
 */
export default function AiAgentPage({ canEdit, isPlatformAdmin, canViewResults }: AiAgentPageProps) {
	// Na URL para o link "testar o agente" poder ser mandado para a equipe.
	const [testing, setTesting] = useQueryState("testar", parseAsBoolean.withDefault(false));

	return (
		<div className="flex w-full flex-col gap-6">
			<PageHeader.Root>
				<PageHeader.Bar>
					<PageHeader.Heading>
						<PageHeader.Title>Agente de IA</PageHeader.Title>
						<PageHeader.Description>
							O atendente automático que responde seus clientes no WhatsApp e passa a conversa para a equipe quando precisa de uma pessoa.
						</PageHeader.Description>
					</PageHeader.Heading>
					<PageHeader.Actions>
						<Button size="sm" variant="outline" className="flex items-center gap-2" onClick={() => setTesting(true)}>
							<MessageSquare className="size-4" />
							TESTAR O AGENTE
						</Button>
					</PageHeader.Actions>
				</PageHeader.Bar>
			</PageHeader.Root>

			{canViewResults ? <AgentResultsBlock /> : null}

			<section className="flex w-full flex-col gap-3" aria-labelledby="agent-config-title">
				<h2 id="agent-config-title" className="text-sm font-bold uppercase tracking-tight">
					COMO O AGENTE TRABALHA
				</h2>
				<AgentConfigForm canEdit={canEdit} canChooseModel={isPlatformAdmin} />
			</section>

			<section id="execucoes" className="flex w-full scroll-mt-4 flex-col gap-3" aria-labelledby="agent-runs-title">
				<div className="flex flex-col">
					<h2 id="agent-runs-title" className="text-sm font-bold uppercase tracking-tight">
						O QUE O AGENTE FEZ
					</h2>
					<p className="text-xs text-muted-foreground">Cada resposta, com o que o agente consultou antes de responder.</p>
				</div>
				<AgentRunsList showSpend={isPlatformAdmin} />
			</section>

			{testing ? (
				<ResponsiveMenu
					mode="read-only"
					menuTitle="TESTAR O AGENTE"
					menuDescription="Converse como um cliente. Nada é enviado por WhatsApp."
					closeMenu={() => setTesting(null)}
					menuCancelButtonText="FECHAR"
					stateIsLoading={false}
					stateError={null}
					dialogVariant="lg"
					drawerVariant="lg"
				>
					<AgentPlayground />
				</ResponsiveMenu>
			) : null}
		</div>
	);
}
