import assert from "node:assert/strict";
import { test } from "node:test";
import { isSaleCoveredForFiscalEmission, resolveAutoEmissionException, resolveAutoEmissionPaymentMethods } from "./auto-emission-policy";

test("venda paga somente com método excluído suprime a emissão", () => {
	const exception = resolveAutoEmissionException({
		metodos: ["DINHEIRO"],
		excecoes: { pagamentoExclusivo: ["DINHEIRO"] },
	});
	assert.equal(exception, "PAGAMENTO_EXCLUSIVO");
});

test("mix com método fora da lista emite normalmente", () => {
	const exception = resolveAutoEmissionException({
		metodos: ["DINHEIRO", "PIX"],
		excecoes: { pagamentoExclusivo: ["DINHEIRO"] },
	});
	assert.equal(exception, null);
});

test("mix coberto integralmente pela lista suprime a emissão", () => {
	const exception = resolveAutoEmissionException({
		metodos: ["DINHEIRO", "CASHBACK"],
		excecoes: { pagamentoExclusivo: ["DINHEIRO", "CASHBACK"] },
	});
	assert.equal(exception, "PAGAMENTO_EXCLUSIVO");
});

test("mix parcialmente coberto pela lista emite normalmente", () => {
	const exception = resolveAutoEmissionException({
		metodos: ["DINHEIRO", "CASHBACK"],
		excecoes: { pagamentoExclusivo: ["DINHEIRO"] },
	});
	assert.equal(exception, null);
});

test("lista de exceções vazia nunca suprime", () => {
	const exception = resolveAutoEmissionException({
		metodos: ["DINHEIRO"],
		excecoes: { pagamentoExclusivo: [] },
	});
	assert.equal(exception, null);
});

test("configuração ausente (jsonb legado) nunca suprime", () => {
	const exception = resolveAutoEmissionException({
		metodos: ["DINHEIRO"],
		excecoes: null,
	});
	assert.equal(exception, null);
});

test("venda sem métodos apurados não suprime", () => {
	const exception = resolveAutoEmissionException({
		metodos: [],
		excecoes: { pagamentoExclusivo: ["DINHEIRO"] },
	});
	assert.equal(exception, null);
});

test("métodos repetidos contam uma vez só", () => {
	const exception = resolveAutoEmissionException({
		metodos: ["DINHEIRO", "DINHEIRO", "DINHEIRO"],
		excecoes: { pagamentoExclusivo: ["DINHEIRO"] },
	});
	assert.equal(exception, "PAGAMENTO_EXCLUSIVO");
});

const receipt = (fields: Partial<Parameters<typeof resolveAutoEmissionPaymentMethods>[0][number]>) => ({
	tipo: "ENTRADA",
	valor: 10,
	metodo: "PIX" as const,
	dataEfetivacao: new Date("2026-11-01T12:00:00Z"),
	provedorStatus: null,
	modificadoresMetadata: null,
	...fields,
});

test("fiado pendente cobre a venda para a emissão (nota sai na venda, não na quitação)", () => {
	assert.equal(
		isSaleCoveredForFiscalEmission({ saleTotal: 50, transactions: [receipt({ metodo: "FIADO_NOTA", valor: 50, dataEfetivacao: null })] }),
		true,
	);
	// Misto: parte efetivada + parte fiado.
	assert.equal(
		isSaleCoveredForFiscalEmission({
			saleTotal: 50,
			transactions: [receipt({ metodo: "DINHEIRO", valor: 20 }), receipt({ metodo: "FIADO_NOTA", valor: 30, dataEfetivacao: null })],
		}),
		true,
	);
});

test("outros pendentes continuam esperando o pagamento", () => {
	assert.equal(
		isSaleCoveredForFiscalEmission({ saleTotal: 50, transactions: [receipt({ metodo: "BOLETO", valor: 50, dataEfetivacao: null })] }),
		false,
	);
	assert.equal(
		isSaleCoveredForFiscalEmission({ saleTotal: 50, transactions: [receipt({ metodo: "A_DEFINIR", valor: 50, dataEfetivacao: null })] }),
		false,
	);
	// Fiado estornado não cobre nada.
	assert.equal(
		isSaleCoveredForFiscalEmission({
			saleTotal: 50,
			transactions: [receipt({ metodo: "FIADO_NOTA", valor: 50, dataEfetivacao: null, provedorStatus: "CANCELADO" })],
		}),
		false,
	);
});

test("fiado quitado continua fiado para a exceção (a baixa troca o método pelo do recebimento)", () => {
	// Congelatte, 01/12: fiados quitados como OUTRO agendaram 160 NFC-e apesar da exceção FIADO_NOTA.
	const excecoes = { pagamentoExclusivo: ["DINHEIRO", "FIADO_NOTA"] as ("DINHEIRO" | "FIADO_NOTA")[] };
	const quitado = receipt({ metodo: "OUTRO", valor: 54, modificadoresMetadata: { origem: "BAIXA_FIADO" } });
	assert.deepEqual(resolveAutoEmissionPaymentMethods([quitado]), ["FIADO_NOTA"]);
	assert.equal(resolveAutoEmissionException({ metodos: resolveAutoEmissionPaymentMethods([quitado]), excecoes }), "PAGAMENTO_EXCLUSIVO");
	// Fiado + dinheiro: tudo na lista, suprime. Fiado + PIX: PIX fora da lista, emite.
	assert.equal(
		resolveAutoEmissionException({ metodos: resolveAutoEmissionPaymentMethods([quitado, receipt({ metodo: "DINHEIRO" })]), excecoes }),
		"PAGAMENTO_EXCLUSIVO",
	);
	assert.equal(resolveAutoEmissionException({ metodos: resolveAutoEmissionPaymentMethods([quitado, receipt({ metodo: "PIX" })]), excecoes }), null);
	// Sem carimbo o método da linha vale como está; estorno e valor zero ficam de fora.
	assert.deepEqual(
		resolveAutoEmissionPaymentMethods([
			receipt({ metodo: "PIX" }),
			receipt({ metodo: "DINHEIRO", provedorStatus: "ESTORNADO" }),
			receipt({ valor: 0 }),
		]),
		["PIX"],
	);
});
