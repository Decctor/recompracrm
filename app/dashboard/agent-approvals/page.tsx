import { AgentApprovalsQueue } from "@/components/ActionApprovals/AgentApprovalsQueue";
import { requireDashboardCapability } from "@/lib/access/guards";

export default async function AgentApprovalsPage() {
	const { sessionUser, unauthorized } = await requireDashboardCapability("agentApprovals");
	if (unauthorized) return unauthorized;
	return <AgentApprovalsQueue orgId={sessionUser.membership!.organizacao.id} />;
}
