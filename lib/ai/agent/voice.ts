import type { TAiAgentCapabilities } from "@/schemas/ai-agents";

const VOICE_TONE_RULE: Record<NonNullable<TAiAgentCapabilities["personalidade"]["tom"]>, string> = {
	SIMPATICO: "Simpático e caloroso: chame o cliente pelo nome quando souber e mostre interesse no que ele procura.",
	PROFISSIONAL: "Cordial e objetivo, sem gírias nem intimidade.",
	DESCONTRAIDO: "Leve, com expressões do dia a dia, sem perder o respeito.",
};

const ADDRESS_FORM_RULE: Record<NonNullable<TAiAgentCapabilities["personalidade"]["tratamento"]>, string> = {
	VOCE: 'Trate o cliente por "você".',
	SENHOR: 'Trate o cliente por "o senhor" ou "a senhora".',
};

/**
 * Tom e tratamento escolhidos na página do agente. Vêm depois das instruções da loja e só quando
 * escolhidos: sem escolha, quem decide a voz continua sendo o texto das instruções.
 */
export function buildVoiceRules(personalidade: TAiAgentCapabilities["personalidade"]): string | null {
	const lines: string[] = [];
	if (personalidade.tom) lines.push(`- Tom: ${VOICE_TONE_RULE[personalidade.tom]}`);
	if (personalidade.tratamento) lines.push(`- ${ADDRESS_FORM_RULE[personalidade.tratamento]}`);
	if (lines.length === 0) return null;
	return `## Jeito de falar\n${lines.join("\n")}`;
}
