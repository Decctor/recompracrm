/**
 * Quando uma venda pode ser excluída, e o que a exclusão apaga.
 *
 * A regra separa dois tipos de efeito:
 * - Efeito que só existe aqui dentro (lançamento estornado, recebimento que nunca entrou, o valor
 *   esperado de uma sessão de caixa): a exclusão apaga, e o usuário decide depois de ver a lista.
 * - Efeito com contraparte lá fora (SEFAZ, provedor de pagamento, extrato bancário conciliado,
 *   estoque, recebimento que ainda vale): bloqueia. Apagar o registro criaria uma divergência que
 *   ninguém consegue desfazer.
 *
 * A forma de pagamento e o tipo da conta não decidem nada: um cartão estornado na conta bancária
 * não tem mais efeito que um dinheiro estornado na gaveta. O que importa é se o recebimento ainda
 * vale e se há um registro dele fora do sistema.
 */

export const SALE_DELETION_REVERSED_TRANSACTION_STATUSES = ["CANCELADO", "ESTORNADO"] as const;

export type TSaleDeletionTransaction = {
	id: string;
	metodo: string;
	tipo: string;
	valor: number;
	dataEfetivacao: Date | string | null;
	sessaoVendaId: string | null;
	provedorReferencia: string | null;
	provedorStatus: string | null;
	contaFinanceiraId: string | null;
};

export type TSaleDeletionEntry = {
	id: string;
	origemTipo: string;
	transacoesFinanceiras: TSaleDeletionTransaction[];
};

export type TSaleDeletionFacts = {
	processamentoOrigem: string | null;
	statusVenda: string | null;
	sessaoVendaId: string | null;
	lancamentosContabeis: TSaleDeletionEntry[];
	temDocumentoFiscal: boolean;
	temRecebimentoParcialConta: boolean;
	/** Cobrança remota ou tentativa na maquininha integrada: a exclusão da venda apagaria o histórico em cascata. */
	temCobrancaIntegrada: boolean;
	/** Documento fiscal, compra ou recorrência apontando para um lançamento da venda. */
	temVinculoNoLancamento: boolean;
	temContaFinanceiraDesconhecida: boolean;
	temConciliacaoBancaria: boolean;
	/** Sessão fechada cuja conferência já não bate com os movimentos: o recálculo recusaria. */
	temConferenciaSessaoDivergente: boolean;
	temMovimentacaoEstoque: boolean;
	temItemEmAtendimento: boolean;
};

export type TSaleDeletionBlockerCode =
	| "ORIGEM_EXTERNA"
	| "VENDA_CONFIRMADA"
	| "VENDA_NAO_CANCELADA"
	| "DOCUMENTO_FISCAL"
	| "RECEBIMENTO_PARCIAL_CONTA"
	| "COBRANCA_INTEGRADA"
	| "PAGAMENTO_INTEGRADO"
	| "RECEBIMENTO_ATIVO"
	| "LANCAMENTO_NAO_VENDA"
	| "OUTRA_SESSAO"
	| "VINCULO_NO_LANCAMENTO"
	| "CONTA_DESCONHECIDA"
	| "CONCILIACAO_BANCARIA"
	| "CONFERENCIA_DIVERGENTE"
	| "ESTOQUE"
	| "ITEM_EM_ATENDIMENTO";

export type TSaleDeletionBlocker = { codigo: TSaleDeletionBlockerCode; mensagem: string };

export function isReversedTransactionStatus(status: string | null | undefined) {
	return !!status && (SALE_DELETION_REVERSED_TRANSACTION_STATUSES as readonly string[]).includes(status);
}

export type TSaleDeletionTransactionSituation = "ESTORNADO" | "CANCELADO" | "PENDENTE" | "ATIVO";

/** ATIVO = o recebimento ainda vale (efetivado sem estorno, ou pendente dentro de um caixa). */
export function resolveSaleDeletionTransactionSituation(transaction: TSaleDeletionTransaction): TSaleDeletionTransactionSituation {
	if (transaction.dataEfetivacao) return transaction.provedorStatus === "ESTORNADO" ? "ESTORNADO" : "ATIVO";
	if (transaction.provedorStatus === "ESTORNADO" || transaction.provedorStatus === "CANCELADO") return transaction.provedorStatus;
	// Pendente fora do caixa (fiado, boleto a vencer) não movimentou saldo nenhum. Dentro do caixa,
	// conta no esperado da sessão como cobrança em aberto na maquininha.
	return transaction.sessaoVendaId ? "ATIVO" : "PENDENTE";
}

