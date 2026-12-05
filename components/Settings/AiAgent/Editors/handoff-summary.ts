import type { TAiAgentCapabilities } from "@/schemas/ai-agents";
import type { TAiAgentHandoffDistributionEnum, TAiAgentHandoffSubjectEnum } from "@/schemas/enums";

type TRecipient = { id: string; nome: string; podeReceber: boolean };
type THandoffSettings = TAiAgentCapabilities["transferencia"];

export const HANDOFF_SUBJECT_LABEL: Record<TAiAgentHandoffSubjectEnum, string> = {
	RECLAMACAO: "Reclamação",
	ORCAMENTO_OU_PEDIDO: "Orçamento ou pedido",
	NEGOCIACAO: "Negociação de preço",
	PEDIU_ATENDENTE: "Cliente pediu um atendente",
	OUTRO: "Outros assuntos",
};

const DISTRIBUTION_PHRASE: Record<TAiAgentHandoffDistributionEnum, string> = {
	MENOS_ABERTOS: "quem tiver menos conversas abertas",
	RODIZIO: "um de cada vez, em rodízio",
};

export function firstName(nome: string) {
	return nome.trim().split(/\s+/)[0] ?? nome;
}

function joinWithOr(items: string[]) {
	if (items.length <= 1) return items.join("");
	if (items.length > 3) return `${items.slice(0, 2).join(", ")} ou mais ${items.length - 2}`;
	return `${items.slice(0, -1).join(", ")} ou ${items[items.length - 1]}`;
}

/** Quem está na lista: tem a permissão de receber e não foi tirado dela. */
export function resolveHandoffList(transferencia: THandoffSettings, recipients: TRecipient[] | undefined) {
	const excluded = new Set(transferencia.usuarioIdsExcluidos);
	return (recipients ?? []).filter((usuario) => usuario.podeReceber && !excluded.has(usuario.id));
}

/**
 * Para quem a conversa vai, em frases — o resumo do cartão e a linha dentro de "O que ele pode
 * fazer". Sem a equipe carregada, não arrisca nomes.
 */
export function describeHandoffTargets(transferencia: THandoffSettings, recipients: TRecipient[] | undefined) {
	if (!recipients) return { title: "Vai para a equipe", sentence: "Para a equipe.", detail: null, rules: [] as string[] };
	const list = resolveHandoffList(transferencia, recipients);
	const names = list.map((usuario) => firstName(usuario.nome));
	const byId = new Map(recipients.map((usuario) => [usuario.id, usuario]));

	const rules = transferencia.regras
		.map((regra) => {
			const target = byId.get(regra.usuarioId);
			if (!target?.podeReceber) return null;
			return { assunto: HANDOFF_SUBJECT_LABEL[regra.assunto], nome: firstName(target.nome) };
		})
		.filter((regra): regra is { assunto: string; nome: string } => regra !== null);
	const ruleChips = rules.map((regra) => `${regra.assunto} → ${regra.nome}`);
	if (transferencia.pedidoPorNome) ruleChips.push("Pedido por nome → a pessoa pedida");

	const detailParts = rules.map((regra) => `${regra.assunto} vai para ${regra.nome}.`);
	if (transferencia.pedidoPorNome) detailParts.push("Pedidos por nome vão para a pessoa pedida.");

	if (names.length === 0)
		return {
			title: "Vai para a fila da equipe",
			sentence: "Para a fila da equipe, sem responsável, até alguém assumir.",
			detail: detailParts.join(" ") || null,
			rules: ruleChips,
		};
	return {
		title: `Vai para ${joinWithOr(names)}`,
		sentence: names.length === 1 ? `Para ${names[0]}.` : `Para ${joinWithOr(names)}, ${DISTRIBUTION_PHRASE[transferencia.distribuicao]}.`,
		detail: detailParts.join(" ") || null,
		rules: ruleChips,
	};
}
