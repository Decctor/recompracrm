import { normalizeLinkCode } from "@/lib/links/codes";
import { buildPublicLinkUrl } from "@/lib/links/registry";
import { getOrCreateLink } from "@/lib/links/service";
import { SellerRankingLinkDestinationSchema } from "@/schemas/links";
import { db } from "@/services/drizzle";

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
