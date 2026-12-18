"use client";

import { SidebarCountBadge } from "@/components/Sidebar/SidebarCountBadge";
import { usePendingAgentCount } from "@/lib/queries/agent-approvals";

export function AgentApprovalsBadge({ orgId }: { orgId: string }) {
	const { data } = usePendingAgentCount(orgId);
	return <SidebarCountBadge count={data ?? 0} tone="neutral" />;
}
