import type { TAiKnowledgeSubjectEnum, TAiKnowledgeSubjectOriginEnum } from "@/schemas/enums";

/**
 * Catálogo de assuntos do conhecimento do agente. Puro: a tela lê o rótulo, o Jev lê a descrição.
 *
 * A descrição é o critério da escolha do Jev, então diz o que entra e, quando há vizinho parecido,
 * o que não entra ("retirada" não é "entrega"). O grupo só ordena o seletor da tela.
 */
export const KNOWLEDGE_SUBJECT_GROUPS = ["A loja", "Pagamento", "Pedido e entrega", "Depois da compra", "Produtos", "Serviços", "Outros"] as const;
export type TKnowledgeSubjectGroup = (typeof KNOWLEDGE_SUBJECT_GROUPS)[number];

export const KNOWLEDGE_SUBJECTS: Record<TAiKnowledgeSubjectEnum, { label: string; descricao: string; grupo: TKnowledgeSubjectGroup }> = {
	HORARIO: { label: "Horário", grupo: "A loja", descricao: "Horário de funcionamento, feriados, plantão, quando abre e fecha" },
	LOCALIZACAO: { label: "Endereço", grupo: "A loja", descricao: "Endereço, como chegar, estacionamento, unidades e filiais" },
	CONTATO: { label: "Contato", grupo: "A loja", descricao: "Telefones, e-mail, redes sociais, falar com um setor específico" },
	SOBRE_A_LOJA: { label: "Sobre a loja", grupo: "A loja", descricao: "Quem somos, história, diferenciais, marcas com que a loja trabalha" },
	PAGAMENTO: {
		label: "Pagamento",
		grupo: "Pagamento",
		descricao: "Formas de pagamento: Pix, cartão, dinheiro, boleto, parcelamento no cartão, sinal",
	},
	CREDIARIO: { label: "Crediário", grupo: "Pagamento", descricao: "Crediário, carnê, venda a prazo, fiado, análise ou limite de crédito" },
	ATACADO: { label: "Atacado", grupo: "Pagamento", descricao: "Venda no atacado, revenda, pedido mínimo, preço por quantidade" },
	PROMOCOES: { label: "Promoções", grupo: "Pagamento", descricao: "Promoções, descontos, liquidação, ofertas de datas especiais" },
	FIDELIDADE: { label: "Fidelidade", grupo: "Pagamento", descricao: "Programa de fidelidade, cashback, pontos, cupons, clube de vantagens" },
	NOTA_FISCAL: { label: "Nota fiscal", grupo: "Pagamento", descricao: "Nota fiscal, CPF ou CNPJ na nota, segunda via, comprovante" },
	ENTREGA: { label: "Entrega", grupo: "Pedido e entrega", descricao: "Entrega em casa, frete, área atendida, prazo de entrega, envio pelos correios" },
	RETIRADA: { label: "Retirada", grupo: "Pedido e entrega", descricao: "Retirar na loja, separar ou reservar o pedido para buscar depois" },
	PEDIDOS_ONLINE: {
		label: "Pedido online",
		grupo: "Pedido e entrega",
		descricao: "Como comprar pelo site, aplicativo ou WhatsApp, acompanhar ou cancelar um pedido",
	},
	ENCOMENDAS: {
		label: "Encomendas",
		grupo: "Pedido e entrega",
		descricao: "Encomendas, produtos sob medida ou sob encomenda, prazo de produção, personalização",
	},
	TROCAS_E_DEVOLUCOES: {
		label: "Trocas e devoluções",
		grupo: "Depois da compra",
		descricao: "Trocas, devoluções, arrependimento, reembolso, prazo para trocar",
	},
	GARANTIA: { label: "Garantia", grupo: "Depois da compra", descricao: "Garantia, defeito, assistência técnica, conserto" },
	INSTALACAO_E_MONTAGEM: { label: "Instalação", grupo: "Depois da compra", descricao: "Instalação, montagem, manutenção feita pela loja" },
	PRODUTOS: { label: "Produtos", grupo: "Produtos", descricao: "O que a loja vende, linhas de produtos, marcas, novidades, disponibilidade em geral" },
	TAMANHOS_E_MEDIDAS: { label: "Tamanhos", grupo: "Produtos", descricao: "Tabela de tamanhos, numeração, medidas, como escolher o tamanho" },
	CUIDADOS_E_USO: { label: "Cuidados e uso", grupo: "Produtos", descricao: "Modo de usar, conservação, lavagem, validade, cuidados com o produto" },
	CARDAPIO: { label: "Cardápio", grupo: "Produtos", descricao: "Cardápio, pratos, sabores, opções do dia, porções" },
	ALERGENICOS_E_DIETAS: {
		label: "Ingredientes e dietas",
		grupo: "Produtos",
		descricao: "Ingredientes, alergênicos, glúten, lactose, opções veganas, vegetarianas ou sem açúcar",
	},
	MEDICAMENTOS: { label: "Medicamentos", grupo: "Produtos", descricao: "Receita médica, medicamentos controlados, genéricos, Farmácia Popular" },
	SERVICOS_PET: { label: "Serviços pet", grupo: "Serviços", descricao: "Banho e tosa, veterinário, vacinas, hotel ou creche para animais" },
	AGENDAMENTO: { label: "Agendamento", grupo: "Serviços", descricao: "Agendar, remarcar ou cancelar horário, reserva de mesa, horários disponíveis" },
	SERVICOS: { label: "Serviços", grupo: "Serviços", descricao: "Serviços que a loja oferece, como funcionam, quanto tempo levam" },
	POLITICAS: { label: "Políticas", grupo: "Outros", descricao: "Regras e condições gerais da loja que não cabem nos outros assuntos" },
	TRABALHE_CONOSCO: { label: "Trabalhe conosco", grupo: "Outros", descricao: "Vagas, currículo, parcerias, fornecedores" },
	OUTRO: { label: "Outro assunto", grupo: "Outros", descricao: "Não se encaixa em nenhum dos anteriores" },
};

