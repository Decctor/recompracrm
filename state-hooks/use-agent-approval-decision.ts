import { getErrorMessage } from "@/lib/errors";
import { decideActionApproval } from "@/lib/mutations/action-approvals";
import { agentApprovalsKey } from "@/lib/queries/agent-approvals";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

export function useAgentApprovalDecision({ orgId, id, closeModal }: { orgId: string; id: string; closeModal: () => void }) {
	const queryClient = useQueryClient();
	const [decisao, setDecision] = useState<"APROVAR" | "REJEITAR" | null>(null);
	const [motivo, setReason] = useState("");
	const mutation = useMutation({
		mutationFn: decideActionApproval,
		onSuccess: ({ message }) => {
			toast.success(message);
			closeModal();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: () => queryClient.invalidateQueries({ queryKey: agentApprovalsKey(orgId) }),
	});
	return {
		decisao,
		setDecision,
		motivo,
		setReason,
		isPending: mutation.isPending,
		confirm: () => {
			if (decisao && !mutation.isPending) mutation.mutate({ id, decisao, motivo: decisao === "REJEITAR" ? motivo.trim() || null : null });
		},
	};
}
