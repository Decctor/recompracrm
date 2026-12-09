import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { LookupDataSchema, type TLookupDataFor } from "@/schemas/lookups";
import type { TLookupStatusEnum, TLookupTypeEnum } from "@/schemas/enums";
import type { DB } from "@/services/drizzle";
import { lookups } from "@/services/drizzle/schema";

/*
 * Dados públicos de terceiros, já tratados, guardados por assinatura (`<tipo>:<identidade>`).
 * Quem pede passa a identidade e uma função que busca (e paga); `cachedLookup` devolve o que está
 * guardado enquanto vale, na versão atual do tipo e no formato do schema, e só busca de novo quando
 * vence, muda de versão ou não passa no schema. Falhas da busca não ficam guardadas.
 */

const DAY = 86_400_000;
type TLookupTypeConfig = {
	/** Sobe quando o formato ou a leitura muda: as linhas antigas viram ausentes. */
	versao: number;
	/** Validade por situação. */
	ttl: Record<TLookupStatusEnum, number>;
	/** Provedor/endpoint, para saber de onde veio e quanto custou. */
	fonte: string;
};

export const LOOKUP_TYPES: Record<TLookupTypeEnum, TLookupTypeConfig> = {
	// Um CNPJ recém-aberto aparece logo: "não encontrado" vale pouco.
	// BrasilAPI primeiro (grátis); a Strale só quando ela falha ou não tem o número (`lib/onboarding/research/cnpj.ts`).
	RECEITA_CNPJ: { versao: 1, ttl: { ENCONTRADO: 180 * DAY, NAO_ENCONTRADO: 7 * DAY }, fonte: "brasilapi.com.br/api/cnpj/v1 · api.strale.io" },
	MAPS_LUGAR: { versao: 1, ttl: { ENCONTRADO: 30 * DAY, NAO_ENCONTRADO: 30 * DAY }, fonte: "litescrape/google/maps" },
	MAPS_CARDAPIO: { versao: 1, ttl: { ENCONTRADO: 30 * DAY, NAO_ENCONTRADO: 30 * DAY }, fonte: "litescrape/google/maps-menu" },
	GOOGLE_PERGUNTAS: { versao: 1, ttl: { ENCONTRADO: 30 * DAY, NAO_ENCONTRADO: 30 * DAY }, fonte: "dataforseo/google-business/questions" },
	PAGINA_LINKS: { versao: 1, ttl: { ENCONTRADO: 30 * DAY, NAO_ENCONTRADO: 30 * DAY }, fonte: "tinyfish/fetch" },
	// Um vídeo publicado não muda de fala.
	INSTAGRAM_TRANSCRICAO: { versao: 1, ttl: { ENCONTRADO: 365 * DAY, NAO_ENCONTRADO: 365 * DAY }, fonte: "anyapi/instagram.media_transcript" },
	INSTAGRAM_DESTAQUE_LEITURA: { versao: 1, ttl: { ENCONTRADO: 30 * DAY, NAO_ENCONTRADO: 30 * DAY }, fonte: "ai-gateway/vision" },
	MAPS_FOTOS_LEITURA: { versao: 1, ttl: { ENCONTRADO: 30 * DAY, NAO_ENCONTRADO: 30 * DAY }, fonte: "ai-gateway/vision" },
};

/** Assinatura do pedido. Identidades longas ou livres (URLs) entram como hash. */
export function lookupKey(tipo: TLookupTypeEnum, identity: string) {
	const value = identity.trim();
	if (!value) throw new Error("Identidade do dado vazia.");
	return `${tipo}:${value.length > 200 || /[^\w.:-]/.test(value) ? createHash("sha256").update(value).digest("hex") : value}`;
}

export type TLookupRecord = {
	chave: string;
	tipo: TLookupTypeEnum;
	versao: number;
	status: TLookupStatusEnum;
	dados: unknown;
	fonte: string;
	custoUsd: number | null;
	obtidoEm: Date;
	expiraEm: Date;
};

/** Onde os dados ficam: o banco em produção; memória nos testes; `null` desliga o cache. */
export interface TLookupStore {
	get(chave: string): Promise<TLookupRecord | null>;
	put(record: TLookupRecord): Promise<void>;
}