/** Critérios da pergunta de escolha do Jev: a chave é o valor do enum, o texto é a descrição. */
export const KNOWLEDGE_SUBJECT_CRITERIA = Object.fromEntries(
	Object.entries(KNOWLEDGE_SUBJECTS).map(([assunto, subject]) => [assunto, `${subject.label}: ${subject.descricao}`]),
) as Record<TAiKnowledgeSubjectEnum, string>;

/** Abaixo disso a escolha do Jev é palpite: o bloco fica como "Outro assunto" em vez de um ícone errado. */
export const KNOWLEDGE_SUBJECT_MIN_PROBABILITY = 0.45;

// ============================================================================
// O QUE CLASSIFICAR AO SALVAR
// ============================================================================

type TKnowledgeBlockSubjectInput = {
	id?: string;
	titulo: string;
	conteudo: string;
	assunto?: TAiKnowledgeSubjectEnum | null;
	assuntoOrigem?: TAiKnowledgeSubjectOriginEnum | null;
	deletar?: boolean;
};
type TStoredKnowledgeBlockSubject = {
	id: string;
	titulo: string;
	conteudo: string;
	assunto: TAiKnowledgeSubjectEnum | null;
	assuntoOrigem: TAiKnowledgeSubjectOriginEnum | null;
};

export type TKnowledgeSubjectDecision =
	| { acao: "MANTER"; assunto: TAiKnowledgeSubjectEnum | null; assuntoOrigem: TAiKnowledgeSubjectOriginEnum | null }
	| { acao: "CLASSIFICAR" };

/**
 * O que fazer com o assunto de cada bloco no PUT do agente.
 *
 * - Escolha da loja (`MANUAL`) vale como veio: é a única origem em que o cliente é a fonte.
 * - Bloco salvo, com o mesmo texto e um assunto do Jev: mantém o que está no banco. O assunto
 *   que o navegador mandou com origem `IA` é ignorado — só o servidor classifica.
 * - O resto (bloco novo, texto mudou, nunca classificado ou a loja desfez a escolha) vai ao Jev.
 *
 * Blocos removidos não entram: a tabela os apaga.
 */
export function resolveKnowledgeSubjectDecisions(
	blocks: TKnowledgeBlockSubjectInput[],
	stored: TStoredKnowledgeBlockSubject[],
): TKnowledgeSubjectDecision[] {
	const storedById = new Map(stored.map((block) => [block.id, block]));
	return blocks.map((block) => {
		if (block.deletar) return { acao: "MANTER", assunto: block.assunto ?? null, assuntoOrigem: block.assuntoOrigem ?? null };
		if (block.assuntoOrigem === "MANUAL" && block.assunto) return { acao: "MANTER", assunto: block.assunto, assuntoOrigem: "MANUAL" };

		const current = block.id ? storedById.get(block.id) : undefined;
		const sameText = current !== undefined && current.titulo === block.titulo && current.conteudo === block.conteudo;
		if (sameText && current.assunto && current.assuntoOrigem === "IA") return { acao: "MANTER", assunto: current.assunto, assuntoOrigem: "IA" };

		return { acao: "CLASSIFICAR" };
	});
}

// ============================================================================
// O QUE FALTA ELE SABER
// ============================================================================

/** Quantas conversas do mesmo assunto, no período, antes de virar sugestão. Uma só é acaso. */
export const KNOWLEDGE_GAP_MIN_CONVERSATIONS = 3;
export const KNOWLEDGE_GAP_WINDOW_DAYS = 30;
export const KNOWLEDGE_GAP_MAX_SUGGESTIONS = 2;

export type TKnowledgeGap = { assunto: TAiKnowledgeSubjectEnum; conversas: number };

/**
 * Assuntos que fizeram o agente passar conversas para a equipe por falta de informação e que
 * nenhum bloco ligado cobre. "Outro assunto" não vira sugestão: não diz o que escrever.
 */
export function pickKnowledgeGaps({
	handoffsBySubject,
	coveredSubjects,
}: {
	handoffsBySubject: Array<{ assunto: TAiKnowledgeSubjectEnum; conversas: number }>;
	coveredSubjects: Iterable<TAiKnowledgeSubjectEnum>;
}): TKnowledgeGap[] {
	const covered = new Set(coveredSubjects);
	return handoffsBySubject
		.filter((row) => row.assunto !== "OUTRO" && !covered.has(row.assunto) && row.conversas >= KNOWLEDGE_GAP_MIN_CONVERSATIONS)
		.sort((a, b) => b.conversas - a.conversas || a.assunto.localeCompare(b.assunto))
		.slice(0, KNOWLEDGE_GAP_MAX_SUGGESTIONS);
}
