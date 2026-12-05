import assert from "node:assert/strict";
import { test } from "node:test";
import { AiAgentCapabilitiesSchema } from "@/schemas/ai-agents";
import { buildVoiceRules } from "./voice";

test("sem tom nem tratamento escolhidos, a voz fica com as instruções da loja", () => {
	const capacidades = AiAgentCapabilitiesSchema.parse({});
	assert.deepEqual(capacidades.personalidade, { tom: null, tratamento: null });
	assert.equal(buildVoiceRules(capacidades.personalidade), null);
});

test("tom e tratamento escolhidos viram regras do jeito de falar", () => {
	const { personalidade } = AiAgentCapabilitiesSchema.parse({ personalidade: { tom: "PROFISSIONAL", tratamento: "SENHOR" } });
	assert.equal(
		buildVoiceRules(personalidade),
		'## Jeito de falar\n- Tom: Cordial e objetivo, sem gírias nem intimidade.\n- Trate o cliente por "o senhor" ou "a senhora".',
	);
});

test("só o tratamento escolhido não inventa um tom", () => {
	assert.equal(buildVoiceRules({ tom: null, tratamento: "VOCE" }), '## Jeito de falar\n- Trate o cliente por "você".');
});

test("capacidades gravadas antes da personalidade continuam válidas", () => {
	const parsed = AiAgentCapabilitiesSchema.safeParse({ ferramentas: {}, retomadas: { habilitadas: true } });
	assert.equal(parsed.success, true);
});
