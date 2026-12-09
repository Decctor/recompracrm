import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db as defaultDb, type DB } from "@/services/drizzle";
import { researchedBusinesses, type TResearchedBusinessEntity } from "@/services/drizzle/schema";
import { OrganizationResearchInputSchema, type TOrganizationResearchInput, type TResearchOrganizationInput } from "@/schemas/organization-research";
import {
	normalizeStoredResearch,
	RESEARCH_PIPELINE_VERSION,
	researchOrganization,
	type TResearchOrganizationOutput,
	type TResearchProgressEvent,
} from "./research-organization";
import { normalizeText } from "./research-places";
import { dbLookupStore, type TLookupStore } from "@/lib/lookups";
import { gatewayAvailable, gatewayModelIfAvailable } from "@/lib/ai/providers/gateway-model";
import type { TResearchNiche } from "./niche";
import { classifyNicheWithModel, type TNicheClues } from "./niche-model";

/*
 * Cache compartilhado da pesquisa de empresas (`researched_businesses`). Uma linha por empresa,
 * lida pelo onboarding, pela prospecção e pelas atualizações. Quem pede uma pesquisa recebe a linha
 * na hora: o que já se sabe aparece enquanto a execução (se houver) roda em segundo plano.
 */

/** A coleta (Maps, Instagram, site) vence em 30 dias; a análise, em 90. */
export const RESEARCH_COLLECT_TTL_MS = 30 * 86_400_000;
export const RESEARCH_ANALYSIS_TTL_MS = 90 * 86_400_000;
/** A pesquisa se limita a 240 s (`RESEARCH_TIME_LIMIT_MS`); a concessão cobre isso e libera uma execução que morreu. */
export const RESEARCH_LEASE_MS = 5 * 60_000;
/** Uma análise que não terminou só é tentada de novo depois deste intervalo (não a cada visita). */
export const RESEARCH_ANALYSIS_RETRY_MS = 60 * 60_000;
/**
 * A jornada CRM usa só a coleta (perfil, links, cardápio): a análise com modelo e a leitura de
 * imagens servem à base de conhecimento do agente de atendimento, que ainda não está no onboarding.
 * Ligar aqui (com o AI Gateway disponível) faz as pesquisas pedirem a análise.
 */
const RESEARCH_ANALYSIS_ENABLED = false;
export const researchAnalysisAvailable = () => RESEARCH_ANALYSIS_ENABLED && gatewayAvailable();
/** Mensagens que `researchOrganization` lança de propósito (as demais viram uma mensagem neutra). */
const KNOWN_RESEARCH_ERRORS = ["Pesquisa não configurada", "A pesquisa foi cancelada", "Não foi possível concluir a pesquisa"];

const keyPart = (value: string) =>
	normalizeText(value)
		.replace(/[^a-z\d]+/g, " ")
		.trim();

/** Identidade da empresa, da mais forte para a mais fraca. */
export function businessResearchKey(input: TOrganizationResearchInput) {
	if (input.googlePlaceId) return `google:${input.googlePlaceId}`;
	if (input.instagram) return `instagram:${input.instagram}`;
	if (input.site) return `site:${new URL(input.site).hostname.replace(/^www\./, "")}`;
	// O CNPJ é do estabelecimento (filial tem o seu): nomes escritos de jeitos diferentes viram uma linha só.
	if (input.cnpj) return `cnpj:${input.cnpj}`;
	return `nome:${keyPart(input.nome)}|${keyPart(input.localizacao.cidade)}|${keyPart(input.localizacao.pais)}`;
}

type TFreshnessRow = Pick<TResearchedBusinessEntity, "status" | "coletadoEm" | "analisadoEm" | "bloqueadoAte" | "dataAtualizacao"> & {
	versaoPipeline?: number;
};

/**
 * O que a linha tem de utilizável agora e se precisa de uma execução nova. Coleta vencida pede uma
 * volta inteira (é barata). Análise ausente ou vencida pede outra volta só quando há modelo, e no
 * máximo uma vez por `RESEARCH_ANALYSIS_RETRY_MS` (uma análise que falha não roda a cada visita).
 */
