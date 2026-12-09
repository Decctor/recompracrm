import assert from "node:assert/strict";
import test from "node:test";
import { lookupCnpj } from "@/lib/onboarding/research/cnpj";
import { cachedLookup, LOOKUP_TYPES, lookupKey, memoryLookupStore, readLookup, type TLookupStore } from ".";

const DAY = 86_400_000;
const at = (offsetDays: number) => () => new Date(Date.UTC(2026, 10, 24) + offsetDays * DAY);
const transcript = (texto: string) => async () => ({ dados: { texto }, custoUsd: 0.0012 });

test("the signature is type + identity; free-form identities (URLs) become a hash", () => {
	assert.equal(lookupKey("MAPS_CARDAPIO", "ChIJXTqVmrUkWpMRIKWxNsGOcps"), "MAPS_CARDAPIO:ChIJXTqVmrUkWpMRIKWxNsGOcps");
	assert.match(lookupKey("PAGINA_LINKS", "https://linktr.ee/loja?x=1"), /^PAGINA_LINKS:[a-f\d]{64}$/);
	assert.throws(() => lookupKey("RECEITA_CNPJ", "  "));
});

test("a stored value is reused until it expires; then it is fetched (and paid) again", async () => {
	const store = memoryLookupStore();
	let paid = 0;
	const fetch = async () => {
		paid++;
		return { dados: { texto: "Entregamos aos sábados." }, custoUsd: 0.0012 };
	};
	assert.equal((await cachedLookup(store, "INSTAGRAM_TRANSCRICAO", "Reel1", fetch, { now: at(0) })).doCache, false);
	const again = await cachedLookup(store, "INSTAGRAM_TRANSCRICAO", "Reel1", fetch, { now: at(364) });
	assert.deepEqual([paid, again.doCache, again.dados?.texto], [1, true, "Entregamos aos sábados."]);
	await cachedLookup(store, "INSTAGRAM_TRANSCRICAO", "Reel1", fetch, { now: at(366) });
	assert.equal(paid, 2);
	const record = store.records.get("INSTAGRAM_TRANSCRICAO:Reel1")!;
	assert.deepEqual([record.status, record.custoUsd, record.fonte], ["ENCONTRADO", 0.0012, LOOKUP_TYPES.INSTAGRAM_TRANSCRICAO.fonte]);
});

test("'not found' is an answer with its own validity; a failed fetch is not stored", async () => {
	const store = memoryLookupStore();
	let paid = 0;
	const missing = async () => {
		paid++;
		return { dados: null };
	};
	await cachedLookup(store, "RECEITA_CNPJ", "90871234000105", missing, { now: at(0) });
	assert.equal((await cachedLookup(store, "RECEITA_CNPJ", "90871234000105", missing, { now: at(6) })).dados, null);
	assert.equal(paid, 1);
	await cachedLookup(store, "RECEITA_CNPJ", "90871234000105", missing, { now: at(8) });
	assert.equal(paid, 2, "not found lasts 7 days for a CNPJ");

	await assert.rejects(
		cachedLookup(store, "GOOGLE_PERGUNTAS", "ChIJfalhou0000", async () => {
			throw new Error("provider down");
		}),
	);
	assert.equal(store.records.has("GOOGLE_PERGUNTAS:ChIJfalhou0000"), false);
});

test("a stored row of another version, or that no longer fits its schema, counts as missing", async () => {
	const store = memoryLookupStore();
	await cachedLookup(store, "INSTAGRAM_TRANSCRICAO", "Reel2", transcript("velho"), { now: at(0) });
	store.records.get("INSTAGRAM_TRANSCRICAO:Reel2")!.versao = 0;
	assert.equal(await readLookup(store, "INSTAGRAM_TRANSCRICAO", "Reel2", { now: at(1) }), undefined);
	await cachedLookup(store, "INSTAGRAM_TRANSCRICAO", "Reel3", transcript("x"), { now: at(0) });
	store.records.get("INSTAGRAM_TRANSCRICAO:Reel3")!.dados = { tipo: "INSTAGRAM_TRANSCRICAO", texto: 42 };
	const refetched = await cachedLookup(store, "INSTAGRAM_TRANSCRICAO", "Reel3", transcript("novo"), { now: at(1) });
	assert.deepEqual([refetched.doCache, refetched.dados?.texto], [false, "novo"]);
});

