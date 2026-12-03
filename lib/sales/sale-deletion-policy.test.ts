import assert from "node:assert/strict";
import test from "node:test";
import {
	isSessionReconciliationConsistent,
	resolveSaleDeletionBlockers,
	resolveSessionExpectedDeltaByMethod,
	type TSaleDeletionFacts,
	type TSaleDeletionTransaction,
} from "./sale-deletion-policy";

const SESSION = "sessao-1";

function transaction(overrides: Partial<TSaleDeletionTransaction> = {}): TSaleDeletionTransaction {
	return {
		id: "t1",
		metodo: "CARTAO_CREDITO",
		tipo: "ENTRADA",
		valor: 9,
		dataEfetivacao: "2026-12-02T19:35:05.558Z",
		sessaoVendaId: SESSION,
		provedorReferencia: null,
		provedorStatus: "ESTORNADO",
		contaFinanceiraId: "conta-banco",
		...overrides,
	};
}

function facts(overrides: Partial<TSaleDeletionFacts> = {}): TSaleDeletionFacts {
	return {
		processamentoOrigem: "INTERNO",
		statusVenda: "CANCELADA",
		sessaoVendaId: SESSION,
		lancamentosContabeis: [
			{ id: "venda", origemTipo: "VENDA", transacoesFinanceiras: [transaction()] },
			{ id: "estorno", origemTipo: "ESTORNO", transacoesFinanceiras: [] },
		],
		temDocumentoFiscal: false,
		temRecebimentoParcialConta: false,
		temCobrancaIntegrada: false,
		temVinculoNoLancamento: false,
		temContaFinanceiraDesconhecida: false,
		temConciliacaoBancaria: false,
		temConferenciaSessaoDivergente: false,
		temMovimentacaoEstoque: false,
		temItemEmAtendimento: false,
		...overrides,
	};
}

const codes = (input: TSaleDeletionFacts) => resolveSaleDeletionBlockers(input).map((blocker) => blocker.codigo);

test("venda cancelada paga no cartao estornado em conta bancaria pode ser excluida", () => {
	assert.deepEqual(codes(facts()), []);
});

test("dinheiro estornado na gaveta continua podendo ser excluido", () => {
	const cash = transaction({ metodo: "DINHEIRO", contaFinanceiraId: "conta-caixa" });
	assert.deepEqual(codes(facts({ lancamentosContabeis: [{ id: "venda", origemTipo: "VENDA", transacoesFinanceiras: [cash] }] })), []);
});

test("estornado fora de caixa tambem pode ser excluido", () => {
	const outside = transaction({ sessaoVendaId: null });
	assert.deepEqual(
		codes(facts({ sessaoVendaId: null, lancamentosContabeis: [{ id: "venda", origemTipo: "VENDA", transacoesFinanceiras: [outside] }] })),
		[],
	);
});

test("recebimento efetivado sem estorno bloqueia", () => {
	const active = transaction({ provedorStatus: "APROVADO" });
	assert.deepEqual(codes(facts({ lancamentosContabeis: [{ id: "venda", origemTipo: "VENDA", transacoesFinanceiras: [active] }] })), [
		"RECEBIMENTO_ATIVO",
	]);
});

test("pendente dentro do caixa sem estorno bloqueia; pendente fora do caixa nao", () => {
	const pendingInSession = transaction({ dataEfetivacao: null, provedorStatus: null });
	assert.deepEqual(codes(facts({ lancamentosContabeis: [{ id: "venda", origemTipo: "VENDA", transacoesFinanceiras: [pendingInSession] }] })), [
		"RECEBIMENTO_ATIVO",
	]);
	const pendingOutside = transaction({ dataEfetivacao: null, provedorStatus: null, sessaoVendaId: null, metodo: "FIADO_NOTA" });
	assert.deepEqual(codes(facts({ lancamentosContabeis: [{ id: "venda", origemTipo: "VENDA", transacoesFinanceiras: [pendingOutside] }] })), []);
});

