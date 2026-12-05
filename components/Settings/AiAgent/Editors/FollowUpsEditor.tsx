"use client";

import { Callout } from "@/components/ui/callout";
import { Input } from "@/components/ui/input";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import { Info } from "lucide-react";
import {
	AgentChatPreview,
	AgentEditDialog,
	AgentNote,
	AgentSection,
	AgentSegmented,
	AgentSettingRow,
	AgentToggleItem,
	type TAgentEditDialogControls,
} from "../design/agent-ui";
import { BellIcon, CalendarIcon, CheckCircleIcon, HourglassIcon, RetryIcon } from "../design/icons";
import { withCurrentOption } from "./summaries";

const COUNT_OPTIONS = [1, 2, 3].map((count) => ({ value: count, label: String(count) }));
const MAX_WAIT_OPTIONS = [3, 6, 12, 24].map((hours) => ({ value: hours, label: `${hours} h` }));

/**
 * "Retomadas": o agente decide, no turno em que responde, se vale um lembrete caso o cliente suma.
 * Aqui ficam só as guardas que o código aplica por cima: quantos, até quando e em que horário.
 */
export function FollowUpsEditor({ agent, controls }: { agent: TUseInternalAiAgentState; controls: TAgentEditDialogControls }) {
	const { state, updateFollowUpSettings } = agent;
	const { retomadas } = state.agente.capacidades;

	return (
		<AgentEditDialog
			icon={RetryIcon}
			tone="gold"
			title="Retomadas"
			description="Quando o cliente some no meio de uma compra, ele volta a falar com o cliente no momento certo."
			{...controls}
		>
			<AgentToggleItem
				icon={RetryIcon}
				tone="gold"
				title="Mandar lembretes"
				description="Para quem recebeu preço, orçamento ou sugestão de produto e parou de responder."
				checked={retomadas.habilitadas}
				onCheckedChange={(habilitadas) => updateFollowUpSettings({ habilitadas })}
			/>

			<AgentChatPreview
				label="EXEMPLO"
				lines={[
					{ from: "agente", text: "O kit que você pediu fica R$ 189,90. Quer que eu separe pra retirada?" },
					{ from: "pausa", text: "3 horas sem resposta" },
					{ from: "agente", text: "Oi, Marina! Ainda quer o kit? Se quiser, deixo separado pra você retirar hoje." },
				]}
				caption="Ele escreve o lembrete a partir da conversa e escolhe quando mandar."
			/>

			{retomadas.habilitadas ? (
				<AgentSection label="QUANDO">
					<AgentSettingRow icon={BellIcon} tone="gold" title="Lembretes por conversa" description="Depois disso, ele deixa o cliente em paz.">
						<AgentSegmented
							label="Lembretes por conversa"
							value={retomadas.maxPorAtendimento}
							onChange={(maxPorAtendimento) => updateFollowUpSettings({ maxPorAtendimento })}
							options={COUNT_OPTIONS}
						/>
					</AgentSettingRow>
					<AgentSettingRow
						icon={HourglassIcon}
						tone="gold"
						title="Esperar no máximo"
						description="Ele escolhe o momento pela conversa, sem passar deste tempo depois da última mensagem dele."
					>
						<AgentSegmented
							label="Esperar no máximo"
							value={retomadas.maxAguardarHoras}
							onChange={(maxAguardarHoras) => updateFollowUpSettings({ maxAguardarHoras })}
							options={withCurrentOption(MAX_WAIT_OPTIONS, retomadas.maxAguardarHoras, (hours) => `${hours} h`)}
						/>
					</AgentSettingRow>
					<AgentSettingRow
						icon={CalendarIcon}
						tone="gold"
						title="Só neste horário"
						description="Fora dele, o lembrete espera o próximo horário (horário de Brasília)."
					>
						<div className="flex items-center gap-2">
							<Input
								type="time"
								value={retomadas.horarioInicio}
								onChange={(event) => updateFollowUpSettings({ horarioInicio: event.target.value })}
								aria-label="Início do horário dos lembretes"
								className="w-28"
							/>
							<span className="text-xs text-muted-foreground">às</span>
							<Input
								type="time"
								value={retomadas.horarioFim}
								onChange={(event) => updateFollowUpSettings({ horarioFim: event.target.value })}
								aria-label="Fim do horário dos lembretes"
								className="w-28"
							/>
						</div>
					</AgentSettingRow>

					<Callout.Root tone="info">
						<Callout.Title>
							<Info className="size-3.5" />
							REGRA DO WHATSAPP
						</Callout.Title>
						<Callout.Description>
							No WhatsApp oficial, a loja só pode escrever até 24 h depois da última mensagem do cliente. Lembretes que cairiam depois disso não são
							enviados.
						</Callout.Description>
					</Callout.Root>

					<AgentNote icon={CheckCircleIcon}>
						Ele cancela o lembrete se o cliente responder, se alguém da equipe assumir ou se o atendimento for encerrado.
					</AgentNote>
				</AgentSection>
			) : (
				<p className="text-sm font-medium text-muted-foreground">Desligadas. Nenhum lembrete é enviado.</p>
			)}
		</AgentEditDialog>
	);
}
