import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { resolveGoalPermissions } from "@/lib/permissions/goals";
import { buildSampleStandingRows, SAMPLE_VIEWER_ID } from "@/lib/seller-competitions/preview";
import { renderSellerRankingHeaderPng } from "@/lib/seller-competitions/ranking-header";
import { buildStandingsView } from "@/lib/seller-competitions/visibility";
import { SellerCompetitionIdentityDisplayEnum, SellerCompetitionValueDisplayEnum } from "@/schemas/enums";
import { SellerCompetitionCriterionSchema, SellerCompetitionPrizeSchema } from "@/schemas/seller-competitions";
import { db } from "@/services/drizzle";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/**
 * A imagem do ranking no WhatsApp com as regras que o gestor ainda está escrevendo, nas cores da
 * loja e com um time de exemplo. Mesmo desenho do envio (`renderSellerRankingHeaderPng`), vista
 * por um vendedor: o anonimato aparece como vai aparecer. As regras vêm como JSON na query para a
 * resposta ser uma imagem que um `<img>` carrega direto.
 */
const GetSellerCompetitionRankingPreviewInputSchema = z.object({
	titulo: z.string({ invalid_type_error: "Tipo inválido para o título." }).trim().max(120, "Título longo demais.").catch(""),
	rotulo: z.string({ invalid_type_error: "Tipo inválido para o período." }).trim().max(60, "Período longo demais.").catch(""),
	tipo: z.enum(["PARCIAL", "RESULTADO"], { invalid_type_error: "Tipo inválido para o tipo da imagem." }).catch("PARCIAL"),
	exibicaoIdentidade: SellerCompetitionIdentityDisplayEnum,
	exibicaoValores: SellerCompetitionValueDisplayEnum,
	criterios: z.array(SellerCompetitionCriterionSchema).max(10, "Critérios demais."),
	// Regras em edição: cada prêmio é validado sozinho, e um ainda incompleto só fica de fora da prévia.
	premiacoes: z.array(z.record(z.unknown()), { invalid_type_error: "Tipo inválido para os prêmios." }).max(20, "Prêmios demais."),
});
export type TGetSellerCompetitionRankingPreviewInput = z.infer<typeof GetSellerCompetitionRankingPreviewInputSchema>;

async function getSellerCompetitionRankingPreview({ input, session }: { input: TGetSellerCompetitionRankingPreviewInput; session: TAuthUserSession }) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const organization = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, organizacaoId),
		columns: { nome: true, logoUrl: true, corPrimaria: true, corSecundaria: true, corSecundariaForeground: true },
	});
	if (!organization) throw new createHttpError.NotFound("Organização não encontrada.");

	const prizes = input.premiacoes.flatMap((prize) => {
		const descricao = typeof prize.descricao === "string" && prize.descricao.trim() ? prize.descricao : "Prêmio";
		const parsed = SellerCompetitionPrizeSchema.safeParse({ ...prize, descricao });
		return parsed.success ? [parsed.data] : [];
	});
	const rows = buildSampleStandingRows({ criteria: input.criterios, prizes });
	const view = buildStandingsView({
		rows,
		viewer: { tipo: "VENDEDOR", vendedorId: SAMPLE_VIEWER_ID },
		exibicaoIdentidade: input.exibicaoIdentidade,
		exibicaoValores: input.exibicaoValores,
	});
	return renderSellerRankingHeaderPng({
		organizationName: organization.nome,
		organizationLogoUrl: organization.logoUrl,
		organizationPrimaryColor: organization.corPrimaria,
		organizationSecondaryColor: organization.corSecundaria,
		organizationSecondaryForeground: organization.corSecundariaForeground,
		competitionTitle: input.titulo || "Sua competição",
		periodLabel: input.rotulo || "Rodada de exemplo",
		kind: input.tipo,
		rows: view,
	});
}

async function getSellerCompetitionRankingPreviewRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	const permissions = resolveGoalPermissions(session.membership?.permissoes);
	if (!permissions.criar && !permissions.editar) throw new createHttpError.Forbidden("Você não possui permissão para editar competições.");

	const raw = request.nextUrl.searchParams.get("regras");
	let parsedJson: unknown;
	try {
		parsedJson = JSON.parse(raw ?? "");
	} catch {
		throw new createHttpError.BadRequest("Regras da prévia inválidas.");
	}
	const input = GetSellerCompetitionRankingPreviewInputSchema.parse(parsedJson);
	const png = await getSellerCompetitionRankingPreview({ input, session });
	return new NextResponse(new Uint8Array(png), {
		status: 200,
		headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=300" },
	});
}

export const GET = appApiHandler({ GET: getSellerCompetitionRankingPreviewRoute });