export function resolveSaleDeletionBlockers(facts: TSaleDeletionFacts): TSaleDeletionBlocker[] {
	const blockers: TSaleDeletionBlocker[] = [];
	const add = (codigo: TSaleDeletionBlockerCode, mensagem: string) => blockers.push({ codigo, mensagem });

	if (facts.processamentoOrigem !== "INTERNO") {
		add("ORIGEM_EXTERNA", "Somente vendas de origem interna podem ser excluídas. Vendas de integrações voltam na próxima sincronização.");
	}
	if (facts.statusVenda === "CONFIRMADA") {
		add("VENDA_CONFIRMADA", "Vendas confirmadas precisam ser canceladas antes. Use CANCELAR VENDA e depois exclua.");
	}
	if (facts.temDocumentoFiscal) {
		add("DOCUMENTO_FISCAL", "A venda tem documento fiscal vinculado. O registro também existe na SEFAZ.");
	}
	if (facts.temRecebimentoParcialConta) {
		add("RECEBIMENTO_PARCIAL_CONTA", "A venda tem recebimentos parciais registrados na conta (comanda).");
	}
	if (facts.temCobrancaIntegrada) {
		add(
			"COBRANCA_INTEGRADA",
			"A venda tem cobrança ou tentativa de pagamento integrada (link, maquininha TEF). O histórico também existe no provedor.",
		);
	}

	const transactions = facts.lancamentosContabeis.flatMap((entry) => entry.transacoesFinanceiras);
	if (facts.lancamentosContabeis.length > 0 && facts.statusVenda !== "CANCELADA" && facts.statusVenda !== "CONFIRMADA") {
		add("VENDA_NAO_CANCELADA", "A venda tem lançamentos financeiros. Cancele a venda com estorno antes de excluir.");
	}
	if (facts.lancamentosContabeis.some((entry) => entry.origemTipo !== "VENDA" && entry.origemTipo !== "ESTORNO")) {
		add("LANCAMENTO_NAO_VENDA", "A venda tem lançamento contábil que não é da própria venda nem do seu estorno.");
	}
	if (transactions.some((transaction) => !!transaction.provedorReferencia)) {
		add("PAGAMENTO_INTEGRADO", "Há recebimento feito por pagamento integrado. O registro também existe no provedor.");
	}
	if (facts.statusVenda !== "CONFIRMADA" && transactions.some((transaction) => resolveSaleDeletionTransactionSituation(transaction) === "ATIVO")) {
		add("RECEBIMENTO_ATIVO", "Há recebimento que ainda vale (efetivado sem estorno ou em aberto no caixa). Estorne-o antes de excluir.");
	}
	if (transactions.some((transaction) => !!transaction.sessaoVendaId && transaction.sessaoVendaId !== facts.sessaoVendaId)) {
		add("OUTRA_SESSAO", "Há movimento desta venda em outra sessão de caixa (por exemplo, devolução em dinheiro em outro dia).");
	}
	if (facts.temVinculoNoLancamento) {
		add("VINCULO_NO_LANCAMENTO", "Há documento, compra ou recorrência vinculada ao lançamento contábil da venda.");
	}
	if (facts.temContaFinanceiraDesconhecida) {
		add("CONTA_DESCONHECIDA", "Há recebimento em conta financeira que não pertence a esta organização.");
	}
	if (facts.temConciliacaoBancaria) {
		add("CONCILIACAO_BANCARIA", "Há recebimento já conciliado com o extrato bancário. Desfaça a conciliação antes.");
	}
	if (facts.temConferenciaSessaoDivergente) {
		add("CONFERENCIA_DIVERGENTE", "A conferência do caixa desta venda já não bate com os movimentos registrados, então não dá para recalculá-la.");
	}
	if (facts.temMovimentacaoEstoque) {
		add("ESTOQUE", "A venda tem movimentação de estoque vinculada.");
	}
	if (facts.temItemEmAtendimento) {
		add("ITEM_EM_ATENDIMENTO", "A venda tem itens reservados, separados ou entregues.");
	}
	return blockers;
}

/**
 * Variação do esperado por método de uma sessão quando os movimentos saem: entrada some do
 * esperado, saída (troco, devolução) volta para ele. Em centavos para não acumular erro.
 */
export function resolveSessionExpectedDeltaByMethod(transactions: Pick<TSaleDeletionTransaction, "metodo" | "tipo" | "valor">[]) {
	const deltaCents = new Map<string, number>();
	for (const transaction of transactions) {
		const signed = Math.round(transaction.valor * 100) * (transaction.tipo === "ENTRADA" ? -1 : 1);
		deltaCents.set(transaction.metodo, (deltaCents.get(transaction.metodo) ?? 0) + signed);
	}
	return [...deltaCents.entries()].filter(([, cents]) => cents !== 0).map(([metodo, cents]) => ({ metodo, delta: cents / 100 }));
}

/**
 * Mesma verificação que `recalculateSessionAfterSaleDeletion` faz depois de apagar, antecipada:
 * a conferência gravada precisa bater, método a método, com os movimentos atuais da sessão.
 */
export function isSessionReconciliationConsistent({
	totalEsperado,
	diferencaTotal,
	conferencias,
	esperadoAtual,
}: {
	totalEsperado: number | null;
	diferencaTotal: number | null;
	conferencias: { metodo: string; valorEsperado: number; diferenca: number | null }[];
	esperadoAtual: { metodo: string; valorEsperado: number }[];
}) {
	if (conferencias.length === 0) return false;
	const cents = (value: number | null | undefined) => Math.round((value ?? 0) * 100);
	if (cents(totalEsperado) !== conferencias.reduce((sum, row) => sum + cents(row.valorEsperado), 0)) return false;
	if (cents(diferencaTotal) !== conferencias.reduce((sum, row) => sum + cents(row.diferenca), 0)) return false;
	if (esperadoAtual.some((row) => !conferencias.some((conferencia) => conferencia.metodo === row.metodo))) return false;
	const currentByMethod = new Map(esperadoAtual.map((row) => [row.metodo, cents(row.valorEsperado)]));
	return conferencias.every((row) => cents(row.valorEsperado) === (currentByMethod.get(row.metodo) ?? 0));
}
