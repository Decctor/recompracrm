"use client";

import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import {
	AgentDisclosure,
	AgentEditDialog,
	AgentOptionCards,
	AgentSection,
	AgentSegmented,
	AgentSettingRow,
	type TAgentEditDialogControls,
} from "../design/agent-ui";
import { BoltIcon, ClockFastIcon, HourglassIcon, MoonIcon, PeopleTalkIcon, PersonArrowIcon, SlidersIcon } from "../design/icons";
import { describeResponseTiming, formatSeconds, withCurrentOption } from "./summaries";

const TEAM_WAIT_OPTIONS = [1, 2, 3, 5].map((minutes) => ({ value: minutes * 60000, label: `${minutes} MIN` }));
const DEBOUNCE_OPTIONS = [3, 5, 10, 20].map((seconds) => ({ value: seconds * 1000, label: `${seconds} s` }));
// `null` (nunca assumir) vira -1 no controle: o segmentado só compara valores.
const OWNER_WAIT_NEVER = -1;
const OWNER_WAIT_OPTIONS = [
	{ value: OWNER_WAIT_NEVER, label: "Nunca" },
	...[5, 10, 30].map((minutes) => ({ value: minutes * 60000, label: `Após ${minutes} min` })),
];
// Sem a regra, quem encerra é o cron de 36 h (`close-stale-attendances`): para quem lê, é o mesmo "36 h".
const INACTIVITY_OPTIONS = [4, 12, 24, 36].map((hours) => ({ value: hours, label: `${hours} h` }));

/** "Quando ele responde": modo, ritmo e, recolhido, o que muda conversas com a equipe. */
export function ResponsesEditor({ agent, controls }: { agent: TUseInternalAiAgentState; controls: TAgentEditDialogControls }) {
	const { state, updateAttendanceSettings } = agent;
	const { atendimento } = state.agente.capacidades;

	return (
		<AgentEditDialog
			icon={ClockFastIcon}
			tone="blue"
			title="Quando o agente responde"
			description="Ele pode atender na hora ou ficar de reserva para quando a equipe não der conta."
			{...controls}
		>
			<AgentSection label="COMO ELE ENTRA NA CONVERSA">
				<AgentOptionCards
					label="Como o agente entra na conversa"
					columns={2}
					value={atendimento.modo}
					onChange={(modo) => updateAttendanceSettings({ modo })}
					options={[
						{
							value: "IMEDIATO",
							label: "Na hora",
							description: "Responde toda mensagem nova. A equipe pode assumir quando quiser.",
							icon: BoltIcon,
							tone: "blue",
						},
						{
							value: "RESERVA",
							label: "Só se a equipe não responder",
							description: "Espera a equipe e entra quando ninguém respondeu a tempo.",
							icon: PeopleTalkIcon,
							tone: "blue",
						},
					]}
				/>
				{atendimento.modo === "RESERVA" ? (
					<div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] bg-muted/50 px-4 py-3">
						<span className="text-sm font-bold tracking-tight">Esperar a equipe por</span>
						<AgentSegmented
							label="Esperar a equipe por"
							value={atendimento.esperaHumanoMs}
							onChange={(esperaHumanoMs) => updateAttendanceSettings({ esperaHumanoMs })}
							options={withCurrentOption(TEAM_WAIT_OPTIONS, atendimento.esperaHumanoMs, (ms) => formatSeconds(ms / 1000).toUpperCase())}
						/>
					</div>
				) : null}
			</AgentSection>

			<AgentSection label="RITMO">
				<AgentSettingRow
					icon={HourglassIcon}
					tone="blue"
					title="Esperar o cliente terminar de escrever"
					description="Junta mensagens seguidas numa resposta só."
				>
					<AgentSegmented
						label="Esperar o cliente terminar de escrever"
						value={atendimento.atrasoRespostaMs}
						onChange={(atrasoRespostaMs) => updateAttendanceSettings({ atrasoRespostaMs })}
						options={withCurrentOption(DEBOUNCE_OPTIONS, atendimento.atrasoRespostaMs, (ms) => formatSeconds(ms / 1000))}
					/>
				</AgentSettingRow>
				<div className="flex flex-col gap-1 rounded-[10px] border border-info/25 bg-info-surface px-4 py-3">
					<span className="text-[10px] font-bold tracking-wide text-info-surface-foreground">COMO FICA</span>
					<span className="text-sm">{describeResponseTiming(atendimento)}</span>
				</div>
			</AgentSection>

			<AgentDisclosure title="Ajustes finos" icon={SlidersIcon}>
				<AgentSettingRow
					icon={PersonArrowIcon}
					tone="neutral"
					title="Assumir conversas paradas com a equipe"
					description="Quando o cliente ficou sem resposta de uma pessoa. Uma conversa que ele mesmo transferiu só volta depois que alguém da equipe respondeu."
					stacked
				>
					<AgentSegmented
						label="Assumir conversas paradas com a equipe"
						value={atendimento.esperaResponsavelMs ?? OWNER_WAIT_NEVER}
						onChange={(value) => updateAttendanceSettings({ esperaResponsavelMs: value === OWNER_WAIT_NEVER ? null : value })}
						options={withCurrentOption(
							OWNER_WAIT_OPTIONS,
							atendimento.esperaResponsavelMs ?? OWNER_WAIT_NEVER,
							(ms) => `Após ${Math.round(ms / 60000)} min`,
						)}
					/>
				</AgentSettingRow>
				<AgentSettingRow
					icon={MoonIcon}
					tone="neutral"
					title="Começar um atendimento novo após"
					description="Sem conversa nesse tempo, ele trata como um contato novo, mesmo que o anterior tenha sido com a equipe."
					stacked
				>
					<AgentSegmented
						label="Começar um atendimento novo após"
						value={atendimento.inatividadeHoras ?? 36}
						onChange={(inatividadeHoras) => updateAttendanceSettings({ inatividadeHoras })}
						options={withCurrentOption(INACTIVITY_OPTIONS, atendimento.inatividadeHoras ?? 36, (hours) => `${hours} h`)}
					/>
				</AgentSettingRow>
			</AgentDisclosure>
		</AgentEditDialog>
	);
}
