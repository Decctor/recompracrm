import assert from "node:assert/strict";
import test from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import { OrganizationResearchInputSchema, isPublicResearchUrl, type TOrganizationResearchResult } from "@/schemas/organization-research";
import { findOrganizationCandidates, normalizeStoredResearch, researchOrganization } from "./research-organization";
import {
	createMonidResearchClient,
	customerQuestions,
	isUsefulHighlight,
	monidResearchPrice,
	ResearchToolError,
	type TResearchPage,
} from "./research-monid";
import { memoryLookupStore, type TLookupStore } from "@/lib/lookups";
import { readResearchImages } from "./research-vision";
import { groundResearchResult } from "./research-result";

const source = "https://empresa.example.com/contato";
const image = "https://empresa.example.com/item.jpg";
const input = { nome: "Empresa Exemplo", localizacao: { cidade: "São Paulo", pais: "Brasil" } };
const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 20, text: 20, reasoning: 0 } };
const specimen = (): TOrganizationResearchResult => ({
	nome: "Empresa Exemplo",
	identidadeConfirmada: true,
	observacoes: "",
	dados: [{ tipo: "HORARIOS", valor: "Segunda a sexta, das 9h às 18h.", fonteUrl: source }],
	catalogo: [{ nome: "Produto", descricao: null, categoria: null, preco: 29.9, moeda: "BRL", imagemUrl: image, fonteUrl: source }],
});
const jsonStep = (value: unknown) => ({
	content: [{ type: "text" as const, text: JSON.stringify(value) }],
	finishReason: { unified: "stop" as const, raw: "stop" },
	usage,
	warnings: [],
});
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

function monidFixture({ maxCostUsd = 0.05, maxCalls = 9 } = {}) {
	const requests: Array<{ path: string; body: Record<string, unknown> }> = [];
	const client = createMonidResearchClient({
		apiKey: "test-monid-credential",
		signal: AbortSignal.timeout(10_000),
		maxCostUsd,
		maxCalls,
		fetch: async (url, init) => {
			const path = new URL(String(url)).pathname;
			const body = JSON.parse(init!.body as string);
			requests.push({ path, body });
			if (path.endsWith("inspect")) return response({ price: { type: "PER_CALL", amount: { value: 0.007, currency: "USD" } } });
			// Google Maps finds nothing here: these cases exercise the web research path.
			if (body.provider === "litescrape") return response({ output: { local_results: [] } });
			return response({
				output: {
					results: [{ url: source, title: "Empresa Exemplo", text: "Segunda a sexta, das 9h às 18h.", extras: { imageLinks: [image], links: [] } }],
				},
			});
		},
	});
	return { client, requests };
}

test("validates identity/location, requested aspects and public URLs before research", () => {
	assert.throws(() => OrganizationResearchInputSchema.parse({ ...input, nome: "" }));
	assert.throws(() => OrganizationResearchInputSchema.parse({ ...input, aspectos: [] }));
	assert.equal(OrganizationResearchInputSchema.parse(input).aspectos.length, 10);
	for (const url of [
		"http://empresa.com",
		"https://127.0.0.1",
		"https://[::1]",
		"https://localhost",
		"https://host.internal",
		"https://user:pass@empresa.com",
		"https://empresa.com:8000",
	])
		assert.equal(isPublicResearchUrl(url), false, url);
});

test("uses inspected prices and rejects unknown or unbounded pricing", () => {
	assert.equal(
		monidResearchPrice({
			type: "TIERED",
			default: { type: "PER_CALL", amount: { value: 0.007, currency: "USD" } },
			tiers: [{ selector: { key: "numResults", in: "body", offset: 10 } }],
		}),
		0.007,
	);
	assert.equal(monidResearchPrice({ type: "PER_RESULT", amount: { value: 0.001, currency: "USD" } }, 20), 0.02);
	assert.throws(() => monidResearchPrice({ type: "PER_RESULT", amount: 1, currency: "EUR" }, 20), ResearchToolError);
	assert.throws(() => monidResearchPrice({ type: "PER_RESULT", amount: 1, currency: "USD" }, 100), ResearchToolError);
	assert.throws(() => monidResearchPrice({ type: "PER_CALL", amount: { value: -1, currency: "USD" } }), ResearchToolError);
	assert.throws(
		() =>
			monidResearchPrice({
				type: "TIERED",
				default: { type: "PER_CALL", amount: 1, currency: "USD" },
				tiers: [{ selector: { key: "pages", in: "body", offset: 0 } }],
			}),
		ResearchToolError,
	);
});

test("Monid uses current input.body contract and bounded results, preserving evidence and photos", async () => {
	const { client, requests } = monidFixture();
	const pages = await client.search("Empresa Exemplo São Paulo Brasil horários");
	assert.equal(pages[0].url, source);
	assert.equal(client.images.has(image), true);
	const run = requests.find((r) => r.path.endsWith("/run"))!;
	assert.equal(run.body.provider, "exa");
	assert.equal((run.body.input as { body: { numResults: number } }).body.numResults, 5);
	assert.equal(client.usage().custoFerramentasEstimadoUsd, 0.007);
});

test("concurrent tools cannot overspend the quoted budget or exceed the call cap", async () => {
	const { client, requests } = monidFixture({ maxCostUsd: 0.007, maxCalls: 2 });
	const results = await Promise.allSettled([client.search("one"), client.search("two"), client.search("three")]);
	assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
	assert.equal(requests.filter((r) => r.path.endsWith("/run")).length, 1);
	assert.equal(client.usage().custoFerramentasEstimadoUsd, 0.007);
});

test("provider-level errors inside HTTP 200 are errors; response bodies never leak", async () => {
	const client = createMonidResearchClient({
		apiKey: "test-monid-credential",
		signal: AbortSignal.timeout(1000),
		fetch: async (url) =>
			String(url).endsWith("inspect")
				? response({ price: { type: "PER_CALL", amount: { value: 0.001, currency: "USD" } } })
				: response({ providerResponse: { httpStatus: 401 }, output: { secret: "must-not-leak" } }),
	});
	await assert.rejects(
		client.search("one"),
		(e: unknown) => e instanceof ResearchToolError && e.code === "PROVIDER" && !e.message.includes("must-not-leak"),
	);
});

test("a run the workspace refuses (empty wallet) is BLOCKED, not a malformed response", async () => {
	const inspect = response({ price: { type: "PER_CALL", amount: { value: 0.001, currency: "USD" } } });
	const blocked = createMonidResearchClient({
		apiKey: "test",
		signal: AbortSignal.timeout(1000),
		fetch: async (url) =>
			String(url).endsWith("inspect") ? inspect.clone() : response({ runId: "run-1", status: "BLOCKED", reason: "Not enough wallet balance" }),
	});
	const error = console.error;
	console.error = () => undefined;
	try {
		await assert.rejects(blocked.search("one"), (e: unknown) => e instanceof ResearchToolError && e.code === "BLOCKED");
	} finally {
		console.error = error;
	}

	// An async run that ends TIMED_OUT stops polling at once instead of spending the whole budget.
	let polls = 0;
	const timedOut = createMonidResearchClient({
		apiKey: "test",
		signal: AbortSignal.timeout(10_000),
		fetch: async (url) => {
			if (String(url).endsWith("inspect")) return inspect.clone();
			if (String(url).includes("/runs/")) return (polls++, response({ status: "TIMED_OUT" }));
			return response({ runId: "run-2" }, 202);
		},
	});
	await assert.rejects(timedOut.search("one"), (e: unknown) => e instanceof ResearchToolError && e.code === "PROVIDER");
	assert.equal(polls, 1);
});

