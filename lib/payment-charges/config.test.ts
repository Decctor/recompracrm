import assert from "node:assert/strict";
import test from "node:test";
import { IntegrationConfigSchema, DataSourceIntegrationConfigSchema } from "@/schemas/integrations";
import { maskIntegrationConfig } from "@/lib/integrations/mask";
import { PaymentChargeObservationSchema } from "@/schemas/payment-charges";

const secret = { versao: 1 as const, cifra: "encrypted-secret" };
test("payment integrations are accepted, excluded from data sources and redact all credentials", () => {
	const configs = [
		{
			tipo: "ASAAS",
			ambiente: "SANDBOX",
			contaAsaasId: "wallet",
			contaFinanceiraId: "clearing",
			chaveSecreta: secret,
			webhookSegredoHash: "hash",
			cobranca: { metodos: ["PIX"], prazoVencimentoDias: 3 },
		},
		{
			tipo: "STRIPE_CONNECT",
			contaStripeId: "acct_store",
			livemode: false,
			contaFinanceiraId: "clearing",
			cobranca: { metodos: ["CARTAO_CREDITO"], validadeRegistroMinutos: 60 },
			taxaPlataformaBps: 0,
		},
		{
			tipo: "PAGARME",
			ambiente: "SANDBOX",
			contaPagarmeId: "acct",
			modeloConta: "CONTA_PROPRIA",
			recebedorId: null,
			chaveSecreta: secret,
			webhookSegredoHash: "hash",
			contaFinanceiraId: "clearing",
			cobranca: { metodos: ["PIX"], parcelasMaximas: 12, parcelasSemJuros: 1, validadeRegistroMinutos: 30, validadeLinkHoras: null },
		},
		{
			tipo: "BRADESCO_COBRANCA",
			ambiente: "SANDBOX",
			clientId: "client",
			clientSecret: secret,
			certificado: secret,
			certificadoValidade: "2027-11-28T00:00:00Z",
			agencia: "1",
			conta: "2",
			carteira: "3",
			negociacao: "123456789012345678",
			chavePix: "key",
			contaFinanceiraId: "bank",
			cobranca: {
				prazoVencimentoDias: 7,
				diasLimitePagamentoAposVencimento: 10,
				juros: { tipo: "NENHUM", percentual: 0 },
				multaPercentual: 0,
				diasAposVencimentoParaEncargos: 0,
				instrucoes: null,
				tarifaPorBoleto: null,
			},
		},
	];
	for (const raw of configs) {
		const config = IntegrationConfigSchema.parse(raw);
		assert.equal(DataSourceIntegrationConfigSchema.safeParse(raw).success, false);
		const withExtraSecrets = {
			...config,
			chaveSecreta: secret,
			clientSecret: secret,
			certificado: secret,
			certificadoSenha: secret,
			webhookSegredoHash: "hash",
		};
		const masked = maskIntegrationConfig(withExtraSecrets);
		for (const key of ["chaveSecreta", "clientSecret", "certificado", "certificadoSenha", "webhookSegredoHash"])
			assert.equal(key in (masked ?? {}), false);
		assert.equal(JSON.stringify(masked).includes("encrypted-secret"), false);
		assert.equal(masked?.tipo, config.tipo);
	}
});
test("observations strip unknown provider fields before persistence", () => {
	const observation = PaymentChargeObservationSchema.parse({
		versao: 1,
		status: "REGISTRADO",
		provedorStatus: "pending",
		provedorPedidoId: "order",
		valorPago: null,
		metodo: null,
		parcelas: null,
		dataPagamento: null,
		artefatos: { versao: 1, raw: "sensitive" },
		raw: "sensitive",
	});
	assert.equal(JSON.stringify(observation).includes("sensitive"), false);
});