export function businessResearchFreshness(row: TFreshnessRow, now: Date, { analysis = researchAnalysisAvailable() }: { analysis?: boolean } = {}) {
	const running = !!row.bloqueadoAte && row.bloqueadoAte > now;
	const collectFresh = !!row.coletadoEm && now.getTime() - row.coletadoEm.getTime() < RESEARCH_COLLECT_TTL_MS;
	const analysisFresh = !!row.analisadoEm && now.getTime() - row.analisadoEm.getTime() < RESEARCH_ANALYSIS_TTL_MS;
	const retryDue = now.getTime() - row.dataAtualizacao.getTime() >= RESEARCH_ANALYSIS_RETRY_MS;
	const analysisDue = analysis && !analysisFresh && retryDue;
	// Uma pesquisa de um pipeline anterior não tem as fontes novas: pede outra volta.
	const outdated = (row.versaoPipeline ?? 0) < RESEARCH_PIPELINE_VERSION;
	return { running, collectFresh, analysisFresh, outdated, needsRun: !running && (!collectFresh || analysisDue || outdated) };
}

/** O resultado mais recente: a coleta de uma volta nova vale mais que uma análise antiga. */
export function latestResearchResult(row: Pick<TResearchedBusinessEntity, "coleta" | "coletadoEm" | "analise" | "analisadoEm">) {
	const stored =
		row.analise && (!row.coletadoEm || !row.analisadoEm || row.analisadoEm >= row.coletadoEm) ? row.analise : (row.coleta ?? row.analise ?? null);
	// Linhas antigas não têm os campos novos: o resultado sai sempre no formato atual.
	return stored ? normalizeStoredResearch(stored) : null;
}

/** O que as rotas devolvem: sem a entrada crua nem a concessão. */
export function businessResearchView(row: TResearchedBusinessEntity, now = new Date()) {
	const freshness = businessResearchFreshness(row, now);
	const resultado = latestResearchResult(row);
	return {
		id: row.id,
		nome: row.nome,
		cidade: row.cidade,
		pais: row.pais,
		googlePlaceId: row.googlePlaceId,
		instagram: row.instagram,
		nichoSugerido: row.nichoSugerido,
		nichoOrigem: row.nichoOrigem,
		status: row.status,
		/** Execução em andamento (a tela continua consultando). */
		emAndamento: freshness.running,
		etapas: row.etapas,
		resultado,
		analiseConcluida: resultado?.uso.analiseConcluida ?? false,
		coletadoEm: row.coletadoEm?.toISOString() ?? null,
		analisadoEm: row.analisadoEm?.toISOString() ?? null,
		erro: row.erro,
	};
}
export type TBusinessResearchView = ReturnType<typeof businessResearchView>;

async function findByIdentity(db: DB, key: string, input: TOrganizationResearchInput) {
	const [row] = await db
		.select()
		.from(researchedBusinesses)
		.where(
			or(
				eq(researchedBusinesses.chave, key),
				...(input.googlePlaceId ? [eq(researchedBusinesses.googlePlaceId, input.googlePlaceId)] : []),
				...(input.instagram ? [eq(researchedBusinesses.instagram, input.instagram)] : []),
			),
		)
		// A chave exata primeiro; depois o lugar do Google (identidade mais forte que o @).
		.orderBy(sql`(${researchedBusinesses.chave} = ${key}) desc`, sql`(${researchedBusinesses.googlePlaceId} is null)`)
		.limit(1);
	return row ?? null;
}

/**
 * Devolve a linha da empresa e, quando ela precisa de uma execução nova e ninguém está rodando,
 * fica com a concessão (`iniciar: true`): quem chamou executa `runBusinessResearch` em seguida.
 * `force` refaz mesmo com dados frescos (ainda respeitando uma execução em andamento).
 */
