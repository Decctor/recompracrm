import { z } from "zod";
import { PaymentChargeObservationSchema, type TPaymentChargeOrderArtifacts } from "@/schemas/payment-charges";
import type { TRegisterChargeOrderInput } from "@/lib/payment-charges/providers/types";
import type { TBradescoCobrancaIntegrationConfig } from "@/schemas/integrations";
import {
	BRADESCO_ALTER_USER,
	BRADESCO_LAPSED_STATUS,
	BRADESCO_OPEN_STATUSES,
	BRADESCO_PAID_STATUSES,
	BRADESCO_PIX_PAID_STATUS,
	BRADESCO_REGISTER_USER,
	BRADESCO_SUCCESS_CODE,
	BRADESCO_TITLE_SPECIES,
	BRADESCO_WRITE_OFF_ON_REQUEST,
	bankDottedDate,
	bankNumericDate,
	bankPercentage,
	bankText,
	digits,
	hybridCents,
	negotiationParts,
	parseBankDate,
	productId,
	providerNumber,
	splitDocument,
} from "./contracts";
import { BradescoRequestError } from "./errors";

const bankNumber = z.union([z.number(), z.string()]);
const bankString = z.string().nullish();
/** Registration ("gerarBoleto") answers with the "...10" layout and echoes the nosso número. */
export const BradescoRegistrationResponseSchema = z.object({
	ctitloCobrCdent: bankNumber,
	codStatus10: bankNumber.nullish(),
	linhaDig10: bankString,
	dataVencto10: bankString,
	iconcPgtoSpi: bankString,
	wqrcdPdraoMercd: bankString,
});
/** Query ("consultar") has no nosso número, no txid and a different field set. "codBarras" is a
 * 112-character EBCDIC bar pattern, not the 44 digits; the barcode is rebuilt from "linhaDig". */
export const BradescoQueryResponseSchema = z.object({
	codMensagem: bankString,
	mensagem: bankString,
	codStatus: bankNumber,
	linhaDig: bankString,
	dataVencto: bankString,
	dataVenctoBol: bankString,
	semvQrcode: bankString,
});

export function barcodeFromLine(line: string) {
	const value = digits(line);
	if (value.length !== 47) throw new Error("Linha digitável inválida.");
	return value.slice(0, 4) + value[32] + value.slice(33) + value.slice(4, 9) + value.slice(10, 20) + value.slice(21, 31);
}
function statusCode(value: number | string | null | undefined) {
	const code = Number(typeof value === "string" ? value.trim() : value);
	if (!Number.isInteger(code)) throw new Error("Situação do título não informada pelo Bradesco.");
	return code;
}
function mapStatus(code: number) {
	if (BRADESCO_PAID_STATUSES.has(code)) return "PAGO" as const;
	if (code === BRADESCO_WRITE_OFF_ON_REQUEST) return "CANCELADO" as const;
	if (code === BRADESCO_LAPSED_STATUS) return "EXPIRADO" as const;
	if (BRADESCO_OPEN_STATUSES.has(code)) return "REGISTRADO" as const;
	// Other write-offs (duplicate, judicial, protested, transferred...) need a human: never guess.
	throw new Error(`Situação ${code} do título Bradesco exige conferência manual.`);
}
function observation({
	code,
	number,
	nominalValue,
	dueDate,
	artefatos,
}: {
	code: number;
	number: number;
	nominalValue?: number;
	dueDate: string | null;
	artefatos: TPaymentChargeOrderArtifacts;
}) {
	const status = mapStatus(code);
	const paid = status === "PAGO";
	return PaymentChargeObservationSchema.parse({
		versao: 1,
		status,
		provedorStatus: String(code),
		provedorPedidoId: providerNumber(number),
		// The query reports "vlrPagto"/"dtPagto" without a documented scale or format, and the
		// webhook amount is unauthenticated. Settle the immutable registered principal; statement
		// reconciliation handles interest, penalties and fees. No local principal -> INCERTA.
		valorPago: paid && nominalValue !== undefined ? nominalValue : null,
		dataPagamento: null,
		// 51 is Pix; 13 is "paid on the day" for both channels. The hybrid boleto's transaction stays
		// BOLETO either way, so the channel only matters for baixarAposPagamentoPix, which needs 51.
		metodo: paid ? (code === BRADESCO_PIX_PAID_STATUS ? "PIX" : "BOLETO") : null,
		parcelas: paid ? 1 : null,
		dataVencimento: dueDate,
		artefatos,
	});
}
function artifacts({ line, pix, txid }: { line?: string | null; pix?: string | null; txid?: string | null }): TPaymentChargeOrderArtifacts {
	const linhaDigitavel = line?.trim() || null;
	const barcode = linhaDigitavel && digits(linhaDigitavel).length === 47 ? barcodeFromLine(linhaDigitavel) : null;
	return {
		versao: 1,
		...(pix?.trim() ? { pixCopiaECola: pix.trim() } : {}),
		...(txid?.trim() ? { pixTxid: txid.trim() } : {}),
		...(linhaDigitavel ? { linhaDigitavel } : {}),
		...(barcode ? { codigoBarras: barcode } : {}),
	};
}
export function mapBradescoRegistration(raw: unknown, expectedNumber: number, nominalValue?: number) {
	const title = BradescoRegistrationResponseSchema.parse(raw);
	if (String(title.ctitloCobrCdent).replace(/^0+/, "") !== providerNumber(expectedNumber)) throw new Error("Título divergente da cobrança.");
	return observation({
		// A successful registration without a status is still a registered title.
		code: title.codStatus10 === null || title.codStatus10 === undefined || title.codStatus10 === "" ? 1 : statusCode(title.codStatus10),
		number: expectedNumber,
		nominalValue,
		dueDate: parseBankDate(title.dataVencto10),
		artefatos: artifacts({ line: title.linhaDig10, pix: title.wqrcdPdraoMercd, txid: title.iconcPgtoSpi }),
	});
}
export function mapBradescoQuery(raw: unknown, expectedNumber: number, nominalValue?: number) {
	const title = BradescoQueryResponseSchema.parse(raw);
	if (title.codMensagem && title.codMensagem.trim() !== BRADESCO_SUCCESS_CODE)
		throw new BradescoRequestError(200, title.codMensagem.trim(), title.mensagem?.trim() || null);
	return observation({
		code: statusCode(title.codStatus),
		number: expectedNumber,
		nominalValue,
		dueDate: parseBankDate(title.dataVencto) ?? parseBankDate(title.dataVenctoBol),
		artefatos: artifacts({ line: title.linhaDig, pix: title.semvQrcode }),
	});
}

