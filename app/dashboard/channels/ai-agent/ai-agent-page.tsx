"use client";

import AgentPlayground from "@/components/Settings/AiAgent/AgentPlayground";
import AgentRunsList from "@/components/Settings/AiAgent/AgentRunsList";
import AgentWorkspace from "@/components/Settings/AiAgent/AgentWorkspace";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { parseAsBoolean, useQueryState } from "nuqs";

type AiAgentPageProps = {
	canEdit: boolean;
	/** Admin da plataforma: escolhe o modelo e vê consumo. A loja nunca vê quanto o agente custa. */
	isPlatformAdmin: boolean;
	canViewResults: boolean;
};

/**
 * Página do agente de IA, sem abas: estado, o que ele entregou, como está configurado (um cartão
 * por parte, cada um abrindo o seu menu) e o que fez, de cima para baixo. O teste abre num painel
 * por cima da página para dar para conferir a configuração enquanto se conversa.
 */
export default function AiAgentPage({ canEdit, isPlatformAdmin, canViewResults }: AiAgentPageProps) {
	// Na URL para o link "testar o agente" poder ser mandado para a equipe.
	const [testing, setTesting] = useQueryState("testing", parseAsBoolean.withDefault(false));

	return (
		<div className="flex w-full flex-col gap-6">
			<AgentWorkspace canEdit={canEdit} isPlatformAdmin={isPlatformAdmin} canViewResults={canViewResults} onTest={() => setTesting(true)} />

			<section id="execucoes" className="flex w-full scroll-mt-4 flex-col gap-3" aria-labelledby="agent-runs-title">
				<div className="flex flex-col">
					<h2 id="agent-runs-title" className="text-xs font-bold tracking-tight text-muted-foreground uppercase">
						Execuções
					</h2>
					<p className="text-sm text-muted-foreground">Cada resposta do agente e o que ele fez com a conversa.</p>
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