export async function requestBusinessResearch(
	rawInput: TResearchOrganizationInput,
	{ db = defaultDb, now = new Date(), force = false, analysis }: { db?: DB; now?: Date; force?: boolean; analysis?: boolean } = {},
) {
	const input = OrganizationResearchInputSchema.parse(rawInput);
	const key = businessResearchKey(input);
	const lease = new Date(now.getTime() + RESEARCH_LEASE_MS);
	let row = await findByIdentity(db, key, input);
	if (!row) {
		const [created] = await db
			.insert(researchedBusinesses)
			.values({
				chave: key,
				googlePlaceId: input.googlePlaceId,
				instagram: input.instagram,
				nome: input.nome,
				cidade: input.localizacao.cidade,
				pais: input.localizacao.pais,
				status: "COLETANDO",
				entrada: input,
				bloqueadoAte: lease,
				versaoPipeline: RESEARCH_PIPELINE_VERSION,
				dataInsercao: now,
				dataAtualizacao: now,
			})
			.onConflictDoNothing()
			.returning();
		if (created) return { negocio: created, iniciar: true };
		// Outra requisição criou a mesma empresa ao mesmo tempo.
		row = await findByIdentity(db, key, input);
		if (!row) throw new Error("Não foi possível registrar a pesquisa da empresa.");
	}
	const freshness = businessResearchFreshness(row, now, { analysis });
	if (freshness.running || (!force && !freshness.needsRun)) return { negocio: row, iniciar: false };
	const [claimed] = await db
		.update(researchedBusinesses)
		// A versão é gravada ao começar: uma execução que falha não vira tentativa a cada visita.
		.set({
			status: "COLETANDO",
			entrada: input,
			etapas: [],
			erro: null,
			bloqueadoAte: lease,
			versaoPipeline: RESEARCH_PIPELINE_VERSION,
			dataAtualizacao: now,
		})
		.where(and(eq(researchedBusinesses.id, row.id), or(isNull(researchedBusinesses.bloqueadoAte), lt(researchedBusinesses.bloqueadoAte, now))))
		.returning();
	return claimed ? { negocio: claimed, iniciar: true } : { negocio: row, iniciar: false };
}

type TRunDeps = {
	db?: DB;
	/** Seam de teste; em produção, `researchOrganization` com credenciais do servidor. */
	research?: typeof researchOrganization;
	/** Cache de dados públicos; padrão: o banco. `null` desliga. */
	lookups?: TLookupStore | null;
	now?: () => Date;
	/** Padrão: com análise quando o AI Gateway está disponível; sem ela, só a coleta (nunca falha por isso). */
	analise?: boolean;
	/**
	 * Nicho pelo modelo quando as categorias não decidiram. Padrão: `classifyNicheWithModel` pelo AI
	 * Gateway (`ONBOARDING_RESEARCH_NICHE_MODEL`); `null` desliga.
	 */
	classifyNiche?: ((clues: TNicheClues) => Promise<TResearchNiche | null>) | null;
};

/** Pistas para o modelo: só o que a própria empresa publicou (categorias, descrição, bio). */
function nicheClues(result: TResearchOrganizationOutput): TNicheClues | null {
	const perfil = result.perfil;
	if (!perfil) return null;
	return {
		nome: perfil.nome?.valor ?? result.nome,
		categorias: perfil.categoria ? [perfil.categoria.valor] : [],
		descricao: perfil.descricao?.valor ?? null,
	};
}

function defaultNicheClassifier() {
	const model = gatewayModelIfAvailable(process.env.ONBOARDING_RESEARCH_NICHE_MODEL || "google/gemini-2.5-flash-lite");
	return model ? (clues: TNicheClues) => classifyNicheWithModel(clues, { model }) : null;
}

/**
 * Quando nenhuma regra decidiu o nicho, um modelo pequeno escolhe entre os da lista (uma vez por
 * empresa: a linha guarda a escolha). Nunca lança; sem modelo ou sem certeza, fica `null`.
 */
async function resolveNicheWithModel(db: DB, id: string, result: TResearchOrganizationOutput, deps: TRunDeps) {
	const classify = deps.classifyNiche === undefined ? defaultNicheClassifier() : deps.classifyNiche;
	const clues = nicheClues(result);
	if (!classify || !clues || result.perfil?.nichoSugerido) return;
	const [row] = await db.select({ nichoSugerido: researchedBusinesses.nichoSugerido }).from(researchedBusinesses).where(eq(researchedBusinesses.id, id));
	if (!row || row.nichoSugerido) return;
	const nicho = await classify(clues).catch(() => null);
	if (nicho) await db.update(researchedBusinesses).set({ nichoSugerido: nicho, nichoOrigem: "MODELO" }).where(eq(researchedBusinesses.id, id));
}

/** O lugar achado pela pesquisa vira identidade da linha, se nenhuma outra linha já o tiver. */
async function adoptIdentity(db: DB, id: string, result: TResearchOrganizationOutput) {
	const placeId = result.perfil?.googlePlaceId;
	const handle = result.perfil?.instagram?.valor;
	const set: Partial<TResearchedBusinessEntity> = {};
	if (result.perfil?.nichoSugerido) {
		set.nichoSugerido = result.perfil.nichoSugerido;
		set.nichoOrigem = "CATEGORIA";
	}
	if (result.perfil?.nome) set.nome = result.perfil.nome.valor;
	if (handle) set.instagram = handle;
	if (Object.keys(set).length) await db.update(researchedBusinesses).set(set).where(eq(researchedBusinesses.id, id));
	if (placeId)
		await db
			.update(researchedBusinesses)
			.set({ googlePlaceId: placeId })
			.where(
				and(
					eq(researchedBusinesses.id, id),
					isNull(researchedBusinesses.googlePlaceId),
					sql`not exists (select 1 from ${researchedBusinesses} other where other.google_place_id = ${placeId})`,
				),
			);
}