function beneficiary(config: TBradescoCobrancaIntegrationConfig) {
	if (!config.documentoBeneficiario) throw new Error("Informe o CPF/CNPJ do beneficiário do convênio Bradesco. Reconecte a integração.");
	return splitDocument(config.documentoBeneficiario);
}
export function buildBradescoQuery(config: TBradescoCobrancaIntegrationConfig, number: number) {
	const owner = beneficiary(config);
	return {
		cpfCnpjUsuario: Number(owner.raiz),
		filialCnpjUsuario: Number(owner.filial),
		controleCpfCnpjUsuario: Number(owner.digito),
		idProduto: productId(config.carteira),
		contaProduto: negotiationParts(config.negociacao).contaProduto,
		nomePersonalizado: "",
		nossoNumero: Number(providerNumber(number)),
		seqTitulo: 0,
		status: 0,
	};
}
export function buildBradescoWriteOff(config: TBradescoCobrancaIntegrationConfig, number: number) {
	const owner = beneficiary(config);
	return {
		cpfCnpj: { cpfCnpj: Number(owner.raiz), filial: Number(owner.filial), controle: Number(owner.digito) },
		produto: productId(config.carteira),
		negociacao: negotiationParts(config.negociacao).contaProduto,
		nossoNumero: Number(providerNumber(number)),
		sequencia: 0,
		codigoBaixa: BRADESCO_WRITE_OFF_ON_REQUEST,
	};
}
/** Only the due date changes. The manual forbids altering value, payer or key fields, and asks
 * for zero/empty in every field that is not meant to change. The txId goes in the header. */
