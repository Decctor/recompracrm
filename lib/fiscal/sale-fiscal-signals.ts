import { isValidCpfCnpj } from "@/lib/validation";
import type { TFiscalDocumentTypeEnum, TFiscalOperationConsumerPresenceEnum } from "@/schemas/enums";

export type TAutoDocumentTypeSignals = {
	canal?: string | null;
	entregaModalidade?: string | null;
	destinatarioCpfCnpj?: string | null;
	// CPF/CNPJ valido + endereco fiscal completo (isFiscalRecipientComplete). Ausente = desconhecido,
	// mantem a preferencia por NF-e; false = a NF-e travaria na prontidao, entao cai para NFC-e.
	destinatarioCompleto?: boolean | null;
};

type TRecipientAddress = {
	localizacaoCep?: string | null;
	localizacaoEstado?: string | null;
	localizacaoCidade?: string | null;
	localizacaoBairro?: string | null;
	localizacaoLogradouro?: string | null;
} | null;

/**
 * Mesmo criterio da prontidao (getFiscalRecipientIssues): a NF-e exige destinatario com documento
 * valido e endereco com CEP, UF, cidade, bairro e logradouro. O endereco e o da entrega, ou o do
 * cliente quando a venda nao tem entrega.
 */
export function isFiscalRecipientComplete({
	cpfCnpj,
	entregaLocalizacao,
	cliente,
}: {
	cpfCnpj?: string | null;
	entregaLocalizacao?: TRecipientAddress;
	cliente?: TRecipientAddress;
}) {
	const address = entregaLocalizacao ?? cliente;
	const addressComplete =
		!!address &&
		[address.localizacaoCep, address.localizacaoEstado, address.localizacaoCidade, address.localizacaoBairro, address.localizacaoLogradouro].every(
			(value) => !!value?.trim(),
		);
	return addressComplete && isValidCpfCnpj(cpfCnpj ?? "");
}

export type TFiscalOperationProfileSignals = Pick<TAutoDocumentTypeSignals, "canal" | "entregaModalidade"> & {
	// O modelo do documento muda o indPres aceitavel para a mesma modalidade de entrega.
	tipoDocumento?: Extract<TFiscalDocumentTypeEnum, "NFCE" | "NFE"> | null;
};

// Deriva candidatos de presenca do consumidor (indPres) a partir da modalidade/canal da venda.
// A ordem do array define prioridade na busca do perfil fiscal compativel.
export function resolveExpectedConsumerPresenceCandidates({
	canal,
	entregaModalidade,
	tipoDocumento,
}: TFiscalOperationProfileSignals): TFiscalOperationConsumerPresenceEnum[] {
	const modalidade = (entregaModalidade ?? "PRESENCIAL").toUpperCase();
	const canalUpper = (canal ?? "").toUpperCase();

	switch (modalidade) {
		case "ENTREGA":
			// indPres=4 ("NFC-e em operacao com entrega a domicilio") e exclusivo do modelo 65 —
			// a SEFAZ rejeita NF-e que o use (rejeicao 794). Numa venda online com entrega, a NF-e
			// e operacao nao presencial pela internet (indPres=2). O ENTREGA_DOMICILIO segue como
			// fallback para nao quebrar a resolucao de quem so tem esse perfil cadastrado.
			return tipoDocumento === "NFE" ? ["INTERNET", "ENTREGA_DOMICILIO"] : ["ENTREGA_DOMICILIO"];
		case "COMANDA":
		case "PRESENCIAL":
			return ["OPERACAO_PRESENCIAL"];
		case "RETIRADA":
			return canalUpper === "SHOP" ? ["INTERNET", "OPERACAO_PRESENCIAL"] : ["OPERACAO_PRESENCIAL"];
		default:
			return ["OPERACAO_PRESENCIAL"];
	}
}

// Regra pura de selecao do tipo de documento na auto-emissao.
// B2B (destinatario com CNPJ), canal SHOP ou venda com entrega → NF-e; caso contrario → NFC-e.
export function resolveAutoDocumentType({
	canal,
	entregaModalidade,
	destinatarioCpfCnpj,
	destinatarioCompleto,
}: TAutoDocumentTypeSignals): Extract<TFiscalDocumentTypeEnum, "NFCE" | "NFE"> {
	const cpfCnpjDigits = (destinatarioCpfCnpj ?? "").replace(/\D/g, "");
	if (cpfCnpjDigits.length > 11) return "NFE";
	const prefersNfe = (canal ?? "").toUpperCase() === "SHOP" || (entregaModalidade ?? "").toUpperCase() === "ENTREGA";
	// Pedido do Shop sem CPF ou sem endereco completo nunca vira NF-e: a nota nascia travada na
	// prontidao e era convertida a mao para NFC-e (Congelatte, ~2 por semana). CNPJ segue acima.
	if (prefersNfe && destinatarioCompleto === false) return "NFCE";
	return prefersNfe ? "NFE" : "NFCE";
}

export const FISCAL_CONSUMER_PRESENCE_LABELS: Record<TFiscalOperationConsumerPresenceEnum, string> = {
	NAO_SE_APLICA: "NAO SE APLICA",
	OPERACAO_PRESENCIAL: "PRESENCIAL",
	INTERNET: "INTERNET",
	TELEATENDIMENTO: "TELEATENDIMENTO",
	ENTREGA_DOMICILIO: "ENTREGA A DOMICILIO",
};

export function formatMissingOperationProfileMessage({
	tipoDocumento,
	candidates,
	entregaModalidade,
}: {
	tipoDocumento: Extract<TFiscalDocumentTypeEnum, "NFCE" | "NFE">;
	candidates: TFiscalOperationConsumerPresenceEnum[];
	entregaModalidade?: string | null;
}) {
	const presencas = candidates.map((candidate) => FISCAL_CONSUMER_PRESENCE_LABELS[candidate]).join(" ou ");
	return `Perfil fiscal ${tipoDocumento} com presença ${presencas} não configurado para modalidade ${(entregaModalidade ?? "PRESENCIAL").toUpperCase()}.`;
}