test("a /run cut off (504 or our own request limit) is asked again with the same idempotency key", async () => {
	const inspect = response({ price: { type: "PER_CALL", amount: { value: 0.001, currency: "USD" } } });
	const runPage = { output: { results: [{ url: source, title: "Empresa Exemplo", text: "Aberta.", extras: { imageLinks: [], links: [] } }] } };
	const keys: Array<string | null> = [];
	let runs = 0;
	const client = createMonidResearchClient({
		apiKey: "test",
		signal: AbortSignal.timeout(20_000),
		requestTimeoutMs: 200,
		fetch: async (url, init) => {
			if (String(url).endsWith("inspect")) return inspect.clone();
			keys.push(new Headers(init?.headers).get("idempotency-key"));
			runs++;
			// 1st: CloudFront gives up while the run keeps going. 2nd: still being started. 3rd: our own limit. 4th: the run.
			if (runs === 1) return response({ message: "Gateway Timeout" }, 504);
			if (runs === 2) return response({ errorCode: "IDEMPOTENCY_KEY_IN_USE" }, 409);
			if (runs === 3)
				return new Promise<Response>((_, reject) =>
					init!.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "TimeoutError")), { once: true }),
				);
			return response(runPage);
		},
	});
	const pages = await client.search("one");
	assert.equal(pages[0].url, source);
	assert.equal(runs, 4);
	assert.equal(new Set(keys).size, 1, "every attempt reuses the same key");
	assert.match(keys[0]!, /^[\x20-\x7E]{1,255}$/);
	// One run, charged once.
	assert.equal(client.usage().chamadasFerramentas, 1);

	// A refusal that repeating cannot fix (bad credential) is not retried.
	let refused = 0;
	const unauthorized = createMonidResearchClient({
		apiKey: "test",
		signal: AbortSignal.timeout(5_000),
		fetch: async (url) => (String(url).endsWith("inspect") ? inspect.clone() : (refused++, response({}, 401))),
	});
	await assert.rejects(unauthorized.search("one"), (e: unknown) => e instanceof ResearchToolError && e.code === "AUTH");
	assert.equal(refused, 1);
});

test("Maps search: a stuck Litescrape loses to AnyAPI, is cancelled, and SerpApi is never paid", async () => {
	const runs: Array<{ provider: string; body: Record<string, unknown> }> = [];
	let litescrapeCancelled = false;
	const client = createMonidResearchClient({
		apiKey: "test",
		signal: AbortSignal.timeout(10_000),
		maxCostUsd: 0.05,
		fetch: async (url, init) => {
			const body = JSON.parse(init!.body as string);
			if (String(url).endsWith("inspect")) {
				if (body.provider === "anyapi")
					return response({
						price: {
							type: "PER_UNIT_MATRIX",
							variants: [
								{ when: { route: "tiger" }, price: { type: "PER_CALL", amount: { value: 0.00088, currency: "USD" } } },
								{ when: { route: false }, price: { type: "PER_CALL", amount: { value: 0.00088, currency: "USD" } } },
							],
						},
					});
				return response({ price: { type: "PER_CALL", amount: { value: body.provider === "serpapi" ? 0.015 : 0.00015, currency: "USD" } } });
			}
			runs.push({ provider: body.provider, body: body.input });
			// Litescrape's queue (3 min on 09/12/2026): it only ends when the race abandons it.
			if (body.provider === "litescrape")
				return new Promise<Response>((_, reject) =>
					init!.signal!.addEventListener("abort", () => ((litescrapeCancelled = true), reject(new DOMException("aborted", "AbortError")))),
				);
			if (body.provider === "anyapi")
				return response({
					output: {
						found: true,
						data: {
							items: [
								{
									placeId: "ChIJ7eS-MQAfrAcRWMFpVWJ4dMw",
									name: "TREZZ",
									category: "Joalheria",
									address: "R. Otacílio Nepomuceno, 600 - Catolé, Campina Grande - PB, 58410-653, Brasil",
									phone: "+55 83 99942-0353",
								},
							],
						},
					},
				});
			throw new Error(`unexpected ${body.provider}`);
		},
	});
	const places = await client.mapsSearch("Trezz", "Campina Grande, Brasil", { premiumQuery: "Trezz Campina Grande PB" });
	assert.equal(places[0].nome, "TREZZ");
	assert.equal(litescrapeCancelled, true);
	assert.deepEqual(
		runs.map((run) => run.provider),
		["litescrape", "anyapi"],
	);
	// No pinned route: AnyAPI fails over between its sources itself, capped by max_cost_usd.
	const anyBody = (runs[1].body as { body: Record<string, unknown> }).body;
	assert.equal(anyBody.route, undefined);
	assert.equal(anyBody.max_cost_usd, 0.0015);
	// Reserved: Litescrape's price plus AnyAPI's ceiling, not its listed price.
	assert.equal(Number(client.usage().custoFerramentasEstimadoUsd.toFixed(5)), 0.00165);
});

test("route-less AnyAPI is priced at its ceiling; a pinned route at the route's price", () => {
	const price = {
		type: "PER_UNIT_MATRIX",
		variants: [
			{ when: { route: "tiger" }, price: { type: "PER_CALL", amount: { value: 0.00088, currency: "USD" } } },
			{ when: { route: false }, price: { type: "PER_CALL", amount: { value: 0.00088, currency: "USD" } } },
		],
	};
	assert.equal(monidResearchPrice(price, 1, { query: "x", max_cost_usd: 0.0015 }), 0.0015);
	assert.equal(monidResearchPrice(price, 1, { query: "x" }), 0.00088);
	assert.equal(monidResearchPrice(price, 1, { route: "tiger" }), 0.00088);
	assert.throws(() => monidResearchPrice(price, 1, { route: "unknown" }), ResearchToolError);
});

test("pending asynchronous Monid runs respect cancellation", async () => {
	const client = createMonidResearchClient({
		apiKey: "test",
		signal: AbortSignal.timeout(30),
		fetch: async (url) =>
			String(url).endsWith("inspect")
				? response({ price: { type: "PER_CALL", amount: { value: 0, currency: "USD" } } })
				: response({ runId: "run-1" }, 202),
	});
	await assert.rejects(client.search("one"), (e: unknown) => e instanceof ResearchToolError && e.code === "TIMEOUT");
});

test("removes invented sources/photos/prices and preserves ambiguity instead of guessing", () => {
	const invented = specimen();
	invented.catalogo[0].imagemUrl = "https://invented.example.com/photo.jpg";
	invented.catalogo[0].moeda = null;
	invented.dados.push({ tipo: "EMAIL", valor: "inventado@example.com", fonteUrl: "https://invented.example.com" });
	const grounded = groundResearchResult(invented, new Set([source]));
	assert.equal(grounded.dados.length, 1);
	assert.equal(grounded.catalogo[0].imagemUrl, null);
	assert.equal(grounded.catalogo[0].preco, null);
	assert.equal(groundResearchResult(specimen(), new Set()).identidadeConfirmada, false);
	assert.deepEqual(groundResearchResult({ ...specimen(), identidadeConfirmada: false }, new Set([source])).catalogo, []);
});