export function buildBradescoDueDateChange(config: TBradescoCobrancaIntegrationConfig, number: number, dueDate: Date, nominalValue?: number) {
	const owner = beneficiary(config);
	return {
		codUsuario: BRADESCO_ALTER_USER,
		vnmnalTitloCobr: nominalValue !== undefined ? hybridCents(nominalValue) : 0,
		chave: {
			cnpjCpf: Number(owner.raiz),
			filial: Number(owner.filial),
			controle: owner.digito,
			idprod: productId(config.carteira),
			ctaprod: negotiationParts(config.negociacao).contaProduto,
			nossoNumero: providerNumber(number),
		},
		dadosTitulo: {
			seuNumero: "",
			dataEmissao: 0,
			especie: "",
			dataVencimento: bankNumericDate(dueDate),
			codVencimento: 0,
			codInstrucaoProtesto: 0,
			diasProtesto: 0,
			codDecurso: 0,
			diasDecurso: 0,
			codAbatimento: 0,
			valorAbatimentoTitulo: 0,
			dataPrimeiroDesc: 0,
			valorPrimeiroDesc: 0,
			codPrimeiroDesc: 0,
			acaoPrimeiroDesc: 0,
			dataSegundoDesc: 0,
			valorSegundoDesc: 0,
			codSegundoDesc: 0,
			acaoSegundoDesc: 0,
			dataTerceiroDesc: 0,
			valorTerceiroDesc: 0,
			codTerceiroDesc: 0,
			acaoTerceiroDesc: 0,
			controleParticipante: "",
			idAvisoSacado: "",
			diasAposVencidoJuros: 0,
			valorJuros: 0,
			codJuros: 0,
			diasAposVencimentoMulta: 0,
			valorMulta: 0,
			codMulta: 0,
			codNegativacao: 0,
			diasNegativacao: 0,
			codPagamentoParcial: "N",
			qtdePagamentosParciais: 0,
			sacado: "",
			cgcCpfSacado: "0",
			endereco: "",
			cep: 0,
			cepSuf: 0,
			sacadorAvalista: "",
			aceite: "0",
			cgcCpfAvalista: "0",
		},
	};
}
export function buildBradescoWebhookRegistration(config: TBradescoCobrancaIntegrationConfig, url: string, operation: "I" | "A") {
	const owner = beneficiary(config);
	return {
		documento: { cpfCnpj: owner.raiz, filial: owner.filial, controle: owner.digito },
		versaoLayout: "1",
		tipoCadastro: operation,
		utilizaWebhook: "S",
		urlEnvio: url,
		tipoAviso: "1",
	};
}

function phoneParts(value: string | null) {
	let phone = digits(value ?? "");
	if (phone.length > 11 && phone.startsWith("55")) phone = phone.slice(2);
	return phone.length === 10 || phone.length === 11 ? { ddd: phone.slice(0, 2), number: phone.slice(2) } : null;
}
/** Days after the due date before interest or penalty start: the bank's minimum is 1 and the
 * charge starts exactly after the informed count (no N+1). Zero when there is no charge. */
const chargeStartDays = (rate: number, days: number) => (rate > 0 ? String(Math.max(1, Math.trunc(days))) : "0");
/** Every field travels as a string, like the manual's example: the 18-digit negotiation exceeds
 * JavaScript's safe integers. Unused numeric fields are "0", unused text fields are "". */
