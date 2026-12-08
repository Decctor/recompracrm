import { normalizeLinkCode } from "@/lib/links/codes";
import { buildPublicLinkUrl } from "@/lib/links/registry";
import { getOrCreateLink } from "@/lib/links/service";
import { SellerRankingLinkDestinationSchema } from "@/schemas/links";
import { db } from "@/services/drizzle";
import {
	SELLER_RANKING_LINK_GRACE_DAYS,
	isSellerRankingLinkAvailable,
	isSellerRankingPasswordUsable,
	resolveSellerRankingLinkAvailableUntil,
} from "./ranking-access";

/**
 * O link do ranking de um vendedor numa competição: sempre o mesmo código para (competição,
 * vendedor), por todas as mensagens da competição. É um link de leitura de baixo risco (o vendedor
 * vê o que a competição já mostra para ele, com o anonimato aplicado), por isso usa o primitivo de
 * links (lib/links/README.md) e não um token com hash.
 */
export async function getSellerRankingLink({
	organizacaoId,
	competicaoId,
	vendedorId,
	origin,
}: {
	organizacaoId: string;
	competicaoId: string;
	vendedorId: string;
	origin: string;
}) {
	const link = await getOrCreateLink({
		organizacaoId,
		destino: { tipo: "RANKING_VENDEDOR", competicaoId, vendedorId },
		chaveReuso: `${competicaoId}:${vendedorId}`,
		contexto: { origem: "MENSAGEM_WHATSAPP", referencias: { competicaoId } },
	});
	return { codigo: link.codigo, url: buildPublicLinkUrl({ codigo: link.codigo, origin }) };
}

/** A página pública se autoriza pelo código: link revogado ou vencido fecha a página. */
export async function resolveSellerRankingLinkCode(code: string) {
	const normalizedCode = normalizeLinkCode(code);
	if (!normalizedCode) return null;
	const link = await db.query.links.findFirst({
		where: (fields, { eq }) => eq(fields.codigo, normalizedCode),
		columns: { id: true, organizacaoId: true, destino: true, dataExpiracao: true, dataRevogacao: true },
	});
	if (!link || !link.organizacaoId || link.dataRevogacao) return null;
	if (link.dataExpiracao && link.dataExpiracao <= new Date()) return null;
	const destination = SellerRankingLinkDestinationSchema.safeParse(link.destino);
	if (!destination.success) return null;
	return { linkId: link.id, organizacaoId: link.organizacaoId, competicaoId: destination.data.competicaoId, vendedorId: destination.data.vendedorId };
}

export type TSellerRankingAccessContext = Awaited<ReturnType<typeof loadSellerRankingAccessContext>>;

/**
 * Tudo o que a página do ranking e a liberação por senha conferem antes de qualquer coisa: o link
 * vale, o vendedor está ativo e a competição está no ar e dentro da validade do link (fim + 30
 * dias). As duas pontas leem daqui, para não haver um caminho que libera o que o outro fecha.
 */
export async function loadSellerRankingAccessContext({ code, now = new Date() }: { code: string; now?: Date }) {
	const link = await resolveSellerRankingLinkCode(code);
	if (!link) return { ok: false as const, message: "Este link não é válido ou não está mais disponível." };

	const [seller, competition, organization] = await Promise.all([
		db.query.sellers.findFirst({
			where: (fields, { and, eq }) => and(eq(fields.id, link.vendedorId), eq(fields.organizacaoId, link.organizacaoId)),
			columns: { id: true, ativo: true, senhaOperador: true },
		}),
		db.query.sellerCompetitions.findFirst({
			where: (fields, { and, eq }) => and(eq(fields.id, link.competicaoId), eq(fields.organizacaoId, link.organizacaoId)),
		}),
		db.query.organizations.findFirst({
			where: (fields, { eq }) => eq(fields.id, link.organizacaoId),
			columns: { nome: true, logoUrl: true, corPrimaria: true },
		}),
	]);
	// Vendedor desligado perde a visão da equipe, mesmo com o link antigo no celular.
	if (!seller?.ativo || !organization) return { ok: false as const, message: "Este link não está mais disponível." };
	if (!competition?.dataPublicacao || competition.dataCancelamento) return { ok: false as const, message: "Esta competição não está mais disponível." };
	if (!isSellerRankingLinkAvailable({ competition, now }))
		return {
			ok: false as const,
			message: `Este link venceu: o ranking fica aberto até ${SELLER_RANKING_LINK_GRACE_DAYS} dias depois do fim da competição. Para ver resultados antigos, fale com seu gestor.`,
		};
	// Antes da senha: com a senha padrão ou curta, qualquer um que tenha o link entraria.
	if (!isSellerRankingPasswordUsable(seller.senhaOperador))
		return {
			ok: false as const,
			message: "Sua senha de operador precisa ser trocada antes de abrir o ranking. Peça ao seu gestor para gerar uma nova senha no seu cadastro e depois abra este link de novo.",
		};

	return {
		ok: true as const,
		link,
		seller,
		competition,
		organization,
		availableUntil: resolveSellerRankingLinkAvailableUntil(competition),
	};
}