test("AI SDK tool loop returns sourced knowledge and only requested aspects, without DB or gateway", async () => {
	const { client } = monidFixture();
	const model = new MockLanguageModelV4({
		doGenerate: [
			{
				content: [
					{
						type: "tool-call",
						toolCallId: "research-1",
						toolName: "pesquisar_web",
						input: JSON.stringify({ consulta: "Empresa Exemplo São Paulo Brasil" }),
					},
				],
				finishReason: { unified: "tool-calls", raw: "tool_use" },
				usage,
				warnings: [],
			},
			jsonStep(specimen()),
		],
	});
	const result = await researchOrganization({ ...input, aspectos: ["HORARIOS"] }, { model, monid: client });
	assert.match(result.conhecimento, /9h às 18h/);
	assert.match(result.conhecimento, /Fontes: https:/);
	assert.equal(result.fontes[0].url, source);
	assert.deepEqual(result.catalogo, []);
	assert.equal(model.doGenerateCalls.length, 2);
	// Two Google Maps searches (name, then name + city), each on the two cheap sources (Litescrape and
	// AnyAPI both came back empty, so SerpApi never ran), plus the model's one web search.
	assert.equal(result.uso.chamadasFerramentas, 5);
	assert.equal(result.perfil?.googlePlaceId, null);
});

test("raw model failures cannot expose credentials or request contents", async () => {
	const { client } = monidFixture();
	const model = new MockLanguageModelV4({
		doGenerate: async () => {
			throw new Error("api-key=must-not-leak");
		},
	});
	await assert.rejects(
		researchOrganization(input, { model, monid: client }),
		(e: unknown) => e instanceof Error && !e.message.includes("must-not-leak") && e.cause === undefined,
	);
});

function instagramFixture(maxCostUsd = 0.05) {
	const bodies: Record<string, any>[] = [];
	const post = {
		url: "https://www.instagram.com/p/post_1/",
		ownerUsername: "empresa",
		caption: "Novo gelato de pistache por R$ 20. Promoção até 10/11/2026.",
		timestamp: "2026-11-08T12:00:00.000Z",
		displayUrl: image,
		childPosts: [{ displayUrl: "https://empresa.example.com/carousel.jpg" }],
		latestComments: [{ text: "private-comment" }],
	};
	const client = createMonidResearchClient({
		apiKey: "test",
		signal: AbortSignal.timeout(10_000),
		maxCostUsd,
		fetch: async (_url, init) => {
			const body = JSON.parse(init!.body as string);
			bodies.push(body);
			if (String(_url).endsWith("inspect"))
				return response({
					price: body.endpoint.includes("profile")
						? { type: "PER_RESULT", amount: { value: 0.0016, currency: "USD" } }
						: {
								type: "PER_UNIT_MATRIX",
								variants: [
									{ when: { dataDetailLevel: "basicData" }, price: { type: "PER_RESULT", amount: { value: 0.001, currency: "USD" } } },
									{ when: { dataDetailLevel: "detailedData" }, price: { type: "PER_RESULT", amount: { value: 0.0016, currency: "USD" } } },
								],
							},
				});
			return response({
				output: body.endpoint.includes("profile")
					? [
							{
								username: "empresa",
								fullName: "Empresa Exemplo São Paulo",
								biography: "Gelateria em São Paulo. Entregamos.",
								externalUrl: "https://empresa.example.com/menu",
								isPrivate: false,
								followersCount: 999,
								latestPosts: [post],
							},
						]
					: [post, { ...post, ownerUsername: "outraempresa" }],
			});
		},
	});
	return { client, bodies, post };
}

test("Instagram profile/post tools preserve captions, dates and carousel evidence without comments", async () => {
	const { client, bodies, post } = instagramFixture();
	const profile = await client.instagramProfile("@Empresa");
	assert.equal(profile[0].tipoFonte, "INSTAGRAM_PERFIL");
	assert.equal(profile[1].publicadoEm, post.timestamp);
	assert.equal(client.images.has("https://empresa.example.com/carousel.jpg"), true);
	assert.equal(JSON.stringify(profile).includes("private-comment"), false);
	assert.equal(JSON.stringify(profile).includes("followersCount"), false);
	const posts = await client.instagramPosts("empresa");
	assert.equal(posts.length, 1, "another business's posts must not enter the evidence");
	const request = bodies.find((body) => body.input && body.endpoint.includes("post-scraper"))!.input.body;
	assert.deepEqual(request.username, ["empresa"]);
	assert.equal(request.resultsLimit, 20);
	assert.equal(request.dataDetailLevel, "basicData");
	assert.equal(request.includeMusicData, false);
	assert.equal(client.usage().custoFerramentasEstimadoUsd, 0.0216);
});

test("Instagram rejects arbitrary handles and unaffordable batches before paid execution", async () => {
	const { client, bodies } = instagramFixture(0.005);
	await assert.rejects(client.instagramProfile("https://instagram.com/empresa"));
	await assert.rejects(client.instagramPosts("empresa"), (e: unknown) => e instanceof ResearchToolError && e.code === "LIMIT");
	assert.equal(bodies.filter((body) => body.input).length, 0);
	assert.throws(() =>
		monidResearchPrice(
			{
				type: "PER_UNIT_MATRIX",
				variants: [{ when: { dataDetailLevel: "detailedData" }, price: { type: "PER_RESULT", amount: { value: 0.002, currency: "USD" } } }],
			},
			20,
			{ dataDetailLevel: "basicData" },
		),
	);
});

test("the AI SDK agent can invoke Instagram tools and return dated post citations", async () => {
	const { client, post } = instagramFixture();
	const data = specimen();
	data.dados = [{ tipo: "HORARIOS", valor: "Publicado em 08/11/2026: consulte a empresa para horários.", fonteUrl: post.url }];
	data.catalogo = [];
	const model = new MockLanguageModelV4({
		doGenerate: [
			{
				content: [
					{ type: "tool-call", toolCallId: "instagram-1", toolName: "consultar_instagram_perfil", input: JSON.stringify({ usuario: "empresa" }) },
				],
				finishReason: { unified: "tool-calls", raw: "tool_use" },
				usage,
				warnings: [],
			},
			jsonStep(data),
		],
	});
	const result = await researchOrganization({ ...input, instagram: "empresa" }, { model, monid: client });
	assert.equal(result.fontes[0].tipoFonte, "INSTAGRAM_POST");
	assert.equal(result.fontes[0].publicadoEm, post.timestamp);
	assert.ok(result.coletadoEm);
});

test("empty tool-loop answers are synthesized once from existing evidence without another paid lookup", async () => {
	const { client } = monidFixture();
	const model = new MockLanguageModelV4({
		doGenerate: [
			{
				content: [{ type: "tool-call", toolCallId: "lookup-1", toolName: "pesquisar_web", input: JSON.stringify({ consulta: "Empresa São Paulo" }) }],
				finishReason: { unified: "tool-calls", raw: "tool_use" },
				usage,
				warnings: [],
			},
			jsonStep({ ...specimen(), identidadeConfirmada: false, dados: [], catalogo: [], observacoes: "..." }),
			jsonStep(specimen()),
		],
	});
	const result = await researchOrganization(input, { model, monid: client });
	assert.equal(result.identidadeConfirmada, true);
	assert.equal(result.uso.extracaoRefeita, true);
	// Two empty Maps searches on two sources each, plus one web search; the synthesis buys nothing.
	assert.equal(result.uso.chamadasFerramentas, 5);
	assert.equal(model.doGenerateCalls.length, 3);
});

// ---------------------------------------------------------------------------
// Onboarding pipeline: Google Maps → Instagram/site → analysis
// ---------------------------------------------------------------------------

