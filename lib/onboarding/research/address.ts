import { titleCase } from "./cnpj-company";

/*
 * Endereços brasileiros publicados → os campos `localizacao*` da organização. Sem modelo: o Google
 * Maps e a Receita escrevem em formatos estáveis. O que não se encaixa fica null (a pessoa digita),
 * nunca um pedaço no campo errado.
 */

export type TParsedAddress = {
	cep: string | null;
	estado: string;
	cidade: string;
	bairro: string | null;
	logradouro: string | null;
	numero: string | null;
	complemento: string | null;
};

const UFS = new Set([
	"AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]);

const formatCep = (value: string) => {
	const digits = value.replace(/\D/g, "");
	return digits.length === 8 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : null;
};
const clean = (value: string | undefined) => {
	const text = value?.replace(/\s+/g, " ").trim();
	return text ? text : null;
};
/** "1078", "1078A", "S/N", "km 5": o que pode ser o número de um endereço. */
const isStreetNumber = (value: string) => /^(?:\d+[a-z]?|s\/?n|sn|km\s*\d+(?:[.,]\d+)?)$/i.test(value.trim());

/** Primeira parte ("R. Vinte, 1078") → logradouro e número. */
function splitStreet(value: string): { logradouro: string | null; numero: string | null } {
	const comma = value.lastIndexOf(",");
	if (comma > 0 && isStreetNumber(value.slice(comma + 1))) {
		return { logradouro: clean(value.slice(0, comma)), numero: clean(value.slice(comma + 1))?.toUpperCase().replace(/^SN$/, "S/N") ?? null };
	}
	return { logradouro: clean(value), numero: null };
}

/**
 * Endereço do Google Maps: "R. Vinte, 1078 - Sala 2 - Centro, Ituiutaba - MG, 38300-110, Brasil".
 * Precisa de cidade e UF reconhecíveis; o resto é opcional.
 */
export function parseGoogleAddress(value: string | null | undefined): TParsedAddress | null {
	let text = clean(value ?? undefined);
	if (!text) return null;
	text = text.replace(/,\s*(?:brasil|brazil)\s*$/i, "");
	let cep: string | null = null;
	const cepMatch = text.match(/,\s*(\d{5}-?\d{3})\s*$/);
	if (cepMatch) {
		cep = formatCep(cepMatch[1]);
		text = text.slice(0, cepMatch.index).trim();
	}
	const cityMatch = text.match(/(?:^|,)\s*([^,]+?)\s+-\s+([A-Z]{2})\s*$/);
	if (!cityMatch || !UFS.has(cityMatch[2])) return null;
	const cidade = cityMatch[1].trim();
	const rest = text.slice(0, cityMatch.index).trim();
	const parts = rest ? rest.split(/\s+-\s+/).map((part) => part.trim()).filter(Boolean) : [];
	const street = parts.length ? splitStreet(parts[0]) : { logradouro: null, numero: null };
	return {
		cep,
		estado: cityMatch[2],
		cidade,
		bairro: parts.length > 1 ? clean(parts.at(-1)) : null,
		logradouro: street.logradouro,
		numero: street.numero,
		complemento: parts.length > 2 ? clean(parts.slice(1, -1).join(" - ")) : null,
	};
}

/**
 * Endereço da Receita: "R VOLUNTARIOS DA FRANCA, 1465, SALA 2, CENTRO, 14.400-490 FRANCA, SP".
 * Tudo em maiúsculas: logradouro, bairro e cidade saem em caixa de título.
 */
export function parseReceitaAddress(value: string | null | undefined): TParsedAddress | null {
	const text = clean(value ?? undefined);
	if (!text) return null;
	const parts = text.split(",").map((part) => part.trim()).filter(Boolean);
	if (parts.length < 3) return null;
	const uf = parts.at(-1)!.toUpperCase();
	const place = parts.at(-2)!.match(/^(\d{2}\.?\d{3}-?\d{3})\s+(.+)$/);
	if (!UFS.has(uf) || !place) return null;
	const head = parts.slice(0, -2);
	const numero = head.length > 1 && isStreetNumber(head[1]) ? head[1].toUpperCase().replace(/^SN$/, "S/N") : null;
	const afterNumber = head.slice(numero ? 2 : 1);
	return {
		cep: formatCep(place[1]),
		estado: uf,
		cidade: titleCase(place[2]),
		bairro: afterNumber.length ? titleCase(afterNumber.at(-1)!) : null,
		logradouro: head[0] ? titleCase(head[0]) : null,
		numero,
		complemento: afterNumber.length > 1 ? titleCase(afterNumber.slice(0, -1).join(", ")) : null,
	};
}
