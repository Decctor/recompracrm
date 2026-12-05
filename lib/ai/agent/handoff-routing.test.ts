import assert from "node:assert/strict";
import test from "node:test";
import { AiAgentCapabilitiesSchema } from "@/schemas/ai-agents";
import { type THandoffCandidate, type THandoffRoutingConfig, matchRequestedTeamMember, resolveHandoffRecipient } from "./handoff-routing";

const DEFAULT_CONFIG = AiAgentCapabilitiesSchema.parse({}).transferencia;

function config(overrides: Partial<THandoffRoutingConfig> = {}): THandoffRoutingConfig {
	return { ...DEFAULT_CONFIG, ...overrides };
}

const fernanda: THandoffCandidate = {
	id: "fernanda",
	nome: "Fernanda Alves",
	atendimentosAbertos: 3,
	ultimaTransferenciaIa: new Date("2026-12-03T10:00:00Z"),
};
const juliana: THandoffCandidate = {
	id: "juliana",
	nome: "Juliana Costa",
	atendimentosAbertos: 5,
	ultimaTransferenciaIa: new Date("2026-12-01T10:00:00Z"),
};
const roberto: THandoffCandidate = { id: "roberto", nome: "Roberto Lima", atendimentosAbertos: 1, ultimaTransferenciaIa: null };
const TEAM = [fernanda, juliana, roberto];

test("o default preserva a lista inteira e distribui por menos atendimentos abertos", () => {
	assert.deepEqual(DEFAULT_CONFIG, {
		usuarioIdsExcluidos: [],
		distribuicao: "MENOS_ABERTOS",
		pedidoPorNome: true,
		preferirUltimoResponsavel: true,
		regras: [],
	});
	const decision = resolveHandoffRecipient({
		config: DEFAULT_CONFIG,
		candidatos: TEAM,
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: null,
	});
	assert.deepEqual(decision, { usuarioId: "roberto", criterio: "MENOS_ABERTOS" });
});

test("quem está fora da lista não recebe pela distribuição", () => {
	const decision = resolveHandoffRecipient({
		config: config({ usuarioIdsExcluidos: ["roberto"] }),
		candidatos: TEAM,
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: null,
	});
	assert.deepEqual(decision, { usuarioId: "fernanda", criterio: "MENOS_ABERTOS" });
});

test("rodízio entrega a quem recebeu da IA há mais tempo, nunca recebeu primeiro", () => {
	const decision = resolveHandoffRecipient({
		config: config({ distribuicao: "RODIZIO" }),
		candidatos: TEAM,
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: null,
	});
	assert.deepEqual(decision, { usuarioId: "roberto", criterio: "RODIZIO" });

	const withoutRoberto = resolveHandoffRecipient({
		config: config({ distribuicao: "RODIZIO", usuarioIdsExcluidos: ["roberto"] }),
		candidatos: TEAM,
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: null,
	});
	assert.deepEqual(withoutRoberto, { usuarioId: "juliana", criterio: "RODIZIO" });
});

test("empate em atendimentos abertos cai em quem recebeu da IA há mais tempo", () => {
	const tied = [
		{ ...fernanda, atendimentosAbertos: 2 },
		{ ...juliana, atendimentosAbertos: 2 },
	];
	const decision = resolveHandoffRecipient({
		config: DEFAULT_CONFIG,
		candidatos: tied,
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: null,
	});
	assert.equal(decision.usuarioId, "juliana");
});

test("lista vazia manda para a fila em vez de falhar", () => {
	const decision = resolveHandoffRecipient({
		config: config({ usuarioIdsExcluidos: ["fernanda", "juliana", "roberto"] }),
		candidatos: TEAM,
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: null,
	});
	assert.deepEqual(decision, { usuarioId: null, criterio: "FILA" });

	const nobodyWithPermission = resolveHandoffRecipient({
		config: DEFAULT_CONFIG,
		candidatos: [],
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: null,
	});
	assert.deepEqual(nobodyWithPermission, { usuarioId: null, criterio: "FILA" });
});

test("regra do assunto vale antes da lista, mesmo para quem está fora dela", () => {
	const decision = resolveHandoffRecipient({
		config: config({ usuarioIdsExcluidos: ["roberto"], regras: [{ assunto: "RECLAMACAO", usuarioId: "roberto" }] }),
		candidatos: TEAM,
		assunto: "RECLAMACAO",
		pessoaSolicitada: null,
		ultimoResponsavelId: "fernanda",
	});
	assert.deepEqual(decision, { usuarioId: "roberto", criterio: "REGRA" });
});

