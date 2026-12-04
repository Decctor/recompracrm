import TextInput from "@/components/Inputs/TextInput";
import { Switch } from "@/components/ui/switch";
import type { TUseInternalAiAgentState } from "@/state-hooks/use-internal-ai-agent-state";

type GeneralBlockProps = {
	state: TUseInternalAiAgentState["state"];
	updateAgent: TUseInternalAiAgentState["updateAgent"];
};

/** Identidade e estado. Um agente PAUSADO segue editável, mas não é executado. */
export default function GeneralBlock({ state, updateAgent }: GeneralBlockProps) {
	const isActive = state.agente.status === "ATIVO";

	return (
		<div className="flex w-full flex-col gap-4">
			<div className="flex w-full flex-col gap-1 rounded-lg border border-border bg-card px-4 py-3">
				<div className="flex items-center justify-between gap-4">
					<div className="flex flex-col">
						<h3 className="text-sm font-bold tracking-tight">{isActive ? "AGENTE ATIVO" : "AGENTE PAUSADO"}</h3>
						<p className="text-xs text-muted-foreground">
							{isActive
								? "O agente responde automaticamente nos números com atendimento por IA habilitado."
								: "O agente não responde a ninguém. As configurações continuam editáveis."}
						</p>
					</div>
					<Switch checked={isActive} onCheckedChange={(checked) => updateAgent({ status: checked ? "ATIVO" : "PAUSADO" })} />
				</div>
			</div>

			<TextInput
				label="NOME DO AGENTE"
				placeholder="Ex.: Assistente da Loja"
				value={state.agente.nome}
				handleChange={(value) => updateAgent({ nome: value })}
			/>
		</div>
	);
}
