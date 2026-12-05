"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { TAiAgentAddressFormEnum, TAiAgentVoiceToneEnum } from "@/schemas/enums";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import {
	AgentChatPreview,
	AgentDisclosure,
	AgentEditDialog,
	AgentOptionCards,
	AgentSection,
	AgentSegmented,
	AgentSettingRow,
	type TAgentEditDialogControls,
} from "../design/agent-ui";
import { BriefcaseIcon, ChatSmileIcon, IdCardIcon, PenIcon, ShieldIcon, SmileIcon, SparkleIcon } from "../design/icons";

export const VOICE_TONE_LABEL: Record<TAiAgentVoiceToneEnum, string> = {
	SIMPATICO: "Simpático",
	PROFISSIONAL: "Profissional",
	DESCONTRAIDO: "Descontraído",
};

export const ADDRESS_FORM_LABEL: Record<TAiAgentAddressFormEnum, string> = {
	VOCE: "“você”",
	SENHOR: "“o senhor, a senhora”",
};

/** Mesma pergunta, respondida em cada tom: mostra a diferença em vez de descrevê-la. */
const EXAMPLES: Record<TAiAgentVoiceToneEnum, Record<TAiAgentAddressFormEnum, string>> = {
	SIMPATICO: {
		VOCE: "Oi, Marina! Abrimos sim, domingo das 9h às 13h. Quer que eu separe algo pra você?",
		SENHOR: "Oi, dona Marina! Abrimos sim, domingo das 9h às 13h. Quer que eu separe algo para a senhora?",
	},
	PROFISSIONAL: {
		VOCE: "Olá, Marina. Aos domingos funcionamos das 9h às 13h. Posso ajudar em algo mais?",
		SENHOR: "Olá, sra. Marina. Aos domingos funcionamos das 9h às 13h. Posso ajudar a senhora em algo mais?",
	},
	DESCONTRAIDO: {
		VOCE: "Opa, Marina! Domingo a gente abre das 9h às 13h. Vai dar uma passada aqui?",
		SENHOR: "Opa, dona Marina! Domingo a gente abre das 9h às 13h. A senhora vai dar uma passada aqui?",
	},
};

// Espelha as regras fixas de `buildAgentSystemPrompt`: o que a loja não precisa (nem consegue) escrever.
const PLATFORM_RULES = [
	"Nunca informa custo, margem ou markup.",
	"Não afirma produto, preço ou prazo que não confirmou: consulta ou pergunta o que falta.",
	"Escreve em português, em mensagens curtas de WhatsApp, uma por vez.",
	"Nunca pede senha, dados de cartão ou documentos.",
];

/** "Personalidade": nome, tom, tratamento e as instruções da loja. */
export function PersonalityEditor({ agent, controls }: { agent: TUseInternalAiAgentState; controls: TAgentEditDialogControls }) {
	const { state, updateAgent, updatePersonality } = agent;
	const { personalidade } = state.agente.capacidades;

	return (
		<AgentEditDialog
			icon={ChatSmileIcon}
			tone="blue"
			title="Personalidade"
			description="Como ele fala com seus clientes. Mude o tom e veja a diferença no exemplo."
			{...controls}
		>
			<AgentSection label="IDENTIDADE">
				<AgentSettingRow
					icon={IdCardIcon}
					tone="blue"
					title="Nome"
					description="Como ele aparece nesta página e para a equipe. Para ele se apresentar com esse nome, diga isso nas instruções."
					stacked
				>
					<Input value={state.agente.nome} onChange={(event) => updateAgent({ nome: event.target.value })} aria-label="Nome do agente" maxLength={80} />
				</AgentSettingRow>
			</AgentSection>

			<AgentSection
				label="TOM DE VOZ"
				aside={
					personalidade.tom || personalidade.tratamento ? (
						<Button
							type="button"
							variant="link"
							size="sm"
							className="h-auto p-0 text-xs"
							onClick={() => updatePersonality({ tom: null, tratamento: null })}
						>
							Deixar com as instruções
						</Button>
					) : (
						"Sem escolha, vale o que as instruções dizem"
					)
				}
			>
				<AgentOptionCards
					label="Tom de voz"
					value={personalidade.tom ?? ("" as TAiAgentVoiceToneEnum)}
					onChange={(tom) => updatePersonality({ tom })}
					options={[
						{ value: "SIMPATICO", label: "Simpático", description: "Caloroso, chama o cliente pelo nome.", icon: SmileIcon, tone: "blue" },
						{ value: "PROFISSIONAL", label: "Profissional", description: "Cordial e objetivo, sem gírias.", icon: BriefcaseIcon, tone: "blue" },
						{ value: "DESCONTRAIDO", label: "Descontraído", description: "Leve, com expressões do dia a dia.", icon: SparkleIcon, tone: "blue" },
					]}
				/>
				<div className="flex flex-wrap items-center justify-between gap-2">
					<span className="text-sm font-bold tracking-tight">Trata o cliente por</span>
					<AgentSegmented
						label="Trata o cliente por"
						value={personalidade.tratamento}
						onChange={(tratamento) => updatePersonality({ tratamento })}
						options={[
							{ value: "VOCE", label: "VOCÊ" },
							{ value: "SENHOR", label: "O SENHOR, A SENHORA" },
						]}
					/>
				</div>
				{personalidade.tom ? (
					<AgentChatPreview
						label="ASSIM ELE RESPONDERIA"
						lines={[
							{ from: "cliente", text: "oi, vcs abrem domingo?" },
							{ from: "agente", text: EXAMPLES[personalidade.tom][personalidade.tratamento ?? "VOCE"] },
						]}
					/>
				) : null}
			</AgentSection>

			<AgentSection label="REGRAS DA LOJA">
				<AgentSettingRow
					icon={PenIcon}
					tone="blue"
					title="Instruções próprias"
					description="O jeito da sua loja de atender. Fatos sobre a loja, como horário e pagamento, ficam melhor em “O que ele sabe”."
					stacked
				>
					<Textarea
						value={state.agente.instrucoes}
						onChange={(event) => updateAgent({ instrucoes: event.target.value })}
						aria-label="Instruções do agente"
						placeholder="Ex.: Responda curto, sem jargão. Nunca prometa prazo de entrega sem consultar."
						rows={10}
						className="min-h-48"
					/>
				</AgentSettingRow>
				<AgentDisclosure title="O que vale para toda loja" icon={ShieldIcon}>
					<ul className="flex flex-col gap-2">
						{PLATFORM_RULES.map((rule) => (
							<li key={rule} className="flex items-start gap-2 text-sm">
								<span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground" />
								{rule}
							</li>
						))}
					</ul>
					<p className="text-xs text-muted-foreground">Essas regras vêm do sistema e não podem ser desligadas.</p>
				</AgentDisclosure>
			</AgentSection>
		</AgentEditDialog>
	);
}