const PLACE_ID = "ChIJs9fEizkxopQRvBSfksvPxJM";
const mapsUrl = `https://www.google.com/maps/place/?q=place_id:${PLACE_ID}`;
const profilePhoto = "https://scontent.cdninstagram.com/v/perfil.jpg";
const placeResults = {
	title: "Um + 1 Homem | Loja Masculina Ituiutaba | Alfaiataria",
	place_id: PLACE_ID,
	type: ["Men's clothing store"],
	address: "R. Vinte e Dois, 811 - Centro, Ituiutaba - MG, 38300-076",
	phone: "(34) 3268-2829",
	website: "https://www.instagram.com/ummaisumhomem?utm_source=ig_web_button_share_sheet",
	description: "Loja de moda masculina no centro de Ituiutaba.",
	rating: 5,
	reviews: 461,
	hours: [{ monday: "8:30 AM–6 PM" }, { saturday: "8:30 AM–2 PM" }, { sunday: "Closed" }],
	gps_coordinates: { latitude: -18.97, longitude: -49.46 },
	data_id: "0x94a4313989c4d7b3:0x9c2d1b0c4b0b14bc",
	user_reviews: { most_relevant: [{ username: "Avaliador Real", description: "Fui atendido pelo Fulano" }] },
};

type TPipelineOptions = {
	instagram?: "ok" | "not_found";
	maps?: "unique" | "branches";
	/** Resposta de /google/maps-menu (`{}`: o Google não mostra cardápio). */
	menu?: Record<string, unknown>;
	/** Resposta de /google/maps-photo-list. */
	ownerPhotos?: Record<string, unknown>;
	/** Respostas da AnyAPI por endpoint (destaques do Instagram). */
	anyapi?: Record<string, unknown>;
	/** Links da bio do Instagram (padrão: WhatsApp e site). */
	bioLinks?: string[];
	/** Posts extras do perfil (reels). */
	extraPosts?: Record<string, unknown>[];
	/** Resultados da leitura de páginas (Exa). */
	exa?: Record<string, unknown>[];
	/** Resposta do TinyFish (páginas abertas no navegador). */
	tinyfish?: Record<string, unknown>;
	/** Resposta do DataForSEO (perguntas do Google). */
	questions?: unknown;
	/** Cache de dados públicos do cliente (como `researchOrganization` cria em produção). */
	lookups?: TLookupStore;
};
function pipelineMonid({
	instagram = "ok",
	maps = "unique",
	menu = {},
	ownerPhotos = { photos: [] },
	anyapi = {},
	bioLinks = ["https://api.whatsapp.com/send?phone=5534996865184", "https://ummaisum.com.br/"],
	extraPosts = [],
	exa = [{ url: "https://ummaisum.com.br/", title: "Um + 1 Homem", text: "Trocas em até 30 dias com etiqueta.", extras: {} }],
	tinyfish = { results: [] },
	questions = [],
	lookups,
}: TPipelineOptions = {}) {
	const runs: Array<{ provider: string; endpoint: string; input: Record<string, Record<string, unknown>> }> = [];
	const client = createMonidResearchClient({
		apiKey: "test-monid-credential",
		signal: AbortSignal.timeout(10_000),
		maxCalls: 16,
		maxCostUsd: 0.05,
		lookups,
		fetch: async (url, init) => {
			const path = new URL(String(url)).pathname;
			const body = JSON.parse(init!.body as string);
			if (path.endsWith("inspect"))
				return response({
					price:
						body.provider === "apify"
							? { type: "PER_RESULT", amount: { value: 0.00081, currency: "USD" } }
							: body.provider === "anyapi"
								? {
										type: "PER_UNIT_MATRIX",
										variants: [
											{ when: { route: "kiwi" }, price: { type: "PER_CALL", amount: { value: 0.0012, currency: "USD" } } },
											{ when: { route: "chameleon" }, price: { type: "PER_CALL", amount: { value: 0.0011, currency: "USD" } } },
											{ when: { route: "giraffe" }, price: { type: "PER_CALL", amount: { value: 0.0012, currency: "USD" } } },
										],
									}
								: { type: "PER_CALL", amount: { value: body.provider === "litescrape" ? 0.00015 : 0.007, currency: "USD" } },
				});
			runs.push(body);
			if (body.provider === "anyapi") return response({ output: anyapi[body.endpoint] ?? { found: false, data: null, reason: "not_found" } });
			if (body.provider === "tinyfish") return response({ output: tinyfish });
			if (body.provider === "dataforseo") return response({ output: questions });
			if (body.endpoint === "/google/maps-menu") return response({ output: menu });
			if (body.endpoint === "/google/maps-photo-list") return response({ output: ownerPhotos });
			if (body.provider === "litescrape")
				return response({
					output:
						maps === "unique"
							? { place_results: placeResults }
							: {
									local_results: [
										{ ...placeResults, place_id: "ChIJbranch000001", title: "Um + 1 Homem Centro" },
										{ ...placeResults, place_id: "ChIJbranch000002", title: "Um + 1 Homem Shopping" },
									],
								},
				});
			if (body.provider === "apify")
				return response({
					output:
						instagram === "not_found"
							? [{ username: "ummaisumhomem", error: "not_found", errorDescription: "Profile does not exist" }]
							: [
									{
										username: "ummaisumhomem",
										fullName: "Um + 1 Homem",
										biography: "Modernidade e segurança no vestir. Nosso WhatsApp:",
										businessCategoryName: "Men's clothing store",
										externalUrls: bioLinks.map((url) => ({ url })),
										profilePicUrlHD: profilePhoto,
										latestPosts: [
											{
												shortCode: "Dfmg62XEkVQ",
												ownerUsername: "ummaisumhomem",
												caption: "Camisa polo, R$ 189,90. Parcelamos em 3x.",
												timestamp: "2026-11-11T13:30:44.000Z",
												displayUrl: "https://scontent.cdninstagram.com/v/polo.jpg",
											},
											...extraPosts,
										],
									},
								],
				});
			return response({ output: { results: exa } });
		},
	});
	return { client, runs };
}