export function buildBradescoRegistration(input: TRegisterChargeOrderInput, now = new Date()) {
	if (input.configuracao.tipo !== "BRADESCO_COBRANCA" || !input.pagador?.documento || !input.pagador.endereco || !input.dataVencimento)
		throw new Error("Boleto exige pagador com documento, endereço e vencimento.");
	const config = input.configuracao;
	const owner = beneficiary(config);
	const address = input.pagador.endereco;
	const payerDocument = digits(input.pagador.documento);
	const cep = digits(address.cep);
	const phone = phoneParts(input.pagador.telefone);
	const number = providerNumber(input.numeroProvedor);
	// The bank's rate is monthly (daily interest = value × rate / 30); a daily rate becomes its
	// monthly equivalent so only the percentage field is sent, never value and percentage together.
	const monthlyInterest =
		config.cobranca.juros.tipo === "NENHUM" ? 0 : config.cobranca.juros.percentual * (config.cobranca.juros.tipo === "DIARIO" ? 30 : 1);
	const chargesAfter = config.cobranca.diasAposVencimentoParaEncargos;
	return {
		ctitloCobrCdent: number,
		registrarTitulo: "1",
		codUsuario: BRADESCO_REGISTER_USER,
		nroCpfCnpjBenef: owner.raiz,
		filCpfCnpjBenef: owner.filial,
		digCpfCnpjBenef: owner.digito,
		tipoAcesso: "2",
		cpssoaJuridContr: "0",
		ctpoContrNegoc: "0",
		nseqContrNegoc: "0",
		cidtfdProdCobr: String(productId(config.carteira)).padStart(2, "0"),
		cnegocCobr: negotiationParts(config.negociacao).negociacao,
		filler: "",
		codigoBanco: "237",
		eNseqContrNegoc: "0",
		tipoRegistro: "001",
		cprodtServcOper: "0",
		// "Seu número": the store's own reference, printed on the boleto (15 characters on return).
		ctitloCliCdent: number,
		demisTitloCobr: bankDottedDate(now),
		dvctoTitloCobr: bankDottedDate(input.dataVencimento),
		cidtfdTpoVcto: "0",
		cindcdEconmMoeda: "6",
		vnmnalTitloCobr: String(hybridCents(input.valor)),
		qmoedaNegocTitlo: "0",
		cespceTitloCobr: BRADESCO_TITLE_SPECIES,
		cindcdAceitSacdo: "N",
		codNegativacao: "0",
		diasNegativacao: "0",
		ctpoProteTitlo: "0",
		ctpoPrzProte: "0",
		ctpoProteDecurs: "0",
		ctpoPrzDecurs: "0",
		// Days after the due date the title still accepts payment (QR Code: at most 60 in practice).
		qtdDecurPrz: String(Math.min(365, Math.trunc(config.cobranca.diasLimitePagamentoAposVencimento))),
		cctrlPartcTitlo: "",
		cformaEmisPplta: "02",
		cindcdPgtoParcial: "N",
		qtdePgtoParcial: "000",
		filler1: "",
		ptxJuroVcto: bankPercentage(monthlyInterest),
		vdiaJuroMora: "0",
		qdiaInicJuro: chargeStartDays(monthlyInterest, chargesAfter),
		pmultaAplicVcto: bankPercentage(config.cobranca.multaPercentual),
		vmultaAtrsoPgto: "0",
		qdiaInicMulta: chargeStartDays(config.cobranca.multaPercentual, chargesAfter),
		pdescBonifPgto01: "0",
		vdescBonifPgto01: "0",
		dlimDescBonif1: "",
		pdescBonifPgto02: "0",
		vdescBonifPgto02: "0",
		dlimDescBonif2: "",
		pdescBonifPgto03: "0",
		vdescBonifPgto03: "0",
		dlimDescBonif3: "",
		ctpoPrzCobr: "0",
		pdescBonifPgto: "0",
		vdescBonifPgto: "0",
		dlimBonifPgto: "",
		vabtmtTitloCobr: "0",
		viofPgtoTitlo: "0",
		filler2: "",
		isacdoTitloCobr: bankText(input.pagador.nome, 70),
		elogdrSacdoTitlo: bankText(address.logradouro, 40),
		enroLogdrSacdo: digits(address.numero).slice(0, 10) || "0",
		ecomplLogdrSacdo: "",
		ccepSacdoTitlo: cep.slice(0, 5),
		ccomplCepSacdo: cep.slice(5, 8),
		ebairoLogdrSacdo: bankText(address.bairro, 40),
		imunSacdoTitlo: bankText(address.cidade, 30),
		csglUfSacdo: address.uf.toUpperCase(),
		indCpfCnpjSacdo: payerDocument.length === 11 ? "1" : "2",
		nroCpfCnpjSacdo: payerDocument.padStart(14, "0"),
		renderEletrSacdo: (input.pagador.email ?? "").slice(0, 70),
		cdddFoneSacdo: phone?.ddd ?? "0",
		cfoneSacdoTitlo: phone?.number ?? "0",
		bancoCentProt: "0",
		agenciaDvCentPr: "0",
		isacdrAvalsTitlo: "",
		elogdrSacdrAvals: "",
		enroLogdrSacdr: "",
		ecomplLogdrSacdr: "",
		ccepSacdrTitlo: "0",
		ccomplCepSacdr: "0",
		ebairoLogdrSacdr: "",
		imunSacdrAvals: "",
		csglUfSacdr: "",
		indCpfCnpjSacdr: "",
		nroCpfCnpjSacdr: "0",
		renderEletrSacdr: "",
		cdddFoneSacdr: "",
		cfoneSacdrTitlo: "",
		filler3: "",
		fase: "1",
		cindcdCobrMisto: "S",
		// The Pix key comes from the negotiation registered at the bank; the manual says keep blank.
		ialiasAdsaoCta: "",
		iconcPgtoSpi: "",
		caliasAdsaoCta: "",
		ilinkGeracQrcd: "",
		wqrcdPdraoMercd: "",
		validadeAposVencimento: "",
		filler4: "",
	};
}