test("cache errors never break the caller; our own data outside the schema is returned but not stored", async () => {
	const broken: TLookupStore = {
		get: async () => {
			throw new Error("db down");
		},
		put: async () => {
			throw new Error("db down");
		},
	};
	assert.equal((await cachedLookup(broken, "INSTAGRAM_TRANSCRICAO", "Reel4", transcript("ok"))).dados?.texto, "ok");
	const store = memoryLookupStore();
	const bad = await cachedLookup(store, "GOOGLE_PERGUNTAS", "ChIJbug0000000", async () => ({ dados: { perguntas: [1, 2] as never } }));
	assert.equal(bad.doCache, false);
	assert.equal(store.records.size, 0);
	// Unknown keys are dropped by the schema before storing (nothing extra leaks into the cache).
	await cachedLookup(store, "INSTAGRAM_TRANSCRICAO", "Reel5", async () => ({ dados: { texto: "fala", autor: "Fulano" } as never }));
	assert.doesNotMatch(JSON.stringify(store.records.get("INSTAGRAM_TRANSCRICAO:Reel5")), /Fulano/);
});

const strale = {
	company_name: "PADARIA DO TESTE LTDA",
	trade_name: "PADARIA DO TESTE",
	status: "ATIVA",
	address: "R UM, 10, CENTRO, 38.300-000 ITUIUTABA, MG",
	activity_codes: [{ code: "4721-1/02", description: "Padaria e confeitaria" }],
	partners: [{ name: "FULANO DE TAL", role: "49-Sócio-Administrador" }],
};

const brasilApi = {
	cnpj: "11222333000181",
	razao_social: "PADARIA DO TESTE LTDA",
	nome_fantasia: "PADARIA DO TESTE",
	descricao_situacao_cadastral: "ATIVA",
	identificador_matriz_filial: 1,
	descricao_tipo_de_logradouro: "RUA",
	logradouro: "UM",
	numero: "10",
	complemento: "",
	bairro: "CENTRO",
	cep: "38300000",
	municipio: "ITUIUTABA",
	uf: "MG",
	cnae_fiscal: 4721102,
	cnae_fiscal_descricao: "Padaria e confeitaria com predominância de revenda",
	cnaes_secundarios: [{ codigo: 0, descricao: "" }],
	ddd_telefone_1: "3432680000",
	email: "contador@escritorio.com.br",
	qsa: [{ nome_socio: "FULANO DE TAL", qualificacao_socio: "Sócio-Administrador" }],
	capital_social: 50000,
};

test("CNPJ on lookups: BrasilAPI first and free; Strale only when it can't answer, priced when found", async () => {
	const store = memoryLookupStore();
	let strales = 0;
	const fetchStrale = async (cnpj: string) => {
		strales++;
		return cnpj === "11222333000181" ? strale : null;
	};
	const fetchBrasilApi = async (cnpj: string) => (cnpj === "11222333000181" ? brasilApi : null);

	const first = await lookupCnpj("11.222.333/0001-81", { store, fetchBrasilApi, fetchStrale });
	const second = await lookupCnpj("11222333000181", { store, fetchBrasilApi, fetchStrale });
	assert.deepEqual([strales, first.doCache, second.doCache, second.empresa?.cidade, second.empresa?.uf], [0, false, true, "ITUIUTABA", "MG"]);
	assert.equal(second.empresa?.atividadePrincipal?.codigo, "47.21-1-02", "CNAE written the Receita way, so the niche rules read it");
	const record = store.records.get("RECEITA_CNPJ:11222333000181")!;
	assert.equal(record.custoUsd, 0);
	assert.doesNotMatch(JSON.stringify(record), /FULANO|Sócio|contador|3432680000|50000/, "partners, capital and the accountant's contact are never kept");

	// BrasilAPI down: the paid source answers and is priced.
	const down = async () => {
		throw new Error("503");
	};
	const fallback = await lookupCnpj("11222333000181", { store: memoryLookupStore(), fetchBrasilApi: down, fetchStrale });
	assert.equal(fallback.empresa?.cidade, "ITUIUTABA");

	// Neither has it: kept as not found, free.
	assert.equal((await lookupCnpj("11444777000161", { store, fetchBrasilApi, fetchStrale })).empresa, null);
	assert.equal(store.records.get("RECEITA_CNPJ:11444777000161")!.custoUsd, 0, "Strale does not charge a missing CNPJ");
	assert.equal(strales, 2, "a CNPJ BrasilAPI lacks is confirmed on the Receita source (new CNPJs lag)");
	// No paid source configured: BrasilAPI's "not found" stands.
	assert.equal((await lookupCnpj("11444777000161", { store: memoryLookupStore(), fetchBrasilApi, fetchStrale: null })).empresa, null);

	await assert.rejects(lookupCnpj("11.222.333/0001-82", { store, fetchBrasilApi, fetchStrale }), /CNPJ inválido/);
	await assert.rejects(
		lookupCnpj("45997418000153", {
			store,
			fetchBrasilApi: down,
			fetchStrale: async () => {
				throw new Error("secret provider detail");
			},
		}),
		(e: unknown) => e instanceof Error && e.message === "Não foi possível consultar a Receita Federal agora.",
	);
	await assert.rejects(lookupCnpj("45997418000153", { store, fetchBrasilApi: down, fetchStrale: null }), /Receita Federal agora/);
});
