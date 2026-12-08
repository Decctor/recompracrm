import { LinkDestinationSchema, type TLinkContext, type TLinkDestination } from "@/schemas/links";
import { db } from "@/services/drizzle";
import { links, type TLinkEntity } from "@/services/drizzle/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import { generateLinkCode, normalizeLinkCode } from "./codes";
import { buildLinkTargetUrl } from "./registry";

const MAX_CODE_ATTEMPTS = 4;

type TCreateLinkParams = {
	organizacaoId: string | null;
	destino: TLinkDestination;
	chaveReuso?: string | null;
	contexto?: TLinkContext | null;
	dataExpiracao?: Date | null;
	autorId?: string | null;
};

/**
 * Cria um link com código novo. Fora de transação de propósito: uma colisão de código (rara) ou
 * de chave de reuso aborta a transação inteira no Postgres, e quem chama não deveria perder o
 * próprio trabalho por isso.
 */
export async function createLink(params: TCreateLinkParams): Promise<TLinkEntity> {
	const destino = LinkDestinationSchema.parse(params.destino);
	for (let attempt = 1; ; attempt++) {
		try {
			const [inserted] = await db
				.insert(links)
				.values({
					organizacaoId: params.organizacaoId,
					codigo: generateLinkCode(),
					tipo: destino.tipo,
					destino,
					chaveReuso: params.chaveReuso ?? null,
					contexto: params.contexto ?? null,
					dataExpiracao: params.dataExpiracao ?? null,
					autorId: params.autorId ?? null,
				})
				.returning();
			if (!inserted) throw new Error("Falha ao criar o link.");
			return inserted;
		} catch (error) {
			// Só a colisão de CÓDIGO justifica sortear de novo; a de chave sobe para getOrCreateLink.
			if (attempt < MAX_CODE_ATTEMPTS && isUniqueViolationOn(error, "idx_links_codigo")) continue;
			throw error;
		}
	}
}

/**
 * O link estável de (organização, tipo, chave): devolve o vivo se existir, senão cria. Um link
 * vencido é revogado no caminho, para a chave voltar a ficar livre. Duas chamadas simultâneas
 * para a mesma chave terminam com o mesmo código — a segunda perde a corrida no índice único e
 * relê o que a primeira gravou.
 */
export async function getOrCreateLink(params: TCreateLinkParams & { chaveReuso: string }): Promise<TLinkEntity> {
	const destino = LinkDestinationSchema.parse(params.destino);
	const existing = await findLiveLinkByKey({ organizacaoId: params.organizacaoId, tipo: destino.tipo, chaveReuso: params.chaveReuso });
	if (existing) {
		if (!existing.dataExpiracao || existing.dataExpiracao > new Date()) return existing;
		await revokeLink(existing.id);
	}
	try {
		return await createLink({ ...params, destino });
	} catch (error) {
		if (!isUniqueViolationOn(error, "idx_links_org_tipo_chave_ativo")) throw error;
		const winner = await findLiveLinkByKey({ organizacaoId: params.organizacaoId, tipo: destino.tipo, chaveReuso: params.chaveReuso });
		if (!winner) throw error;
		return winner;
	}
}

async function findLiveLinkByKey({ organizacaoId, tipo, chaveReuso }: { organizacaoId: string | null; tipo: string; chaveReuso: string }) {
	const rows = await db
		.select()
		.from(links)
		.where(
			and(
				organizacaoId ? eq(links.organizacaoId, organizacaoId) : isNull(links.organizacaoId),
				eq(links.tipo, tipo),
				eq(links.chaveReuso, chaveReuso),
				isNull(links.dataRevogacao),
			),
		)
		.limit(1);
	return rows[0] ?? null;
}

export async function revokeLink(linkId: string) {
	await db
		.update(links)
		.set({ dataRevogacao: new Date() })
		.where(and(eq(links.id, linkId), isNull(links.dataRevogacao)));
}

export type TLinkResolution =
	| { status: "OK"; url: string; link: Pick<TLinkEntity, "id" | "organizacaoId" | "tipo"> }
	| { status: "NAO_ENCONTRADO" }
	| { status: "INDISPONIVEL"; motivo: "REVOGADO" | "EXPIRADO" | "DESTINO_INVALIDO"; organizacaoId: string | null };

/** Resolve o código em URL. Não conta o acesso: quem redireciona chama `recordLinkAccess` depois. */
export async function resolveLink({ codigo, origin }: { codigo: string; origin: string }): Promise<TLinkResolution> {
	const normalizedCode = normalizeLinkCode(codigo);
	if (!normalizedCode) return { status: "NAO_ENCONTRADO" };

	const link = await db.query.links.findFirst({
		where: (fields, { eq: eqFilter }) => eqFilter(fields.codigo, normalizedCode),
		columns: { id: true, organizacaoId: true, tipo: true, destino: true, dataExpiracao: true, dataRevogacao: true },
	});
	if (!link) return { status: "NAO_ENCONTRADO" };
	if (link.dataRevogacao) return { status: "INDISPONIVEL", motivo: "REVOGADO", organizacaoId: link.organizacaoId };
	if (link.dataExpiracao && link.dataExpiracao <= new Date()) return { status: "INDISPONIVEL", motivo: "EXPIRADO", organizacaoId: link.organizacaoId };

	// O jsonb foi gravado por versões diferentes do app ao longo do tempo: valida antes de montar.
	const parsedDestination = LinkDestinationSchema.safeParse(link.destino);
	const url = parsedDestination.success ? buildLinkTargetUrl({ organizacaoId: link.organizacaoId, destino: parsedDestination.data, origin, codigo: normalizedCode }) : null;
	if (!url) return { status: "INDISPONIVEL", motivo: "DESTINO_INVALIDO", organizacaoId: link.organizacaoId };

	return { status: "OK", url, link: { id: link.id, organizacaoId: link.organizacaoId, tipo: link.tipo } };
}

export async function recordLinkAccess(linkId: string) {
	await db
		.update(links)
		.set({ acessos: sql`${links.acessos} + 1`, dataUltimoAcesso: new Date() })
		.where(eq(links.id, linkId));
}

/** 23505 em um índice específico. O drizzle embrulha o erro do driver em `cause`: lê a cadeia. */
function isUniqueViolationOn(error: unknown, constraintName: string): boolean {
	let current: unknown = error;
	for (let depth = 0; current && depth < 4; depth++) {
		const candidate = current as { code?: unknown; constraint_name?: unknown; constraint?: unknown; cause?: unknown };
		if (candidate.code === "23505") return candidate.constraint_name === constraintName || candidate.constraint === constraintName;
		current = candidate.cause;
	}
	return false;
}