test("onboarding pipeline: Maps place → Instagram from the listing → site from the bio, seeded to the model", async () => {
	const { client, runs } = pipelineMonid();
	const events: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: [
			jsonStep({
				nome: "Um + 1 Homem",
				identidadeConfirmada: true,
				observacoes: "",
				dados: [
					{ tipo: "PAGAMENTO", valor: "Parcelamento em até 3x (post de 11/11/2026).", fonteUrl: "https://www.instagram.com/p/Dfmg62XEkVQ/" },
					{ tipo: "POLITICAS", valor: "Trocas em até 30 dias com etiqueta.", fonteUrl: "https://ummaisum.com.br/" },
					{ tipo: "POLITICAS", valor: "Inventado.", fonteUrl: "https://inventada.example.com/" },
				],
				catalogo: [
					{
						nome: "Camisa polo",
						descricao: null,
						categoria: "Camisas",
						preco: 189.9,
						moeda: "BRL",
						imagemUrl: "https://scontent.cdninstagram.com/v/polo.jpg",
						fonteUrl: "https://www.instagram.com/p/Dfmg62XEkVQ/",
					},
				],
			}),
		],
	});
	const result = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ model, monid: client, onProgress: (e) => events.push(`${e.etapa}:${e.status}`) },
	);
	// One Maps search already resolved the whole place: no detail lookup, no second search. Without
	// a vision model, highlights and owner photos are not bought; the menu check is.
	assert.deepEqual(runs.map((run) => `${run.provider} ${run.endpoint}`).sort(), [
		"apify /apify/instagram-profile-scraper",
		"dataforseo /google-business/questions",
		"exa /contents",
		"litescrape /google/maps",
		"litescrape /google/maps-menu",
	]);
	assert.equal(runs[0].input.queryParams.location, "Ituiutaba, Brasil");
	assert.deepEqual(runs.find((run) => run.provider === "exa")!.input.body.urls, ["https://ummaisum.com.br/"]);
	assert.deepEqual(events, [
		"GOOGLE_MAPS:INICIADA",
		"GOOGLE_MAPS:CONCLUIDA",
		"INSTAGRAM:INICIADA",
		"INSTAGRAM:CONCLUIDA",
		"SITE:INICIADA",
		"SITE:CONCLUIDA",
		"DETALHES:INICIADA",
		"DETALHES:IGNORADA",
		"ANALISE:INICIADA",
		"ANALISE:CONCLUIDA",
	]);
	// The model starts from the collected sources instead of buying them again.
	const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
	assert.match(prompt, /place_id:ChIJs9fEizkxopQRvBSfksvPxJM/);
	assert.match(prompt, /Trocas em até 30 dias/);

	const perfil = result.perfil!;
	assert.equal(perfil.nome?.valor, "Um + 1 Homem");
	assert.equal(perfil.nichoSugerido, "Moda");
	assert.equal(perfil.whatsapp?.valor, "5534996865184");
	assert.equal(perfil.whatsapp?.fonteUrl, "https://www.instagram.com/ummaisumhomem/");
	assert.equal(perfil.instagram?.valor, "ummaisumhomem");
	assert.equal(perfil.site?.valor, "https://ummaisum.com.br/");
	assert.equal(perfil.logoUrl?.valor, profilePhoto);
	assert.equal(perfil.horarios?.fonteUrl, mapsUrl);
	assert.equal(perfil.googlePlaceId, PLACE_ID);
	assert.deepEqual(perfil.avaliacao?.valor, { nota: 5, total: 461 });

	assert.deepEqual(
		result.conhecimentoBlocos.map((block) => block.titulo),
		["Sobre a empresa", "Horários e endereço", "Contato e canais", "Pagamento e entrega", "Políticas"],
	);
	const hours = result.conhecimentoBlocos.find((block) => block.titulo === "Horários e endereço")!;
	assert.match(hours.conteudo, /Segunda: 8h30 às 18h\. Sábado: 8h30 às 14h\. Domingo: fechado\./);
	assert.deepEqual(hours.fontes, [mapsUrl]);
	assert.doesNotMatch(JSON.stringify(result), /Inventado|Avaliador Real|Fulano/);
	assert.equal(result.catalogo[0].categoria, "Camisas");
	assert.equal(result.uso.analiseConcluida, true);
});

test("collect-only research needs no model or AI Gateway and still returns profile and blocks", async () => {
	const previous = process.env.AI_GATEWAY_API_KEY;
	delete process.env.AI_GATEWAY_API_KEY;
	try {
		const { client } = pipelineMonid();
		const events: string[] = [];
		const result = await researchOrganization(
			{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
			{ analise: false, monid: client, onProgress: (e) => events.push(`${e.etapa}:${e.status}`) },
		);
		assert.equal(events.at(-1), "ANALISE:IGNORADA");
		assert.equal(result.identidadeConfirmada, true);
		assert.equal(result.perfil?.telefone?.valor, "(34) 3268-2829");
		assert.ok(result.conhecimentoBlocos.length >= 3);
		assert.equal(result.uso.modelo, null);
		assert.equal(result.uso.analiseConcluida, false);
	} finally {
		if (previous !== undefined) process.env.AI_GATEWAY_API_KEY = previous;
	}
});

test("a failed analysis keeps the Maps profile; a missing Instagram profile is a gap, not a source", async () => {
	const { client } = pipelineMonid({ instagram: "not_found" });
	const model = new MockLanguageModelV4({
		doGenerate: async () => {
			throw new Error("overloaded: secret request body");
		},
	});
	const result = await researchOrganization({ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } }, { model, monid: client });
	assert.equal(result.identidadeConfirmada, true);
	assert.equal(result.perfil?.instagram, null);
	assert.equal(result.perfil?.endereco?.valor, "R. Vinte e Dois, 811 - Centro, Ituiutaba - MG, 38300-076");
	assert.equal(result.uso.analiseConcluida, false);
	assert.match(result.observacoes, /@ummaisumhomem não pôde ser lido/);
	assert.match(result.observacoes, /análise automática não terminou/);
	assert.doesNotMatch(JSON.stringify(result), /secret request body/);
});

test("candidates: two branches in the same city are listed for the person, none preselected", async () => {
	const { client } = pipelineMonid({ maps: "branches" });
	const found = await findOrganizationCandidates({ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } }, { monid: client });
	assert.equal(found.sugeridoId, null);
	assert.deepEqual(
		found.candidatos.map((c) => c.googlePlaceId),
		["ChIJbranch000001", "ChIJbranch000002"],
	);
	assert.equal(found.candidatos[0].nome, "Um + 1 Homem Centro");
	assert.doesNotMatch(JSON.stringify(found), /Avaliador Real/);
});

test("a chosen place id is looked up directly and confirms identity", async () => {
	const { client, runs } = pipelineMonid();
	const result = await researchOrganization(
		{ nome: "Um + 1", localizacao: { cidade: "Ituiutaba", pais: "Brasil" }, googlePlaceId: PLACE_ID, aspectos: ["SOBRE"] },
		{ analise: false, monid: client },
	);
	assert.equal(runs[0].input.queryParams.place_id, PLACE_ID);
	assert.equal(result.perfil?.googlePlaceId, PLACE_ID);
});

test("onCollected receives the profile and blocks before the model runs", async () => {
	const { client } = pipelineMonid();
	const order: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: async () => {
			order.push("model");
			return jsonStep({ nome: "Um + 1 Homem", identidadeConfirmada: true, observacoes: "", dados: [], catalogo: [] });
		},
	});
	let collected: Awaited<ReturnType<typeof researchOrganization>> | null = null;
	const result = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{
			model,
			monid: client,
			onCollected: (value) => {
				order.push("collected");
				collected = value;
			},
		},
	);
	assert.equal(order[0], "collected");
	assert.equal(collected!.uso.analiseConcluida, false);
	assert.equal(collected!.uso.modelo, null);
	assert.equal(collected!.perfil?.googlePlaceId, PLACE_ID);
	assert.ok(collected!.conhecimentoBlocos.length >= 3);
	assert.equal(result.uso.analiseConcluida, true);
});

// ---------------------------------------------------------------------------
// Cardápio do Google Maps, destaques do Instagram e leitura de imagens
// ---------------------------------------------------------------------------

