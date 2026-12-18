"use client";

import { AgentAutonomyPolicyControl } from "@/components/Access/AgentAutonomyPolicyControl";
import {
	AGENT_AUTONOMY_OPERATIONS,
	normalizeAgentAutonomyPolicy,
	type TAgentAutonomyOperationKey,
} from "@/lib/access/agent-autonomy";
import { getErrorMessage } from "@/lib/errors";
import { updateAccessPrincipal } from "@/lib/mutations/access";
import { appRoutes } from "@/lib/navigation/routes";
import type { TAccessPrincipalById } from "@/lib/queries/access";
import type { TAgentAutonomyModeEnum } from "@/schemas/enums";
import { useMutation } from "@tanstack/react-query";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";

type AgentAutonomyBlockProps = {
	principal: TAccessPrincipalById;
	readOnly: boolean;
	onChanged: () => Promise<unknown>;
	callbacks?: {
		onMutate?: () => void;
		onSuccess?: () => void;
		onError?: (error: Error) => void;
		onSettled?: () => void;
	};
};

export function AgentAutonomyBlock({ principal, readOnly, onChanged, callbacks }: AgentAutonomyBlockProps) {
	const [pendingOperation, setPendingOperation] = useState<TAgentAutonomyOperationKey | null>(null);
	const policy = useMemo(() => normalizeAgentAutonomyPolicy(principal.politicaAutonomia), [principal.politicaAutonomia]);
	const activeScopes = useMemo(
		() => new Set(principal.grants.filter((grant) => !grant.dataRevogacao).map((grant) => grant.scope)),
		[principal.grants],
	);

	const { mutate: mutatePolicy, isPending } = useMutation({
		mutationKey: ["update-access-principal-autonomy", principal.id],
		mutationFn: updateAccessPrincipal,
		onMutate: () => callbacks?.onMutate?.(),
		onSuccess: async (data) => {
			callbacks?.onSuccess?.();
			toast.success(data.message);
			await onChanged();
		},
		onError: (error) => {
			callbacks?.onError?.(error);
			toast.error(getErrorMessage(error));
		},
		onSettled: () => {
			setPendingOperation(null);
			callbacks?.onSettled?.();
		},
	});

	const responsibleWarnings = useMemo(() => {
		const warnings: Partial<Record<TAgentAutonomyOperationKey, string | null>> = {};
		if (!principal.responsavelUsuarioId) {
			warnings.ativarCampanha =
				"Nenhum usuário responsável configurado na aba Geral. Sem responsável vinculado, o agente não consegue executar mutações.";
			warnings.submeterTemplate =
				"Nenhum usuário responsável configurado na aba Geral. Sem responsável vinculado, o agente não consegue executar mutações.";
			return warnings;
		}
		if (!principal.responsavelPermissoesAutonomia) {
			warnings.ativarCampanha =
				"O usuário responsável configurado não pertence mais à organização. Ajuste o responsável na aba Geral.";
			warnings.submeterTemplate =
				"O usuário responsável configurado não pertence mais à organização. Ajuste o responsável na aba Geral.";
			return warnings;
		}
		if (!principal.responsavelPermissoesAutonomia.ativarCampanha) {
			warnings.ativarCampanha = AGENT_AUTONOMY_OPERATIONS.ativarCampanha.missingResponsiblePermissionMessage;
		}
		if (!principal.responsavelPermissoesAutonomia.submeterTemplate) {
			warnings.submeterTemplate = AGENT_AUTONOMY_OPERATIONS.submeterTemplate.missingResponsiblePermissionMessage;
		}
		return warnings;
	}, [principal.responsavelUsuarioId, principal.responsavelPermissoesAutonomia]);

	function handleChange(operation: TAgentAutonomyOperationKey, mode: TAgentAutonomyModeEnum) {
		setPendingOperation(operation);
		mutatePolicy({
			id: principal.id,
			politicaAutonomia: { [operation]: mode },
		});
	}

	return (
		<div className="flex w-full flex-col gap-4">
			<p className="max-w-[56ch] text-xs text-muted-foreground">
				Defina, de forma independente, se esta conexão precisa de aprovação humana ou pode executar cada ação automaticamente. Rascunhos continuam
				como rascunhos, e toda execução automática fica registrada no histórico de aprovações de agentes.
			</p>

			{!principal.responsavelUsuarioId ? (
				<div className="flex items-start gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
					<TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
					<span>Configure um usuário responsável na aba Geral para que esta conexão possa criar rascunhos ou executar operações sensíveis.</span>
				</div>
			) : null}

			<AgentAutonomyPolicyControl
				policy={policy}
				activeScopes={activeScopes}
				canManageByOperation={principal.permissoesAutonomia}
				canDowngrade={!readOnly}
				disabled={readOnly || isPending}
				pendingOperation={pendingOperation}
				responsibleWarnings={responsibleWarnings}
				onChange={handleChange}
			/>

			<div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
				<span>Acompanhe pedidos pendentes e execuções automáticas na fila de auditoria.</span>
				<Link
					href={appRoutes.agentApprovals()}
					className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary hover:underline"
				>
					Ver histórico
					<ArrowUpRight className="h-3.5 w-3.5" />
				</Link>
			</div>
		</div>
	);
}

export default AgentAutonomyBlock;
