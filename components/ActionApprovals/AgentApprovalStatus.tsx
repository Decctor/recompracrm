import { getAgentApprovalStatus } from "@/lib/action-approvals/agent-status";
import type { TAgentApproval } from "@/lib/queries/agent-approvals";
import { cn } from "@/lib/utils";
import { Clock3, CheckCheck, CircleX, Hourglass, Ban, Zap } from "lucide-react";

const styles = {
	warning: { icon: Clock3, color: "bg-warning-surface text-warning-surface-foreground" },
	info: { icon: Hourglass, color: "bg-info-surface text-info-surface-foreground" },
	success: { icon: CheckCheck, color: "bg-success-surface text-success-surface-foreground" },
	auto: { icon: Zap, color: "bg-info-surface text-info-surface-foreground" },
	danger: { icon: CircleX, color: "bg-destructive-surface text-destructive-surface-foreground" },
	muted: { icon: Ban, color: "bg-muted text-muted-foreground" },
};

export function AgentApprovalStatus({ request, now }: { request: TAgentApproval; now: number }) {
	const { label, tone, actionable } = getAgentApprovalStatus(request, now);
	const style = styles[tone];
	const Icon = actionable ? Clock3 : style.icon;
	return (
		<span className={cn("inline-flex w-fit shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", style.color)}>
			<Icon className="size-3.5 shrink-0" />
			{label}
		</span>
	);
}
