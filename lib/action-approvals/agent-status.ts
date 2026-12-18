import type { TActionApprovalPayload, TActionApprovalSummary } from "@/schemas/action-approvals";
import type { TActionApprovalStatusEnum } from "@/schemas/enums";

type TAgentApprovalStatus = {
	label: string;
	tone: "muted" | "danger" | "warning" | "success" | "info" | "auto";
	actionable: boolean;
	automatic: boolean;
};

type TAgentApprovalStatusInput = {
	status: TActionApprovalStatusEnum;
	dataExpiracao: Date | string | null;
	payload?: TActionApprovalPayload | { modoExecucao?: string } | null;
	resumo?: TActionApprovalSummary | { agente?: { modoExecucao?: string } } | null;
};

export function isAutomaticAgentExecution(
	request: Pick<TAgentApprovalStatusInput, "payload" | "resumo">,
): boolean {
	const payloadMode = request.payload && "modoExecucao" in request.payload ? request.payload.modoExecucao : undefined;
	const summaryMode = request.resumo?.agente?.modoExecucao;
	return payloadMode === "AUTOMATICA" || summaryMode === "AUTOMATICA";
}

export function getAgentApprovalStatus(
	request: TAgentApprovalStatusInput,
	now: number,
): TAgentApprovalStatus {
	const automatic = isAutomaticAgentExecution(request);
	const remaining = request.dataExpiracao ? new Date(request.dataExpiracao).getTime() - now : null;
	const expired = remaining !== null && remaining <= 0;
	const minutes = remaining === null ? "" : remaining < 60000 ? "menos de 1 min" : `${Math.ceil(remaining / 60000)} min`;
	switch (request.status) {
		case "PENDENTE":
			if (expired) return { label: "Expirada", tone: "muted", actionable: false, automatic: false };
			return {
				label: minutes ? `Expira em ${minutes}` : "Pendente",
				tone: remaining !== null && remaining <= 180000 ? "danger" : "warning",
				actionable: true,
				automatic: false,
			};
		case "APROVADA":
			return expired
				? { label: "Aprovada · prazo encerrado", tone: "muted", actionable: false, automatic: false }
				: { label: "Aguardando o agente", tone: "info", actionable: false, automatic: false };
		case "CONSUMIDA":
			if (automatic) return { label: "Executada automaticamente", tone: "auto", actionable: false, automatic: true };
			return { label: "Executada", tone: "success", actionable: false, automatic: false };
		case "REJEITADA":
			return { label: "Rejeitada", tone: "danger", actionable: false, automatic: false };
		case "CANCELADA":
			return { label: "Cancelada", tone: "muted", actionable: false, automatic: false };
		case "EXPIRADA":
			return { label: "Expirada", tone: "muted", actionable: false, automatic: false };
	}
}
