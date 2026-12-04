import type { TAiAgentCapabilities } from "@/schemas/ai-agents";
import type { TAiAgentHandoffSubjectEnum } from "@/schemas/enums";

/**
 * Para quem vai uma transferência da IA. Pura de propósito: `transferChatToHuman` lê os fatos
 * (quem pode receber, quantos atendimentos cada um tem, quem atendeu este chat) e esta função
 * decide. Testada em `handoff-routing.test.ts`.
 *
 * A ordem é do mais específico para o mais geral:
 * 1. o cliente pediu alguém pelo nome (vale mesmo para quem está fora da lista);
 * 2. regra do assunto;
 * 3. quem atendeu este chat por último, se estiver na lista;
 * 4. a distribuição escolhida, dentro da lista.
 *
 * Os passos 1 e 2 só apontam para quem tem a permissão de receber transferências: a permissão é a
 * fronteira de quem pode ser destino, e esta configuração escolhe dentro dela. Sem ninguém na
 * lista, a decisão é a fila da equipe — nunca um erro, que deixava o cliente sem resposta.
 */

export type THandoffRoutingConfig = TAiAgentCapabilities["transferencia"];

export type THandoffCandidate = {
	id: string;
	nome: string;
	/** Atendimentos em andamento com esta pessoa como responsável. */
	atendimentosAbertos: number;
	/** Última vez que recebeu uma conversa da IA. `null` = nunca recebeu. */
	ultimaTransferenciaIa: Date | null;
};

export type THandoffRoutingCriterion = "PEDIDO_POR_NOME" | "REGRA" | "ULTIMO_RESPONSAVEL" | "MENOS_ABERTOS" | "RODIZIO";

export type THandoffRoutingDecision = { usuarioId: string; criterio: THandoffRoutingCriterion } | { usuarioId: null; criterio: "FILA" };

/** Quanto tempo vale "quem atendeu da última vez". */
export const HANDOFF_LAST_RESPONSIBLE_WINDOW_DAYS = 30;

/**
 * Palavras que não identificam ninguém: tratamento ("seu", "dona") e partículas de nome ("da",
 * "dos"), que casariam "Maria da Silva" com qualquer frase que tenha um "da".
 */
const NAME_FILLER_WORDS = new Set([
	"o",
	"a",
	"e",
	"de",
	"da",
	"do",
	"das",
	"dos",
	"com",
	"seu",
	"sua",
	"sr",
	"sra",
	"dona",
	"dono",
	"senhor",
	"senhora",
	"dr",
	"dra",
]);

function nameTokens(value: string): string[] {
	return value
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((token) => token.length > 0);
}

/**
 * Acha a pessoa que o cliente pediu. O pedido pode vir como nome ("Roberto") ou como frase
 * ("quero falar com a Juliana"), então cada pessoa marca um ponto por palavra do próprio nome que
 * aparece no pedido, e vence a maior pontuação. Empate = ninguém: com duas Julianas e só
 * "Juliana" no pedido, a regra seguinte decide, em vez de entregar à Juliana errada.
 */
export function matchRequestedTeamMember<T extends { id: string; nome: string }>(requested: string | null | undefined, members: T[]): T | null {
	if (!requested) return null;
	const wanted = new Set(nameTokens(requested).filter((token) => !NAME_FILLER_WORDS.has(token)));
	if (wanted.size === 0) return null;

	let best: T | null = null;
	let bestScore = 0;
	let tied = false;
	for (const member of members) {
		const score = new Set(nameTokens(member.nome).filter((token) => !NAME_FILLER_WORDS.has(token) && wanted.has(token))).size;
		if (score === 0) continue;
		if (score > bestScore) {
			best = member;
			bestScore = score;
			tied = false;
		} else if (score === bestScore) {
			tied = true;
		}
	}
	return tied ? null : best;
}

function byLeastRecentHandoff(a: THandoffCandidate, b: THandoffCandidate): number {
	const aTime = a.ultimaTransferenciaIa?.getTime() ?? Number.NEGATIVE_INFINITY;
	const bTime = b.ultimaTransferenciaIa?.getTime() ?? Number.NEGATIVE_INFINITY;
	return aTime - bTime;
}

function byOpenAttendances(a: THandoffCandidate, b: THandoffCandidate): number {
	return a.atendimentosAbertos - b.atendimentosAbertos;
}

function byName(a: THandoffCandidate, b: THandoffCandidate): number {
	return a.nome.localeCompare(b.nome, "pt-BR");
}

/**
 * Desempates determinísticos: com um sorteio, duas transferências seguidas podiam cair na mesma
 * pessoa e ninguém conseguiria explicar por quê.
 */
function pickByDistribution(pool: THandoffCandidate[], distribuicao: THandoffRoutingConfig["distribuicao"]): THandoffCandidate {
	const sorted = [...pool].sort((a, b) =>
		distribuicao === "RODIZIO"
			? byLeastRecentHandoff(a, b) || byOpenAttendances(a, b) || byName(a, b)
			: byOpenAttendances(a, b) || byLeastRecentHandoff(a, b) || byName(a, b),
	);
	return sorted[0];
}

export function resolveHandoffRecipient({
	config,
	candidatos,
	assunto,
	pessoaSolicitada,
	ultimoResponsavelId,
}: {
	config: THandoffRoutingConfig;
	/** Todos os membros com a permissão de receber transferências. */
	candidatos: THandoffCandidate[];
	assunto: TAiAgentHandoffSubjectEnum | null | undefined;
	pessoaSolicitada: string | null | undefined;
	/** Quem atendeu este chat por último, dentro da janela. */
	ultimoResponsavelId: string | null | undefined;
}): THandoffRoutingDecision {
	if (config.pedidoPorNome) {
		const requested = matchRequestedTeamMember(pessoaSolicitada, candidatos);
		if (requested) return { usuarioId: requested.id, criterio: "PEDIDO_POR_NOME" };
	}

	if (assunto) {
		// Primeira regra do assunto vence: o schema não barra repetidas (ver `transferencia`).
		const rule = config.regras.find((regra) => regra.assunto === assunto);
		if (rule && candidatos.some((candidato) => candidato.id === rule.usuarioId)) return { usuarioId: rule.usuarioId, criterio: "REGRA" };
	}

	const excluded = new Set(config.usuarioIdsExcluidos);
	const pool = candidatos.filter((candidato) => !excluded.has(candidato.id));
	if (pool.length === 0) return { usuarioId: null, criterio: "FILA" };

	if (config.preferirUltimoResponsavel && ultimoResponsavelId && pool.some((candidato) => candidato.id === ultimoResponsavelId)) {
		return { usuarioId: ultimoResponsavelId, criterio: "ULTIMO_RESPONSAVEL" };
	}

	const picked = pickByDistribution(pool, config.distribuicao);
	return { usuarioId: picked.id, criterio: config.distribuicao };
}