test("regra para quem perdeu a permissão é ignorada", () => {
	const decision = resolveHandoffRecipient({
		config: config({ regras: [{ assunto: "RECLAMACAO", usuarioId: "saiu-da-loja" }] }),
		candidatos: TEAM,
		assunto: "RECLAMACAO",
		pessoaSolicitada: null,
		ultimoResponsavelId: null,
	});
	assert.equal(decision.criterio, "MENOS_ABERTOS");
});

test("regra repetida: a primeira do assunto vence", () => {
	const decision = resolveHandoffRecipient({
		config: config({
			regras: [
				{ assunto: "NEGOCIACAO", usuarioId: "juliana" },
				{ assunto: "NEGOCIACAO", usuarioId: "fernanda" },
			],
		}),
		candidatos: TEAM,
		assunto: "NEGOCIACAO",
		pessoaSolicitada: null,
		ultimoResponsavelId: null,
	});
	assert.equal(decision.usuarioId, "juliana");
});

test("pedido por nome vence a regra e a lista, e pode ser desligado", () => {
	const base = {
		candidatos: TEAM,
		assunto: "RECLAMACAO" as const,
		pessoaSolicitada: "quero falar com a Juliana",
		ultimoResponsavelId: "fernanda",
	};
	const rules = { usuarioIdsExcluidos: ["juliana"], regras: [{ assunto: "RECLAMACAO" as const, usuarioId: "roberto" }] };

	assert.deepEqual(resolveHandoffRecipient({ ...base, config: config(rules) }), { usuarioId: "juliana", criterio: "PEDIDO_POR_NOME" });
	assert.deepEqual(resolveHandoffRecipient({ ...base, config: config({ ...rules, pedidoPorNome: false }) }), {
		usuarioId: "roberto",
		criterio: "REGRA",
	});
});

test("quem atendeu da última vez recebe, se estiver na lista", () => {
	const decision = resolveHandoffRecipient({
		config: DEFAULT_CONFIG,
		candidatos: TEAM,
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: "juliana",
	});
	assert.deepEqual(decision, { usuarioId: "juliana", criterio: "ULTIMO_RESPONSAVEL" });

	const outOfList = resolveHandoffRecipient({
		config: config({ usuarioIdsExcluidos: ["juliana"] }),
		candidatos: TEAM,
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: "juliana",
	});
	assert.equal(outOfList.criterio, "MENOS_ABERTOS");

	const off = resolveHandoffRecipient({
		config: config({ preferirUltimoResponsavel: false }),
		candidatos: TEAM,
		assunto: null,
		pessoaSolicitada: null,
		ultimoResponsavelId: "juliana",
	});
	assert.equal(off.criterio, "MENOS_ABERTOS");
});

test("o nome pedido casa por palavras, sem acento nem caixa, e só com uma pessoa", () => {
	assert.equal(matchRequestedTeamMember("Roberto", TEAM)?.id, "roberto");
	assert.equal(matchRequestedTeamMember("seu ROBERTO lima", TEAM)?.id, "roberto");
	assert.equal(matchRequestedTeamMember("Fernánda", TEAM)?.id, "fernanda");
	assert.equal(matchRequestedTeamMember("o dono", TEAM), null);
	assert.equal(matchRequestedTeamMember("Beto", TEAM), null);
	assert.equal(matchRequestedTeamMember("", TEAM), null);
	assert.equal(matchRequestedTeamMember(null, TEAM), null);
	// Duas Julianas: ninguém, em vez de chutar.
	assert.equal(matchRequestedTeamMember("Juliana", [...TEAM, { id: "juliana-2", nome: "Juliana Prado" }]), null);
	assert.equal(matchRequestedTeamMember("Juliana Prado", [...TEAM, { id: "juliana-2", nome: "Juliana Prado" }])?.id, "juliana-2");
});

test("capacidades antigas ganham a transferência com os defaults", () => {
	const capabilities = AiAgentCapabilitiesSchema.parse({ ferramentas: { "atendimento.transferir_para_humano": { habilitada: true } } });
	assert.deepEqual(capabilities.transferencia, DEFAULT_CONFIG);
	// Uma regra repetida não pode derrubar o parse (e com ele o fallback para todos os defaults).
	const repeated = AiAgentCapabilitiesSchema.safeParse({
		transferencia: {
			regras: [
				{ assunto: "RECLAMACAO", usuarioId: "a" },
				{ assunto: "RECLAMACAO", usuarioId: "b" },
			],
		},
	});
	assert.equal(repeated.success, true);
});
