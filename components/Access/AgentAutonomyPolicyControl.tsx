"use client";

import {
	AGENT_AUTONOMY_OPERATION_ORDER,
	AGENT_AUTONOMY_OPERATIONS,
	type TAgentAutonomyOperationKey,
} from "@/lib/access/agent-autonomy";
import { cn } from "@/lib/utils";
import type { TAgentAutonomyPolicy } from "@/schemas/access";
import type { TAgentAutonomyModeEnum } from "@/schemas/enums";
import { Check, Megaphone, MessageSquareText, ShieldCheck, TriangleAlert, Zap } from "lucide-react";

type AgentAutonomyOperationCardProps = {
	operation: TAgentAutonomyOperationKey;
	value: TAgentAutonomyModeEnum;
	hasScope: boolean;
	canEnableAutomatic: boolean;
	canDowngradeToSupervised?: boolean;
	disabled?: boolean;
	responsibleWarning?: string | null;
	compact?: boolean;
	onChange: (mode: TAgentAutonomyModeEnum) => void;
};

export function AgentAutonomyOperationCard({
	operation,
	value,
	hasScope,
	canEnableAutomatic,
	canDowngradeToSupervised = true,
	disabled = false,
	responsibleWarning = null,
	compact = false,
	onChange,
}: AgentAutonomyOperationCardProps) {
	const descriptor = AGENT_AUTONOMY_OPERATIONS[operation];
	const Icon = operation === "ativarCampanha" ? Megaphone : MessageSquareText;
	const automaticBlockedReason = !hasScope
		? descriptor.missingScopeMessage
		: !canEnableAutomatic
			? descriptor.missingManagePermissionMessage
			: null;

	const options: Array<{
		value: TAgentAutonomyModeEnum;
		label: string;
		description: string;
		icon: typeof ShieldCheck;
		optionDisabled: boolean;
	}> = [
		{
			value: "EXIGIR_APROVACAO",
			label: descriptor.supervisedLabel,
			description: descriptor.supervisedDescription,
			icon: ShieldCheck,
			optionDisabled: disabled || !canDowngradeToSupervised,
		},
		{
			value: "EXECUCAO_AUTOMATICA",
			label: descriptor.automaticLabel,
			description: descriptor.automaticDescription,
			icon: Zap,
			optionDisabled: disabled || Boolean(automaticBlockedReason),
		},
	];

	return (
		<div className={cn("flex w-full flex-col gap-3 rounded-2xl border border-border bg-card", compact ? "p-3" : "p-4")}>
			<div className="flex items-start gap-2.5">
				<span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
					<Icon className="h-4 w-4" />
				</span>
				<div className="flex min-w-0 flex-col gap-0.5">
					<span className="text-sm font-semibold text-foreground">{descriptor.label}</span>
					<span className="text-xs text-muted-foreground">{descriptor.description}</span>
				</div>
			</div>

			<div role="radiogroup" aria-label={`Autonomia para ${descriptor.label}`} className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
				{options.map((option) => {
					const selected = value === option.value;
					const OptionIcon = option.icon;
					return (
						<button
							key={option.value}
							type="button"
							role="radio"
							aria-checked={selected}
							disabled={option.optionDisabled}
							onClick={() => {
								if (!selected && !option.optionDisabled) onChange(option.value);
							}}
							className={cn(
								"relative flex min-w-0 items-start gap-2.5 rounded-xl border p-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55",
								selected ? "border-primary bg-primary/5 dark:bg-primary/10" : "cursor-pointer border-border bg-background hover:bg-muted/50",
							)}
						>
							<span
								aria-hidden="true"
								className={cn(
									"flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors",
									selected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
								)}
							>
								<OptionIcon className="h-4 w-4" />
							</span>
							<span className="flex min-w-0 grow flex-col gap-0.5 pr-4">
								<span className="text-xs font-bold leading-tight text-foreground">{option.label}</span>
								<span className="text-[11px] leading-snug text-muted-foreground">{option.description}</span>
							</span>
							{selected ? (
								<span
									aria-hidden="true"
									className="absolute top-2.5 right-2.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground"
								>
									<Check className="h-2.5 w-2.5" strokeWidth={3} />
								</span>
							) : null}
						</button>
					);
				})}
			</div>

			{automaticBlockedReason ? (
				<p className="text-xs text-muted-foreground">{automaticBlockedReason}</p>
			) : null}

			{value === "EXECUCAO_AUTOMATICA" && responsibleWarning ? (
				<div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
					<TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
					<span>{responsibleWarning}</span>
				</div>
			) : null}
		</div>
	);
}

type AgentAutonomyPolicyControlProps = {
	policy: TAgentAutonomyPolicy;
	activeScopes: ReadonlySet<string> | string[];
	canManageByOperation: Record<TAgentAutonomyOperationKey, boolean>;
	canDowngrade?: boolean;
	disabled?: boolean;
	pendingOperation?: TAgentAutonomyOperationKey | null;
	responsibleWarnings?: Partial<Record<TAgentAutonomyOperationKey, string | null>>;
	operations?: TAgentAutonomyOperationKey[];
	compact?: boolean;
	onChange: (operation: TAgentAutonomyOperationKey, mode: TAgentAutonomyModeEnum) => void;
};

export function AgentAutonomyPolicyControl({
	policy,
	activeScopes,
	canManageByOperation,
	canDowngrade = true,
	disabled = false,
	pendingOperation = null,
	responsibleWarnings,
	operations = AGENT_AUTONOMY_OPERATION_ORDER,
	compact = false,
	onChange,
}: AgentAutonomyPolicyControlProps) {
	const scopeSet = activeScopes instanceof Set ? activeScopes : new Set(activeScopes);

	return (
		<div className="flex w-full flex-col gap-3">
			{operations.map((operation) => {
				const descriptor = AGENT_AUTONOMY_OPERATIONS[operation];
				return (
					<AgentAutonomyOperationCard
						key={operation}
						operation={operation}
						value={policy[operation]}
						hasScope={scopeSet.has(descriptor.scope)}
						canEnableAutomatic={canManageByOperation[operation]}
						canDowngradeToSupervised={canDowngrade}
						disabled={disabled || pendingOperation === operation}
						responsibleWarning={responsibleWarnings?.[operation] ?? null}
						compact={compact}
						onChange={(mode) => onChange(operation, mode)}
					/>
				);
			})}
		</div>
	);
}
