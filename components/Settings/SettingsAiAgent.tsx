"use client";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { appRoutes } from "@/lib/navigation/routes";
import { Bot } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

type SettingsAiAgentProps = {
	membership: NonNullable<TAuthUserSession["membership"]>;
};

/**
 * O agente saiu de Configurações para página própria em Canais. A seção fica no rail e no
 * `?view=ai-agent` só para não quebrar quem procura o agente aqui ou tem um link antigo: ela
 * leva para a página nova, levando junto a aba que o link pedia.
 */
export default function SettingsAiAgent({ membership }: SettingsAiAgentProps) {
	const router = useRouter();
	const searchParams = useSearchParams();

	// Mesma capability que os webhooks checam antes de executar o agente.
	const hasAccess = membership.organizacao.configuracao?.recursos?.iaAtendimento?.acesso === true;

	useEffect(() => {
		if (!hasAccess) return;
		const tab = searchParams.get("tab");
		const target =
			tab === "playground"
				? `${appRoutes.channels.aiAgent()}?testing=true`
				: tab === "execucoes"
					? `${appRoutes.channels.aiAgent()}#execucoes`
					: appRoutes.channels.aiAgent();
		router.replace(target);
	}, [hasAccess, router, searchParams]);

	if (!hasAccess) {
		return (
			<div className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-border px-4 py-12 text-center">
				<Bot className="h-8 w-8 text-muted-foreground" />
				<p className="text-sm font-medium">Atendimento com IA não está no seu plano</p>
				<p className="max-w-md text-xs text-muted-foreground">
					Com o agente de IA ativo, seus clientes recebem resposta imediata no WhatsApp — sobre produtos, compras anteriores, saldo de cashback e cupons —
					e a conversa é passada para a equipe quando precisa de uma pessoa. Fale com a gente para habilitar.
				</p>
			</div>
		);
	}

	return <p className="text-sm text-muted-foreground">Abrindo o agente de IA…</p>;
}
