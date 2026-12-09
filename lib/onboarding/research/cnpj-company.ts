import type { z } from "zod";
import type { CnpjCompanySchema } from "@/schemas/lookups";

/*
 * Cadastro de CNPJ sem banco nem rede: validação dos dígitos, leitura da resposta da Receita, nome
 * para a tela. O nicho pela CNAE fica em `niche.ts`. Usado pelo servidor (`lookupCnpj`) e pela etapa Empresa.
 */

/** Cadastro da Receita, sem sócios nem capital social (formato guardado em `lookups`). */
export type TCnpjCompany = z.infer<typeof CnpjCompanySchema>;

/** Só dígitos, 14, com os dois dígitos verificadores certos; `null` para qualquer outra coisa. */
export function normalizeCnpj(value: string) {
	const digits = value.replace(/\D/g, "");
	if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return null;
	const check = (length: number) => {
		const weights = length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
		const sum = weights.reduce((total, weight, i) => total + weight * Number(digits[i]), 0);
		const rest = sum % 11;
		return rest < 2 ? 0 : 11 - rest;
	};
	return check(12) === Number(digits[12]) && check(13) === Number(digits[13]) ? digits : null;
}

type TJson = Record<string, unknown>;
const str = (value: unknown, max = 300) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);

/** Resposta da Strale → cadastro, sem sócios nem capital social. */
export function parseCnpjCompany(raw: TJson, cnpj: string): TCnpjCompany {
	// Empresário individual (MEI): a Receita escreve "NOME DA PESSOA 12345678900". O CPF não é dado da empresa.
	const razaoSocial = str(raw.company_name, 300)
		?.replace(/\s+\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/, "")
		.trim();
	if (!razaoSocial) throw new Error("Cadastro da Receita sem razão social.");
	const endereco = str(raw.address, 400);
	// "R VOLUNTARIOS DA FRANCA, 1465, CENTRO, 14.400-490 FRANCA, SP"
	const place = endereco?.match(/(\d{2}\.?\d{3}-?\d{3})\s+([^,]+?),\s*([A-Z]{2})\s*$/);
	const activities = (Array.isArray(raw.activity_codes) ? (raw.activity_codes as TJson[]) : []).flatMap((activity) => {
		const codigo = str(activity?.code, 20);
		const descricao = str(activity?.description, 300);
		return codigo && descricao ? [{ codigo, descricao }] : [];
	});
	const opened = str(raw.opening_date, 20)?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
	const type = str(raw.type, 20);
	return {
		cnpj,
		razaoSocial,
		nomeFantasia: str(raw.trade_name, 300),
		situacao: str(raw.status, 40)?.toUpperCase() ?? null,
		matriz: type ? type.toUpperCase() === "MATRIZ" : null,
		endereco,
		cep: place ? place[1].replace(/\D/g, "") : null,
		cidade: place ? place[2].trim() : null,
		uf: place ? place[3] : null,
		abertura: opened ? `${opened[3]}-${opened[2]}-${opened[1]}` : null,
		naturezaJuridica: str(raw.legal_nature, 200),
		porte: str(raw.size, 60),
		atividadePrincipal: activities[0] ?? null,
		atividadesSecundarias: activities.slice(1, 20),
	};
}

/** CNAE como a BrasilAPI manda (4713004) → como a Receita escreve ("47.13-0-04"). */
function formatCnae(value: unknown) {
	const digits = String(value ?? "").replace(/\D/g, "");
	if (digits.length < 5 || digits.length > 7) return null;
	const code = digits.padStart(7, "0");
	return `${code.slice(0, 2)}.${code.slice(2, 4)}-${code.slice(4, 5)}-${code.slice(5, 7)}`;
}

/**
 * Resposta da BrasilAPI (`/api/cnpj/v1/{cnpj}`) → cadastro, sem sócios (`qsa`), capital social nem
 * telefone/e-mail (costumam ser do contador). O endereço é montado como a Receita o escreve, para
 * passar pela mesma leitura (`parseReceitaAddress`).
 */
export function parseBrasilApiCompany(raw: TJson, cnpj: string): TCnpjCompany {
	const razaoSocial = str(raw.razao_social, 300)
		?.replace(/\s+\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/, "")
		.trim();
	if (!razaoSocial) throw new Error("Cadastro da Receita sem razão social.");
	const cep = str(raw.cep, 20)?.replace(/\D/g, "") || null;
	const cidade = str(raw.municipio, 120);
	const uf = str(raw.uf, 2)?.toUpperCase() ?? null;
	const street = [str(raw.descricao_tipo_de_logradouro, 40), str(raw.logradouro, 200)].filter(Boolean).join(" ");
	const endereco =
		street && cep && cidade && uf
			? [street, str(raw.numero, 20), str(raw.complemento, 120), str(raw.bairro, 120), `${cep} ${cidade}`, uf].filter(Boolean).join(", ")
			: null;
	const principal = formatCnae(raw.cnae_fiscal);
	const principalDescricao = str(raw.cnae_fiscal_descricao, 300);
	const secundarias = (Array.isArray(raw.cnaes_secundarios) ? (raw.cnaes_secundarios as TJson[]) : []).flatMap((activity) => {
		const codigo = formatCnae(activity?.codigo);
		const descricao = str(activity?.descricao, 300);
		return codigo && descricao ? [{ codigo, descricao }] : [];
	});
	const matrizFilial = raw.identificador_matriz_filial;
	const opened = str(raw.data_inicio_atividade, 20);
	return {
		cnpj,
		razaoSocial,
		nomeFantasia: str(raw.nome_fantasia, 300),
		situacao: str(raw.descricao_situacao_cadastral, 40)?.toUpperCase() ?? null,
		matriz: matrizFilial === 1 ? true : matrizFilial === 2 ? false : null,
		endereco,
		cep,
		cidade,
		uf,
		abertura: opened && /^\d{4}-\d{2}-\d{2}$/.test(opened) ? opened : null,
		naturezaJuridica: str(raw.natureza_juridica, 200),
		porte: str(raw.porte, 60),
		atividadePrincipal: principal && principalDescricao ? { codigo: principal, descricao: principalDescricao } : null,
		atividadesSecundarias: secundarias.slice(0, 19),
	};
}

const LOWER_WORDS = new Set(["de", "da", "do", "das", "dos", "e", "em", "a", "o"]);
const UPPER_WORDS = new Set(["ME", "EPP", "EIRELI", "S/A", "SA", "LTDA-ME", "MEI"]);
/** A Receita escreve tudo em maiúsculas: "PADARIA DO JOAO LTDA" → "Padaria do Joao Ltda". */
export function titleCase(value: string) {
	return value
		.toLowerCase()
		.split(/(\s+)/)
		.map((word, index) => {
			if (!word.trim()) return word;
			if (UPPER_WORDS.has(word.toUpperCase())) return word.toUpperCase();
			if (index > 0 && LOWER_WORDS.has(word)) return word;
			return word.charAt(0).toUpperCase() + word.slice(1);
		})
		.join("");
}

/** Nome para a tela: o fantasia quando existe, senão a razão social, sem caixa alta. */
export const cnpjDisplayName = (company: Pick<TCnpjCompany, "nomeFantasia" | "razaoSocial">) =>
	titleCase(company.nomeFantasia ?? company.razaoSocial);
