import { cachedLookup, dbLookupStore, type TLookupStore } from "@/lib/lookups";
import { db as defaultDb } from "@/services/drizzle";
import { normalizeCnpj, parseBrasilApiCompany, parseCnpjCompany, type TCnpjCompany } from "./cnpj-company";
import { createMonidTransport } from "@/lib/monid/client";
import { fetchReceitaCompany } from "@/lib/monid/receita";

export * from "./cnpj-company";

/*
 * CNPJ no onboarding: quem tem o número à mão preenche nome, cidade e segmento sem digitar. A
 * consulta vai primeiro à BrasilAPI (grátis, responde em menos de um segundo) e só cai na Strale,
 * pela Monid (US$ 0,054 quando encontra, sem cobrança quando não), se a BrasilAPI falhar ou não
 * tiver o número (a base dela pode atrasar para CNPJs recém-abertos). Cada CNPJ fica em `lookups`
 * (`RECEITA_CNPJ`): encontrado vale 180 dias, "não encontrado" 7. Um número com dígitos
 * verificadores errados nunca chega a ser consultado.
 */

const STRALE_PRICE_USD = 0.054;
const BRASIL_API_TIMEOUT_MS = 8_000;

type TJson = Record<string, unknown>;
type TLookupDeps = {
	/** Onde guardar; padrão: o banco. */
	store?: TLookupStore;
	now?: () => Date;
	/** BrasilAPI (grátis); `null` = não tem o CNPJ. Seam de teste. */
	fetchBrasilApi?: (cnpj: string) => Promise<TJson | null>;
	/** Strale pela Monid (paga); `null` = a Receita não tem o CNPJ; `undefined` = não configurada. Seam de teste. */
	fetchStrale?: ((cnpj: string) => Promise<TJson | null>) | null;
};

export async function fetchBrasilApiCompany(cnpj: string, { fetch: request = fetch }: { fetch?: typeof fetch } = {}): Promise<TJson | null> {
	const response = await request(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, {
		// BrasilAPI's firewall answers 403 to Node's default user agent; any explicit one passes.
		headers: { Accept: "application/json", "User-Agent": "RecompraCRM/1.0 (+https://recompracrm.com.br)" },
		signal: AbortSignal.timeout(BRASIL_API_TIMEOUT_MS),
		redirect: "error",
	});
	if (response.status === 404) return null;
	if (!response.ok) throw new Error(`BrasilAPI respondeu ${response.status}.`);
	const data = (await response.json()) as unknown;
	if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Resposta inesperada da BrasilAPI.");
	return data as TJson;
}

function defaultFetchStrale() {
	const apiKey = process.env.MONID_API_KEY;
	if (!apiKey) return null;
	return (cnpj: string) => {
		// Uma chamada, até US$ 0,06: o transporte recusa antes de pagar mais que isso.
		const transport = createMonidTransport({ apiKey, signal: AbortSignal.timeout(30_000), maxCalls: 1, maxCostUsd: 0.06 });
		return fetchReceitaCompany(transport, cnpj);
	};
}

/** BrasilAPI → Strale. Lança só quando nenhuma das duas respondeu. */
async function fetchCompany(cnpj: string, deps: TLookupDeps): Promise<{ empresa: TCnpjCompany | null; custoUsd: number }> {
	let brasilApiFailed = false;
	try {
		const raw = await (deps.fetchBrasilApi ?? fetchBrasilApiCompany)(cnpj);
		if (raw) return { empresa: parseBrasilApiCompany(raw, cnpj), custoUsd: 0 };
	} catch (error) {
		console.warn("[CNPJ] BrasilAPI falhou, tentando a reserva", cnpj, error);
		brasilApiFailed = true;
	}
	const strale = deps.fetchStrale === undefined ? defaultFetchStrale() : deps.fetchStrale;
	if (!strale) {
		if (brasilApiFailed) throw new Error("Nenhuma fonte de CNPJ respondeu.");
		return { empresa: null, custoUsd: 0 };
	}
	const raw = await strale(cnpj);
	return raw ? { empresa: parseCnpjCompany(raw, cnpj), custoUsd: STRALE_PRICE_USD } : { empresa: null, custoUsd: 0 };
}

/**
 * Cadastro do CNPJ, do cache quando vale; senão consulta e guarda. `{ empresa: null }` quando a
 * Receita não tem o número. Lança para CNPJ inválido ou falha da consulta (que não fica guardada).
 */
export async function lookupCnpj(value: string, deps: TLookupDeps = {}): Promise<{ empresa: TCnpjCompany | null; doCache: boolean }> {
	const cnpj = normalizeCnpj(value);
	if (!cnpj) throw new Error("CNPJ inválido.");
	try {
		const { dados, doCache } = await cachedLookup(
			deps.store ?? dbLookupStore(defaultDb),
			"RECEITA_CNPJ",
			cnpj,
			async () => {
				const { empresa, custoUsd } = await fetchCompany(cnpj, deps);
				return empresa ? { dados: { empresa }, custoUsd } : { dados: null, custoUsd };
			},
			{ now: deps.now },
		);
		return { empresa: dados?.empresa ?? null, doCache };
	} catch (error) {
		console.error("[CNPJ] consulta falhou", cnpj, error);
		throw new Error("Não foi possível consultar a Receita Federal agora.");
	}
}
