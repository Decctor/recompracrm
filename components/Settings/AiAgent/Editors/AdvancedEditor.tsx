"use client";

import { Input } from "@/components/ui/input";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import ModelSelectorField from "../Blocks/ModelSelectorField";
import {
	AgentEditDialog,
	AgentNote,
	AgentSection,
	AgentSettingRow,
	AgentToggleItem,
	AgentToggleRow,
	type TAgentEditDialogControls,
} from "../design/agent-ui";
import { CheckCircleIcon, FunnelIcon, GaugeIcon, LeafIcon, ShieldIcon, SlidersIcon, SparkleIcon, ToolboxIcon } from "../design/icons";

export function describeCreativity(temperature: number) {
	const label = temperature <= 0.3 ? "previsível" : temperature <= 1 ? "equilibrada" : "variada";
	return `${temperature.toFixed(1).replace(".", ",")} · ${label}`;
}

function clampInteger(value: string, min: number, max: number) {
	const parsed = Math.round(Number(value));
	if (!Number.isFinite(parsed)) return min;
	return Math.min(max, Math.max(min, parsed));
}

/**
 * "Avançado": só para a equipe da plataforma (`session.user.admin`). Modelo, triagem e limites
 * mexem no custo do agente, e a loja nunca vê quanto ele custa — a página nem monta este menu para
 * quem não é admin, e o PUT ignora o modelo vindo de quem não é.
 */
export function AdvancedEditor({ agent, controls }: { agent: TUseInternalAiAgentState; controls: TAgentEditDialogControls }) {
	const { state, updateModelConfig, updateTriageSettings, updateLimits } = agent;
	const { triagem, limites } = state.agente.capacidades;
	const temperature = state.agente.modeloConfig.temperatura ?? 1;

	return (
		<AgentEditDialog
			icon={SlidersIcon}
			tone="neutral"
			title="Avançado"
			badge="SÓ EQUIPE RECOMPRACRM"
			description="Ajustes técnicos do agente desta loja. A loja não vê este menu."
			{...controls}
		>
			<AgentSection label="MODELO">
				<ModelSelectorField value={state.agente.modeloConfig.modelo} onChange={(modelo) => updateModelConfig({ modelo })} />
				<div className="flex flex-col gap-2">
					<div className="flex items-center justify-between gap-2">
						<span className="text-sm font-bold tracking-tight">Criatividade</span>
						<span className="text-sm font-bold tabular-nums">{describeCreativity(temperature)}</span>
					</div>
					<input
						type="range"
						min={0}
						max={2}
						step={0.1}
						value={temperature}
						onChange={(event) => updateModelConfig({ temperatura: Number(event.target.value) })}
						className="w-full accent-primary"
						aria-label="Criatividade do agente"
					/>
					<div className="flex justify-between text-xs text-muted-foreground">
						<span>Mais previsível</span>
						<span>Mais variada</span>
					</div>
				</div>
			</AgentSection>

			<AgentSection label="TRIAGEM">
				<AgentToggleItem
					icon={FunnelIcon}
					tone="blue"
					title="Triar antes de responder"
					description="Decide se a mensagem pede resposta antes de chamar o modelo principal. A categoria do atendimento nas estatísticas vem daqui."
					checked={triagem.habilitada}
					onCheckedChange={(habilitada) => updateTriageSettings({ habilitada })}
				>
					<AgentToggleRow
						icon={CheckCircleIcon}
						tone="blue"
						title="Ignorar encerramentos"
						description="“Ok”, “obrigado”, figurinhas e emojis sem pergunta nova."
						checked={triagem.pularSemResposta}
						onCheckedChange={(pularSemResposta) => updateTriageSettings({ pularSemResposta })}
					/>
					<AgentToggleRow
						icon={LeafIcon}
						tone="blue"
						title="Pedidos simples no modelo econômico"
						description="Saudação, status e cashback. Preço, orçamento e reclamação seguem no modelo escolhido."
						checked={triagem.modeloEconomico}
						onCheckedChange={(modeloEconomico) => updateTriageSettings({ modeloEconomico })}
					/>
				</AgentToggleItem>
				<AgentNote icon={ToolboxIcon}>“Reclamações direto para a equipe” fica em O que o agente pode fazer.</AgentNote>
			</AgentSection>

			<AgentSection label="LIMITES DE SEGURANÇA">
				<AgentSettingRow
					icon={GaugeIcon}
					tone="neutral"
					title="Consultas por resposta"
					description="Quantas buscas ele pode fazer para montar uma resposta (1 a 30)."
				>
					<Input
						type="number"
						min={1}
						max={30}
						value={limites.maxChamadasFerramentasPorRun}
						onChange={(event) => updateLimits({ maxChamadasFerramentasPorRun: clampInteger(event.target.value, 1, 30) })}
						aria-label="Consultas por resposta"
						className="w-24 text-right tabular-nums"
					/>
				</AgentSettingRow>
				<AgentSettingRow
					icon={ShieldIcon}
					tone="neutral"
					title="Respostas por dia"
					description="Teto de segurança. Atingido o limite, ele para até o dia seguinte."
				>
					<Input
						type="number"
						min={1}
						value={limites.maxRunsDiarios}
						onChange={(event) => updateLimits({ maxRunsDiarios: clampInteger(event.target.value, 1, 100000) })}
						aria-label="Respostas por dia"
						className="w-24 text-right tabular-nums"
					/>
				</AgentSettingRow>
			</AgentSection>

			<AgentNote icon={SparkleIcon}>O consumo e o custo de cada resposta aparecem para a equipe RecompraCRM em Execuções, no fim da página.</AgentNote>
		</AgentEditDialog>
	);
}