export function dbLookupStore(db: DB): TLookupStore {
	return {
		async get(chave) {
			const row = await db.query.lookups.findFirst({ where: eq(lookups.chave, chave) });
			return row ? { ...row, custoUsd: row.custoUsd === null ? null : Number(row.custoUsd) } : null;
		},
		async put(record) {
			const values = { ...record, dados: record.dados as never, custoUsd: record.custoUsd === null ? null : record.custoUsd.toFixed(6) };
			await db
				.insert(lookups)
				.values(values)
				.onConflictDoUpdate({ target: lookups.chave, set: { ...values, dataAtualizacao: sql`now()` } });
		},
	};
}

export function memoryLookupStore(): TLookupStore & { records: Map<string, TLookupRecord> } {
	const records = new Map<string, TLookupRecord>();
	return {
		records,
		get: async (chave) => records.get(chave) ?? null,
		put: async (record) => void records.set(record.chave, structuredClone(record)),
	};
}

export type TLookupFetchResult<T extends TLookupTypeEnum> = {
	/** `null`: o provedor disse que não existe (fica guardado como NAO_ENCONTRADO). */
	dados: Omit<TLookupDataFor<T>, "tipo"> | null;
	custoUsd?: number | null;
};
type TClock = { now?: () => Date };

/**
 * O que está guardado e ainda vale: `{ dados }` (ENCONTRADO), `{ dados: null }` (NAO_ENCONTRADO) ou
 * `undefined` (ausente, vencido, de outra versão ou fora do schema). Erros do cache viram ausência.
 */
export async function readLookup<T extends TLookupTypeEnum>(
	store: TLookupStore | null | undefined,
	tipo: T,
	identity: string,
	{ now = () => new Date() }: TClock = {},
): Promise<{ dados: TLookupDataFor<T> | null } | undefined> {
	if (!store) return undefined;
	const cached = await store.get(lookupKey(tipo, identity)).catch(() => null);
	if (!cached || cached.tipo !== tipo || cached.versao !== LOOKUP_TYPES[tipo].versao || cached.expiraEm <= now()) return undefined;
	if (cached.status === "NAO_ENCONTRADO") return { dados: null };
	const parsed = LookupDataSchema.safeParse(cached.dados);
	return parsed.success && parsed.data.tipo === tipo ? { dados: parsed.data as TLookupDataFor<T> } : undefined;
}

/**
 * Guarda um resultado (ou "não existe", com `dados: null`) e o devolve no formato do schema. Um dado
 * nosso fora do schema é um bug: volta como veio, sem guardar. Erros do cache nunca sobem.
 */
export async function writeLookup<T extends TLookupTypeEnum>(
	store: TLookupStore | null | undefined,
	tipo: T,
	identity: string,
	fetched: TLookupFetchResult<T>,
	{ now = () => new Date() }: TClock = {},
): Promise<TLookupDataFor<T> | null> {
	const candidate = fetched.dados ? { ...fetched.dados, tipo } : null;
	const checked = candidate ? LookupDataSchema.safeParse(candidate) : null;
	if (checked && !checked.success) {
		console.warn(`[lookups] ${tipo} fora do schema; não guardado.`);
		return candidate as TLookupDataFor<T>;
	}
	const dados = checked?.success ? (checked.data as TLookupDataFor<T>) : null;
	if (store) {
		const config = LOOKUP_TYPES[tipo];
		const obtidoEm = now();
		const status: TLookupStatusEnum = dados ? "ENCONTRADO" : "NAO_ENCONTRADO";
		await store
			.put({
				chave: lookupKey(tipo, identity),
				tipo,
				versao: config.versao,
				status,
				dados,
				fonte: config.fonte,
				custoUsd: fetched.custoUsd ?? null,
				obtidoEm,
				expiraEm: new Date(obtidoEm.getTime() + config.ttl[status]),
			})
			.catch(() => undefined);
	}
	return dados;
}

/**
 * O dado da assinatura `tipo:identity`, do cache quando vale; senão `fetch` (que pode lançar: a
 * falha não é guardada) e grava.
 */
export async function cachedLookup<T extends TLookupTypeEnum>(
	store: TLookupStore | null | undefined,
	tipo: T,
	identity: string,
	fetch: () => Promise<TLookupFetchResult<T>>,
	clock: TClock = {},
): Promise<{ dados: TLookupDataFor<T> | null; doCache: boolean }> {
	const hit = await readLookup(store, tipo, identity, clock);
	if (hit) return { dados: hit.dados, doCache: true };
	return { dados: await writeLookup(store, tipo, identity, await fetch(), clock), doCache: false };
}
