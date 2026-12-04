import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";
import ModelSelectorField from "./ModelSelectorField";

type ModelBlockProps = {
	state: TUseInternalAiAgentState["state"];
	updateModelConfig: TUseInternalAiAgentState["updateModelConfig"];
	/**
	 * Escolher o modelo é da plataforma: a lista mostra preço por token, e a loja nunca vê quanto
	 * o agente custa. A rota de modelos e o PUT do agente aplicam a mesma regra.
	 */
	canChooseModel: boolean;
};

/** Ajustes finos de como o agente escreve. */
export default function ModelBlock({ state, updateModelConfig, canChooseModel }: ModelBlockProps) {
	const temperature = state.agente.modeloConfig.temperatura ?? 1;

	return (
		<div className="flex w-full flex-col gap-4">
			{canChooseModel ? <ModelSelectorField value={state.agente.modeloConfig.modelo} onChange={(modelo) => updateModelConfig({ modelo })} /> : null}

			<div className="flex w-full flex-col gap-2">
				<div className="flex items-center justify-between">
					<span className="text-sm font-medium tracking-tight">CRIATIVIDADE</span>
					<span className="text-sm font-bold text-primary">{temperature.toFixed(1)}</span>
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
				<p className="text-xs text-muted-foreground">
					Valores baixos deixam as respostas mais previsíveis e literais; valores altos, mais variadas. Para atendimento, entre 0,3 e 0,8 costuma funcionar
					melhor.
				</p>
			</div>
		</div>
	);
}