const menuLink = "https://livemenu.app/menu/abc123";
const mapsMenu = {
	place: { title: "Um + 1 Homem", place_id: PLACE_ID },
	user_reviews: { summary: [{ username: "Avaliador Real", snippet: "Fui atendido pelo Fulano" }] },
	menu: {
		title: "Cardápio Um + 1",
		link: menuLink,
		source: "Abrasel",
		updated_at: "2026-11-23T10:26:41Z",
		highlights: [{ title: "Pastel de Carne", thumbnail: "https://lh3.googleusercontent.com/grass-cs/pastel=w640" }],
		sections: [
			{
				title: "Entradas",
				items: [
					{ title: "Pastel De Carne", description: "10 unidades", price: "R$32.00", extracted_price: 32, currency: "BRL" },
					{
						title: "Couvert",
						description: "Berinjela grelhada com lâminas de alho, queijo do dia, alho confit, cebol...",
						extracted_price: 69,
						currency: "BRL",
					},
					{ title: "Prato do dia", price: "Consulte" },
				],
			},
			{
				title: "Ao forno",
				items: [
					{ title: "Bacalhau Desfiado", description: "400 gramas. Preparado com batatas...", extracted_price: 225, currency: "BRL" },
					{ title: "Bacalhau Desfiado", description: "200 gramas. Preparado com batatas...", extracted_price: 142, currency: "BRL" },
				],
			},
			{ title: "Camisas", items: [{ title: "Camisa Polo", extracted_price: 150, currency: "BRL" }] },
		],
	},
};
const jpeg = async () => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), mimeType: "image/jpeg" });
const textStep = (text: string) => ({
	content: [{ type: "text" as const, text }],
	finishReason: { unified: "stop" as const, raw: "stop" },
	usage,
	warnings: [],
});

test("Google Maps menu: items become catalog (BRL prices, sections, photos); reviews never enter; model items win by name", async () => {
	const { client, runs } = pipelineMonid({ menu: mapsMenu });
	const events: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: [
			jsonStep({
				nome: "Um + 1 Homem",
				identidadeConfirmada: true,
				observacoes: "",
				dados: [],
				catalogo: [
					{
						nome: "Camisa polo",
						descricao: null,
						categoria: "Camisas",
						preco: 189.9,
						moeda: "BRL",
						imagemUrl: null,
						fonteUrl: "https://www.instagram.com/p/Dfmg62XEkVQ/",
					},
				],
			}),
		],
	});
	const result = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ model, monid: client, visionModel: null, onProgress: (e) => events.push(`${e.etapa}:${e.status}:${e.detalhe ?? ""}`) },
	);
	const menuRun = runs.find((run) => run.endpoint === "/google/maps-menu")!;
	assert.equal(menuRun.input.queryParams.place_id, PLACE_ID);
	assert.equal(menuRun.input.queryParams.hl, "pt-BR");
	assert.ok(events.includes("DETALHES:CONCLUIDA:6 itens do cardápio"), events.join("\n"));
	// The model reads the menu as a source, already priced and grouped.
	assert.match(JSON.stringify(model.doGenerateCalls[0].prompt), /Pastel De Carne — R\$ 32,00: 10 unidades/);

	assert.deepEqual(
		result.catalogo.map((item) => item.nome),
		["Camisa polo", "Pastel De Carne", "Couvert", "Prato do dia", "Bacalhau Desfiado (400 gramas)", "Bacalhau Desfiado (200 gramas)"],
	);
	assert.equal(result.catalogo[0].preco, 189.9, "the model's sourced item wins over the menu's duplicate");
	const [, pastel, couvert, dish] = result.catalogo;
	assert.deepEqual(
		{ preco: pastel.preco, moeda: pastel.moeda, categoria: pastel.categoria, fonteUrl: pastel.fonteUrl },
		// The source is the place's menu on Maps (stable for the cache); the menu's own link travels in the text.
		{ preco: 32, moeda: "BRL", categoria: "Entradas", fonteUrl: `${mapsUrl}#cardapio` },
	);
	assert.equal(pastel.imagemUrl, "https://lh3.googleusercontent.com/grass-cs/pastel=w640");
	assert.equal(couvert.descricao, "Berinjela grelhada com lâminas de alho, queijo do dia, alho confit", "a cut word is dropped, not kept");
	assert.deepEqual([dish.preco, dish.moeda], [null, null], "no price without a published currency");
	const menuSource = result.fontes.find((f) => f.url === `${mapsUrl}#cardapio`)!;
	assert.equal(menuSource.tipoFonte, "GOOGLE_MAPS_CARDAPIO");
	assert.equal(menuSource.publicadoEm, "2026-11-23T10:26:41Z");
	assert.doesNotMatch(JSON.stringify(result), /Avaliador Real|Fulano/);
});

test("menu items arrive with the collect (no model) and only when CATALOGO was requested", async () => {
	const collected = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ analise: false, monid: pipelineMonid({ menu: mapsMenu }).client, visionModel: null },
	);
	assert.equal(collected.catalogo.length, 6, "size variants with the same name are kept as distinct items");
	const withoutCatalog = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" }, aspectos: ["SOBRE", "PAGAMENTO"] },
		{ analise: false, monid: pipelineMonid({ menu: mapsMenu }).client, visionModel: null },
	);
	assert.equal(withoutCatalog.catalogo.length, 0);
});

test("useful Instagram highlights are read by the vision model; image pages without text are not sources", async () => {
	const highlightUrl = "https://www.instagram.com/stories/highlights/222/";
	const ownerPhotosUrl = `${mapsUrl}#fotos-da-empresa`;
	const { client, runs } = pipelineMonid({
		anyapi: {
			"/instagram.user_highlights": {
				found: true,
				data: {
					highlights: [
						{ id: "111", title: "Clientes", ownerHandle: "ummaisumhomem" },
						{ id: "222", title: "Formas de pag.", ownerHandle: "ummaisumhomem" },
						{ id: "333", title: "Cardápio", ownerHandle: "outra_loja" },
					],
				},
			},
			"/instagram.highlight_detail": {
				found: true,
				data: {
					id: "222",
					ownerHandle: "ummaisumhomem",
					title: "Formas de pag.",
					items: [
						{ image: "https://scontent.cdninstagram.com/v/pag-1.jpg", createdUtc: 1794062414, mediaType: 1 },
						{ image: "https://scontent.cdninstagram.com/v/pag-2.jpg", createdUtc: 1794062500, mediaType: 2 },
						{ image: "http://inseguro.example.com/pag-3.jpg", createdUtc: 1794062600 },
					],
				},
			},
		},
		ownerPhotos: {
			photos: [
				{ type: "photo", image: "https://lh3.googleusercontent.com/gps-cs-s/foto-1=s0" },
				{ type: "video", image: "x" },
			],
		},
	});
	const downloads: string[] = [];
	const visionModel = new MockLanguageModelV4({
		doGenerate: async (call) =>
			textStep(JSON.stringify(call.prompt).includes("Formas de pag.") ? "Pix, cartão de crédito em até 3x e dinheiro." : "SEM_TEXTO"),
	});
	const model = new MockLanguageModelV4({
		doGenerate: [
			jsonStep({
				nome: "Um + 1 Homem",
				identidadeConfirmada: true,
				observacoes: "",
				dados: [
					{ tipo: "PAGAMENTO", valor: "Aceita Pix, cartão de crédito em até 3x e dinheiro.", fonteUrl: highlightUrl },
					{ tipo: "ENTREGA", valor: "Entrega grátis.", fonteUrl: ownerPhotosUrl },
				],
				catalogo: [],
			}),
		],
	});
	const events: string[] = [];
	const result = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{
			model,
			monid: client,
			visionModel,
			downloadImage: async (url) => {
				downloads.push(url);
				return jpeg();
			},
			onProgress: (e) => events.push(`${e.etapa}:${e.status}:${e.detalhe ?? ""}`),
		},
	);
	// Only the useful highlight of this business is opened, and the owner's photos (no structured menu).
	const list = runs.find((run) => run.endpoint === "/instagram.user_highlights")!;
	assert.deepEqual(list.input.body, { handle: "ummaisumhomem", route: "kiwi" });
	assert.deepEqual(
		runs.filter((run) => run.endpoint === "/instagram.highlight_detail").map((run) => run.input.body),
		[{ id: "222", route: "chameleon" }],
	);
	assert.equal(runs.find((run) => run.endpoint === "/google/maps-photo-list")!.input.queryParams.category, "by_owner");
	assert.deepEqual(downloads.sort(), [
		"https://lh3.googleusercontent.com/gps-cs-s/foto-1=s0",
		"https://scontent.cdninstagram.com/v/pag-1.jpg",
		"https://scontent.cdninstagram.com/v/pag-2.jpg",
	]);
	assert.ok(events.includes("DETALHES:CONCLUIDA:1 destaque lido"), events.join("\n"));
	// The transcription reaches the analysis as a citable source.
	assert.match(JSON.stringify(model.doGenerateCalls[0].prompt), /INSTAGRAM_DESTAQUE.*Pix, cartão de crédito em até 3x/);
	const payment = result.conhecimentoBlocos.find((block) => block.titulo === "Pagamento e entrega")!;
	assert.match(payment.conteudo, /Pix/);
	assert.doesNotMatch(payment.conteudo, /Entrega grátis/, "photos without text are not a source to cite");
	const source = result.fontes.find((f) => f.url === highlightUrl)!;
	assert.equal(source.tipoFonte, "INSTAGRAM_DESTAQUE");
	assert.equal(source.publicadoEm, new Date(1794062500 * 1000).toISOString());
	assert.equal(result.uso.visaoModelo, visionModel.modelId);
	assert.equal(result.uso.visaoImagens, 3);
});