/**
 * Executa a pesquisa de uma linha cuja concessão foi obtida por `requestBusinessResearch`.
 * Grava cada evento de progresso, a coleta assim que termina e o resultado final. Nunca lança:
 * falhas viram `FALHOU` com mensagem neutra, preservando a coleta anterior.
 */
export async function runBusinessResearch(id: string, deps: TRunDeps = {}) {
	const db = deps.db ?? defaultDb;
	const research = deps.research ?? researchOrganization;
	const clock = deps.now ?? (() => new Date());
	const [row] = await db.select().from(researchedBusinesses).where(eq(researchedBusinesses.id, id));
	if (!row) return;
	// Os eventos chegam por callback síncrono; a fila mantém a ordem das gravações.
	let writes = Promise.resolve();
	const enqueue = (task: () => Promise<unknown>) => {
		writes = writes.then(task).then(
			() => undefined,
			() => undefined,
		);
		return writes;
	};
	const appendEvent = (event: TResearchProgressEvent) =>
		enqueue(() =>
			db
				.update(researchedBusinesses)
				.set({
					etapas: sql`${researchedBusinesses.etapas} || ${JSON.stringify([event])}::jsonb`,
					dataAtualizacao: clock(),
					...(event.etapa === "ANALISE" && event.status === "INICIADA" ? { status: "ANALISANDO" as const } : {}),
				})
				.where(eq(researchedBusinesses.id, id)),
		);
	try {
		const result = await research(row.entrada, {
			analise: deps.analise ?? researchAnalysisAvailable(),
			// Imagens só são lidas para a análise; sem ela, nem são compradas.
			...((deps.analise ?? researchAnalysisAvailable()) ? {} : { visionModel: null }),
			// Lugar, cardápio, perguntas, links e falas já tratados são reaproveitados entre pesquisas.
			lookups: deps.lookups === undefined ? dbLookupStore(db) : deps.lookups,
			onProgress: (event) => void appendEvent(event),
			onCollected: (collected) =>
				enqueue(async () => {
					await db
						.update(researchedBusinesses)
						.set({ coleta: collected, coletadoEm: clock(), status: "COLETADO", dataAtualizacao: clock() })
						.where(eq(researchedBusinesses.id, id));
					await adoptIdentity(db, id, collected);
				}),
		});
		await writes;
		const analysed = result.uso.analiseConcluida;
		await db
			.update(researchedBusinesses)
			.set({
				...(analysed ? { analise: result, analisadoEm: clock() } : { coleta: result, coletadoEm: clock() }),
				status: analysed ? "ANALISADO" : "COLETADO",
				uso: result.uso,
				// Com modelo e sem análise concluída: a análise falhou (a coleta continua valendo).
				erro: !analysed && result.uso.modelo ? "A análise automática não terminou; o perfil veio direto das fontes." : null,
				bloqueadoAte: null,
				dataAtualizacao: clock(),
			})
			.where(eq(researchedBusinesses.id, id));
		await adoptIdentity(db, id, result);
		await resolveNicheWithModel(db, id, result, deps).catch(() => undefined);
	} catch (error) {
		await writes;
		// Só mensagens conhecidas da pesquisa: qualquer outra pode carregar o corpo de uma requisição.
		const message =
			error instanceof Error && KNOWN_RESEARCH_ERRORS.some((prefix) => error.message.startsWith(prefix))
				? error.message
				: "Não foi possível concluir a pesquisa da empresa.";
		await db
			.update(researchedBusinesses)
			.set({ status: "FALHOU", erro: message.slice(0, 500), bloqueadoAte: null, dataAtualizacao: clock() })
			.where(eq(researchedBusinesses.id, id))
			.catch(() => undefined);
	}
}

export async function getBusinessResearch(id: string, { db = defaultDb }: { db?: DB } = {}) {
	const [row] = await db.select().from(researchedBusinesses).where(eq(researchedBusinesses.id, id));
	return row ?? null;
}