test("pagamento integrado bloqueia mesmo estornado", () => {
	const tef = transaction({ provedorReferencia: "nsu-123" });
	assert.deepEqual(codes(facts({ lancamentosContabeis: [{ id: "venda", origemTipo: "VENDA", transacoesFinanceiras: [tef] }] })), [
		"PAGAMENTO_INTEGRADO",
	]);
	assert.deepEqual(codes(facts({ temCobrancaIntegrada: true })), ["COBRANCA_INTEGRADA"]);
});

test("movimento em outra sessao de caixa bloqueia", () => {
	const otherSession = transaction({ sessaoVendaId: "sessao-2" });
	assert.deepEqual(codes(facts({ lancamentosContabeis: [{ id: "venda", origemTipo: "VENDA", transacoesFinanceiras: [otherSession] }] })), [
		"OUTRA_SESSAO",
	]);
});

test("venda confirmada pede cancelamento antes, sem repetir o motivo do recebimento", () => {
	const active = transaction({ provedorStatus: "APROVADO" });
	assert.deepEqual(
		codes(facts({ statusVenda: "CONFIRMADA", lancamentosContabeis: [{ id: "venda", origemTipo: "VENDA", transacoesFinanceiras: [active] }] })),
		["VENDA_CONFIRMADA"],
	);
});

test("efeitos com contraparte externa bloqueiam", () => {
	assert.deepEqual(codes(facts({ temDocumentoFiscal: true })), ["DOCUMENTO_FISCAL"]);
	assert.deepEqual(codes(facts({ temConciliacaoBancaria: true })), ["CONCILIACAO_BANCARIA"]);
	assert.deepEqual(codes(facts({ temMovimentacaoEstoque: true })), ["ESTOQUE"]);
	assert.deepEqual(codes(facts({ temConferenciaSessaoDivergente: true })), ["CONFERENCIA_DIVERGENTE"]);
	assert.deepEqual(codes(facts({ processamentoOrigem: "INTEGRACAO" })), ["ORIGEM_EXTERNA"]);
});

test("venda sem lancamentos e nao confirmada pode ser excluida", () => {
	assert.deepEqual(codes(facts({ statusVenda: null, lancamentosContabeis: [] })), []);
});

test("delta do esperado: entrada sai, saida volta", () => {
	assert.deepEqual(
		resolveSessionExpectedDeltaByMethod([
			{ metodo: "CARTAO_CREDITO", tipo: "ENTRADA", valor: 9 },
			{ metodo: "DINHEIRO", tipo: "ENTRADA", valor: 50 },
			{ metodo: "DINHEIRO", tipo: "SAIDA", valor: 13 },
		]),
		[
			{ metodo: "CARTAO_CREDITO", delta: -9 },
			{ metodo: "DINHEIRO", delta: -37 },
		],
	);
});

test("conferencia consistente so quando snapshot bate com os movimentos atuais", () => {
	const conferencias = [
		{ metodo: "DINHEIRO", valorEsperado: 400, diferenca: 0 },
		{ metodo: "CARTAO_CREDITO", valorEsperado: 1104, diferenca: null },
	];
	const base = { totalEsperado: 1504, diferencaTotal: 0, conferencias };
	assert.equal(
		isSessionReconciliationConsistent({
			...base,
			esperadoAtual: [
				{ metodo: "DINHEIRO", valorEsperado: 400 },
				{ metodo: "CARTAO_CREDITO", valorEsperado: 1104 },
			],
		}),
		true,
	);
	assert.equal(
		isSessionReconciliationConsistent({
			...base,
			esperadoAtual: [
				{ metodo: "DINHEIRO", valorEsperado: 400 },
				{ metodo: "CARTAO_CREDITO", valorEsperado: 1100 },
			],
		}),
		false,
	);
	assert.equal(isSessionReconciliationConsistent({ ...base, esperadoAtual: [{ metodo: "PIX", valorEsperado: 10 }] }), false);
	assert.equal(isSessionReconciliationConsistent({ ...base, conferencias: [], esperadoAtual: [] }), false);
});