test("without a vision model no highlight or photo is bought", async () => {
	const { client, runs } = pipelineMonid({
		anyapi: { "/instagram.user_highlights": { found: true, data: { highlights: [{ id: "222", title: "Cardápio" }] } } },
	});
	await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ analise: false, monid: client, visionModel: null },
	);
	assert.equal(runs.filter((run) => run.provider === "anyapi" || run.endpoint === "/google/maps-photo-list").length, 0);
});

test("image reading caps the images, isolates failures and ignores pages without commercial text", async () => {
	const page = (url: string, images: number): TResearchPage => ({
		url,
		titulo: url,
		texto: "",
		imagemUrl: null,
		imagens: Array.from({ length: images }, (_, i) => `${url}${i}.jpg`),
		links: [],
		tipoFonte: "INSTAGRAM_DESTAQUE",
	});
	const pages = [page("https://a.example.com/", 3), page("https://b.example.com/", 3), page("https://c.example.com/", 1)];
	const sent: number[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: async (call) => {
			const prompt = JSON.stringify(call.prompt);
			const files = (call.prompt[0].content as Array<{ type: string }>).filter((part) => part.type === "file").length;
			sent.push(files);
			if (prompt.includes("b.example.com")) throw new Error("overloaded");
			return textStep(prompt.includes("a.example.com") ? "Pizza calabresa R$ 45,00" : "SEM_TEXTO");
		},
	});
	const result = await readResearchImages({ pages, model, signal: AbortSignal.timeout(5000), maxImages: 4, download: jpeg });
	assert.deepEqual(sent.sort(), [1, 3], "4 images in total: 3 for the first page, 1 for the second, none for the third");
	assert.equal(result.paginasLidas, 1);
	assert.equal(result.falhou, true);
	assert.equal(pages[0].texto, "Pizza calabresa R$ 45,00");
	assert.equal(pages[1].texto, "");
	assert.equal(pages[2].texto, "");
});

test("only highlights whose titles carry service information are worth reading", () => {
	for (const title of ["Cardápio", "MENU 🍕", "Formas de pag.", "Delivery", "Horários", "Dúvidas", "Agendamentos", "Promoções"])
		assert.equal(isUsefulHighlight(title), true, title);
	for (const title of ["Clientes", "Bastidores", "Equipe", "Feedbacks", "2024"]) assert.equal(isUsefulHighlight(title), false, title);
});

// ---------------------------------------------------------------------------
// Agregadores de links, reels e perguntas de clientes
// ---------------------------------------------------------------------------

const hub = "https://linktr.ee/ummaisumhomem";
const hubPipeline = (links: string[]) =>
	pipelineMonid({
		bioLinks: [hub],
		exa: [{ url: hub, title: "ummaisumhomem | Linktree", text: "Um + 1 Homem", extras: {} }],
		tinyfish: { results: [{ url: hub, title: "ummaisumhomem | Linktree", text: "Atendimento pelo WhatsApp", links }] },
	});

test("link hubs read without links are opened in a browser; their own and footer links are dropped", async () => {
	const { client, runs } = hubPipeline([
		"https://wa.me/5534996865184",
		"https://ummaisum.com.br/",
		"https://linktr.ee/outra_pessoa",
		"https://linktr.ee/s/pricing",
	]);
	const result = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ analise: false, monid: client, visionModel: null },
	);
	const render = runs.find((run) => run.provider === "tinyfish")!;
	assert.deepEqual(render.input.body, { urls: [hub], links: true, format: "markdown", per_url_timeout_ms: 15000 });
	assert.equal(result.perfil?.whatsapp?.valor, "5534996865184");
	assert.equal(result.perfil?.whatsapp?.fonteUrl, hub);
	assert.equal(result.perfil?.site?.valor, "https://ummaisum.com.br/");
});

test("a page with two different WhatsApp numbers (one per branch) does not fill the WhatsApp", async () => {
	const { client } = hubPipeline(["https://wa.me/5534996865184", "https://wa.me/5534991111111"]);
	const result = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ analise: false, monid: client, visionModel: null },
	);
	assert.equal(result.perfil?.whatsapp, null);
	assert.equal(result.perfil?.telefoneCelular, false);
});

test("the latest reels are transcribed into their own post; customer questions reach the model, without authors", async () => {
	const reel = {
		shortCode: "Reel1",
		ownerUsername: "ummaisumhomem",
		type: "Video",
		productType: "clips",
		caption: "Novidade na loja",
		timestamp: "2026-11-20T10:00:00.000Z",
		displayUrl: "https://scontent.cdninstagram.com/v/reel.jpg",
	};
	const { client, runs } = pipelineMonid({
		extraPosts: [reel],
		anyapi: {
			"/instagram.media_transcript": { found: true, data: { transcripts: [{ text: "Fazemos ajustes de terno em até dois dias." }] } },
		},
		questions: [
			{
				feature_id: "0x0:0x9c2d1b0c4b0b14bc",
				items: [
					{ question_text: "Vocês fazem ajuste de terno?", profile_name: "Cliente Curioso", items: [{ answer_text: "Sim!", profile_name: "Dono" }] },
					{ question_text: "Ótimo atendimento do vendedor Carlos" },
				],
				items_without_answers: [{ question_text: "Aceitam cartão ? Por favor, responda." }, { question_text: "vocês fazem ajuste de terno?" }],
			},
		],
	});
	const events: string[] = [];
	const model = new MockLanguageModelV4({
		doGenerate: [jsonStep({ nome: "Um + 1 Homem", identidadeConfirmada: true, observacoes: "", dados: [], catalogo: [] })],
	});
	const result = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ model, monid: client, visionModel: null, onProgress: (e) => events.push(`${e.etapa}:${e.status}:${e.detalhe ?? ""}`) },
	);
	assert.deepEqual(runs.find((run) => run.endpoint === "/instagram.media_transcript")!.input.body, {
		url: "https://www.instagram.com/p/Reel1/",
		route: "giraffe",
	});
	const ask = runs.find((run) => run.provider === "dataforseo")!.input.body;
	assert.equal(ask.location_coordinate, "-18.9700000,-49.4600000,1000");
	assert.equal(ask.keyword, `place_id:${PLACE_ID}`, "by place id: by name Google may answer for another branch");
	assert.equal(ask.language_code, "pt");
	assert.ok(events.includes("DETALHES:CONCLUIDA:1 vídeo transcrito · 2 perguntas de clientes"), events.join("\n"));
	const prompt = JSON.stringify(model.doGenerateCalls[0].prompt);
	assert.match(prompt, /Fala do vídeo: Fazemos ajustes de terno em até dois dias/);
	assert.deepEqual(result.perguntasClientes, ["Vocês fazem ajuste de terno?", "Aceitam cartão?"]);
	assert.match(prompt, /perguntasDeClientes.*Aceitam cartão\?/);
	assert.doesNotMatch(JSON.stringify(result) + prompt, /Cliente Curioso|Carlos|Dono/);
});

