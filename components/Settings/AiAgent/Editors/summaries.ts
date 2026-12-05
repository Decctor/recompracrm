import type { TAiAgentCapabilities } from "@/schemas/ai-agents";

type TAttendance = TAiAgentCapabilities["atendimento"];

/** "5 s", "1 min 30 s": rótulo curto para controles. */
export function formatSeconds(seconds: number) {
	if (seconds < 60) return `${Math.round(seconds)} s`;
	const minutes = Math.floor(seconds / 60);
	const rest = Math.round(seconds % 60);
	return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

/** "5 segundos", "1 minuto": para frases. */
function spokenSeconds(seconds: number) {
	if (seconds === 0) return "logo";
	if (seconds < 60) return `${Math.round(seconds)} segundo${Math.round(seconds) === 1 ? "" : "s"}`;
	const minutes = Math.round(seconds / 60);
	return `${minutes} minuto${minutes === 1 ? "" : "s"}`;
}

function spokenMinutes(ms: number) {
	const minutes = ms / 60000;
	return Number.isInteger(minutes) ? `${minutes} min` : formatSeconds(ms / 1000);
}

/**
 * Um valor gravado fora da lista (via API ou versão antiga da tela) ainda aparece selecionado,
 * no fim da lista, em vez de o controle parecer sem escolha.
 */
export function withCurrentOption<T extends number | string>(options: Array<{ value: T; label: string }>, current: T, label: (value: T) => string) {
	if (options.some((option) => option.value === current)) return options;
	return [...options, { value: current, label: label(current) }];
}

export function describeResponseTiming(atendimento: TAttendance) {
	const delay = spokenSeconds(atendimento.atrasoRespostaMs / 1000);
	const after = atendimento.atrasoRespostaMs === 0 ? "logo depois da última mensagem do cliente" : `${delay} depois da última mensagem do cliente`;
	if (atendimento.modo === "RESERVA")
		return `Ele espera a equipe por ${spokenMinutes(atendimento.esperaHumanoMs)}. Se ninguém responder, ele entra ${after}.`;
	return `Ele responde na hora, ${after}.`;
}

/** Frase do cartão "Quando ele responde". */
export function summarizeResponses(atendimento: TAttendance) {
	const delay = atendimento.atrasoRespostaMs === 0 ? "logo depois" : `${spokenSeconds(atendimento.atrasoRespostaMs / 1000)} depois`;
	const sentence =
		atendimento.modo === "RESERVA"
			? `Só se a equipe não responder em ${spokenMinutes(atendimento.esperaHumanoMs)}.`
			: `Na hora, ${delay} da última mensagem do cliente.`;
	const owner =
		atendimento.esperaResponsavelMs === null
			? "Não assume conversas que estão com a equipe."
			: `Assume conversas paradas com a equipe após ${spokenMinutes(atendimento.esperaResponsavelMs)}.`;
	const inactivity = `Começa um atendimento novo depois de ${atendimento.inatividadeHoras ?? 36} h sem conversa.`;
	return { sentence, detail: `${owner} ${inactivity}` };
}

export function plural(count: number, singular: string, pluralForm: string) {
	return `${count} ${count === 1 ? singular : pluralForm}`;
}

/** Primeira frase das instruções, para o cartão "Personalidade". */
export function excerptInstructions(instrucoes: string, max = 160) {
	const text = instrucoes.replace(/\s+/g, " ").trim();
	if (!text) return null;
	return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}
