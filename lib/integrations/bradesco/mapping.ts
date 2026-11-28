import { z } from "zod";
import { PaymentChargeObservationSchema } from "@/schemas/payment-charges";
import type { TRegisterChargeOrderInput } from "@/lib/payment-charges/providers/types";
import type { TBradescoCobrancaIntegrationConfig } from "@/schemas/integrations";
import { bankDate, bankPercentage, bankText, digits, hybridCents, negotiationForQuery, providerNumber, splitDocument } from "./contracts";

// Candidate response aliases live here only. Unknown status never means registered/paid.
export const BradescoTitleSchema = z.object({
	ctitloCobrCdent: z.union([z.string(), z.number()]),
	codigoSituacao: z.union([z.string(), z.number()]).optional(),
	wqrcdPdraoMercd: z.string().optional(),
	iconcPgtoSpi: z.string().optional(),
	linhaDigitavel: z.string().optional(),
	cdBarras: z.string().optional(),
	dataVencimento: z
		.string()
		.regex(/^\d{8}$/)
		.optional(),
});
export function barcodeFromLine(line: string) {
	const value = digits(line);
	if (value.length !== 47) throw new Error("Linha digitável inválida.");
	return value.slice(0, 4) + value[32] + value.slice(33) + value.slice(4, 9) + value.slice(10, 20) + value.slice(21, 31);
}
export function mapBradescoTitle(raw: unknown, expectedNumber: number, registered = false, nominalValue?: number) {
	const title = BradescoTitleSchema.parse(raw);
	if (String(title.ctitloCobrCdent).replace(/^0+/, "") !== providerNumber(expectedNumber)) throw new Error("Título divergente da cobrança.");
	const code = String(title.codigoSituacao ?? "");
	const paid = ["13", "51", "61", "62"].includes(code);
	const barcode = title.cdBarras ? digits(title.cdBarras) : title.linhaDigitavel ? barcodeFromLine(title.linhaDigitavel) : null;
	return PaymentChargeObservationSchema.parse({
		versao: 1,
		status: paid ? "PAGO" : code === "57" ? "CANCELADO" : registered || code === "1" ? "REGISTRADO" : "PENDENTE_REGISTRO",
		provedorStatus: code || "REGISTRO_ACEITO",
		provedorPedidoId: providerNumber(expectedNumber),
		// Bank does not report received amount/date. Per the plan's Bradesco accounting policy,
		// settle the immutable registered principal; statement reconciliation handles charges/fees.
		// Never trust webhook amounts or invent a payment date. No local principal -> INCERTA.
		valorPago: paid && nominalValue !== undefined ? nominalValue : null,
		dataPagamento: null,
		metodo: paid ? (code === "51" ? "PIX" : "BOLETO") : null,
		parcelas: paid ? 1 : null,
		dataVencimento: title.dataVencimento
			? `${title.dataVencimento.slice(4)}-${title.dataVencimento.slice(2, 4)}-${title.dataVencimento.slice(0, 2)}T12:00:00.000Z`
			: null,
		artefatos: {
			versao: 1,
			...(title.wqrcdPdraoMercd ? { pixCopiaECola: title.wqrcdPdraoMercd } : {}),
			...(title.iconcPgtoSpi ? { pixTxid: title.iconcPgtoSpi } : {}),
			...(title.linhaDigitavel ? { linhaDigitavel: title.linhaDigitavel } : {}),
			...(barcode?.length === 44 ? { codigoBarras: barcode } : {}),
		},
	});
}
export function buildBradescoQuery(config: TBradescoCobrancaIntegrationConfig, number: number) {
	return {
		agencia: config.agencia,
		conta: config.conta,
		carteira: config.carteira,
		numeroNegociacao: negotiationForQuery(config.negociacao),
		nossoNumero: providerNumber(number),
	};
}
export function buildBradescoRegistration(input: TRegisterChargeOrderInput) {
	if (input.configuracao.tipo !== "BRADESCO_COBRANCA" || !input.pagador?.documento || !input.pagador.endereco || !input.dataVencimento)
		throw new Error("Boleto exige pagador com documento, endereço e vencimento.");
	const config = input.configuracao;
	const address = input.pagador.endereco;
	const doc = splitDocument(input.pagador.documento);
	// TODO(bank): full layout and exact field spellings require official manual/homologation.
	return {
		...buildBradescoQuery(config, input.numeroProvedor),
		numeroNegociacao: config.negociacao,
		valorNominal: hybridCents(input.valor),
		dataVencimento: bankDate(input.dataVencimento),
		chavePix: config.chavePix,
		nomePagador: bankText(input.pagador.nome, 40),
		documentoPagador: doc,
		logradouroPagador: bankText(`${address.logradouro} ${address.numero}`, 40),
		bairroPagador: bankText(address.bairro, 40),
		cidadePagador: bankText(address.cidade, 30),
		ufPagador: address.uf,
		cepPagador: digits(address.cep),
		percentualJuros: bankPercentage(config.cobranca.juros.tipo === "NENHUM" ? 0 : config.cobranca.juros.percentual),
		tipoJuros: config.cobranca.juros.tipo,
		percentualMulta: bankPercentage(config.cobranca.multaPercentual),
		diasEncargos: config.cobranca.diasAposVencimentoParaEncargos + 1,
		diasLimitePagamento: config.cobranca.diasLimitePagamentoAposVencimento,
		instrucoes: bankText(config.cobranca.instrucoes ?? "", 80),
		valorDesconto: 0,
		valorAbatimento: 0,
		protesto: 0,
		negativacao: 0,
		mensagem: "",
	};
}