test("questions from another Google place are ignored", async () => {
	const { client } = pipelineMonid({ questions: [{ feature_id: "0x0:0xffff", items: [{ question_text: "Abrem domingo?" }] }] });
	const result = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ analise: false, monid: client, visionModel: null },
	);
	assert.deepEqual(result.perguntasClientes, []);
});

test("only real, short customer questions survive: no reviews, contacts or staff names", () => {
	assert.deepEqual(
		customerQuestions([
			"O Coco Bambu do Lago Sul tem brinquedoteca?",
			"Alguma promoção pra aniversariante ?",
			"Que tipo de comida está disponível aqui? Por favor, veja o cardápio.",
			"Tem wasp pra tira dúvidas",
			"A comida é ótima! A Vista é linda! Porém o atendimento é péssimo!",
			"Adorei o atendimento,fui atendido por um garçom que chama Reinaldo super gente boa",
			"Qual o telefone? Liga no 34 99886-5184",
			"Vocês entregam no 34 99886-5184?",
			"Vocês têm site em www.loja.com.br?",
			"Acho linda a escultura de metal que fica na entrada do restaurante !!! Gostaria de saber o nome do artista?",
			"o coco bambu do lago sul tem brinquedoteca?",
			42,
		]),
		[
			"O Coco Bambu do Lago Sul tem brinquedoteca?",
			"Alguma promoção pra aniversariante?",
			"Que tipo de comida está disponível aqui?",
			"Tem wasp pra tira dúvidas",
			// The question is kept; what came after it (the number) is cut off.
			"Qual o telefone?",
		],
	);
});

test("the analysis reply is cleaned, not rejected: bad facts, unknown types and extra items are dropped", async () => {
	const { client } = pipelineMonid();
	const model = new MockLanguageModelV4({
		doGenerate: [
			jsonStep({
				nome: null,
				identidadeConfirmada: true,
				dados: [
					{ tipo: "PAGAMENTO", valor: "Parcelamos em 3x.", fonteUrl: "https://ummaisum.com.br/" },
					{ tipo: "INVENTADO", valor: "x", fonteUrl: "https://ummaisum.com.br/" },
					{ tipo: "POLITICAS", valor: "", fonteUrl: "https://ummaisum.com.br/" },
					{ tipo: "POLITICAS", valor: "Trocas em 30 dias.", fonteUrl: "nao-e-url" },
				],
				catalogo: Array.from({ length: 30 }, (_, i) => ({ nome: `Camisa ${i}`, fonteUrl: "https://ummaisum.com.br/", preco: 10, moeda: "brl" })),
			}),
		],
	});
	const result = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ model, monid: client, visionModel: null },
	);
	assert.equal(result.uso.analiseConcluida, true);
	assert.deepEqual(
		result.dados.map((fact) => fact.tipo),
		["PAGAMENTO"],
	);
	assert.equal(result.catalogo.length, 20);
	assert.equal(result.catalogo[0].moeda, "BRL");
	assert.equal(result.nome, "Um + 1 Homem");
});

test("a research cached before customer questions existed reads back in the current shape", async () => {
	const { client } = pipelineMonid();
	const fresh = await researchOrganization(
		{ nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" } },
		{ analise: false, monid: client, visionModel: null },
	);
	const { perguntasClientes: _gone, ...old } = fresh;
	assert.deepEqual(normalizeStoredResearch(old).perguntasClientes, []);
});

test("a second research with the same lookups pays nothing for the place, menu, questions, reels, link pages and readings", async () => {
	const lookups = memoryLookupStore();
	const reel = {
		shortCode: "Reel1",
		ownerUsername: "ummaisumhomem",
		type: "Video",
		caption: "Novidade",
		timestamp: "2026-11-20T10:00:00.000Z",
		displayUrl: "https://scontent.cdninstagram.com/v/reel.jpg",
	};
	const fixture = () =>
		pipelineMonid({
			menu: mapsMenu,
			extraPosts: [reel],
			bioLinks: [hub],
			exa: [{ url: hub, title: "ummaisumhomem | Linktree", text: "Um + 1 Homem", extras: {} }],
			tinyfish: { results: [{ url: hub, text: "Links", links: ["https://wa.me/5534996865184"] }] },
			questions: [{ feature_id: "0x0:0x9c2d1b0c4b0b14bc", items: [{ question_text: "Vocês fazem ajuste de terno?" }] }],
			lookups,
			anyapi: {
				"/instagram.media_transcript": { found: true, data: { transcripts: [{ text: "Fazemos ajustes em dois dias." }] } },
				"/instagram.user_highlights": { found: true, data: { highlights: [{ id: "222", title: "Pagamento", ownerHandle: "ummaisumhomem" }] } },
				"/instagram.highlight_detail": {
					found: true,
					data: { ownerHandle: "ummaisumhomem", items: [{ image: "https://scontent.cdninstagram.com/v/pag.jpg", createdUtc: 1794062414 }] },
				},
			},
		});
	const run = async () => {
		const { client, runs } = fixture();
		const model = new MockLanguageModelV4({ doGenerate: async () => textStep("Aceitamos Pix.") });
		const input = { nome: "Um + 1 Homem", localizacao: { cidade: "Ituiutaba", pais: "Brasil" }, googlePlaceId: PLACE_ID };
		const result = await researchOrganization(input, { analise: false, monid: client, visionModel: model, downloadImage: jpeg, lookups });
		return { runs, result, visionCalls: model.doGenerateCalls.length };
	};
	const first = await run();
	assert.ok(first.runs.some((r) => r.endpoint === "/google/maps-menu"));
	assert.ok(first.visionCalls > 0);
	const second = await run();
	const paidAgain = second.runs.map((r) => r.endpoint);
	// The Instagram profile, the site read and the highlight list/detail are not cached; the rest is.
	for (const endpoint of ["/google/maps", "/google/maps-menu", "/google-business/questions", "/fetch", "/instagram.media_transcript"])
		assert.equal(paidAgain.includes(endpoint), false, endpoint);
	assert.equal(second.visionCalls, 0, "the highlight reading comes from the cache");
	assert.equal(second.result.catalogo.length, first.result.catalogo.length);
	assert.deepEqual(second.result.perguntasClientes, ["Vocês fazem ajuste de terno?"]);
	assert.equal(second.result.perfil?.whatsapp?.valor, "5534996865184");
	assert.ok(second.result.uso.custoFerramentasEstimadoUsd < first.result.uso.custoFerramentasEstimadoUsd);
});
