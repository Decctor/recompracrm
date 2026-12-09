import { createHash } from "node:crypto";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { uploadPublicAsset } from "@/lib/files-storage/public-assets";
import { extractBrandColors } from "@/lib/onboarding/research/logo-colors";
import { getBusinessResearch, latestResearchResult } from "@/lib/onboarding/research/research-cache";
import { downloadResearchImage } from "@/lib/onboarding/research/research-media";
import { assertRateLimit } from "@/lib/rate-limit";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

// ============================================================================
// INPUT SCHEMA
// ============================================================================

const CreateResearchLogoInputSchema = z.object({
	researchId: z
		.string({ required_error: "Pesquisa não informada.", invalid_type_error: "Tipo inválido para a pesquisa." })
		.min(1, "Pesquisa não informada.")
		.max(255, "Pesquisa inválida."),
});
export type TCreateResearchLogoInput = z.infer<typeof CreateResearchLogoInputSchema>;

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

// ============================================================================
// SERVICE
// ============================================================================

/**
 * Copia o logo encontrado pela pesquisa para o Storage (as URLs do Instagram expiram) e tira dele a
 * cor da marca. A URL vem da linha da pesquisa, nunca do cliente: o servidor só baixa o que a
 * própria pesquisa achou. O caminho leva o hash dos bytes: o mesmo logo não duplica, e um logo novo
 * na pesquisa nunca troca o de quem já usou o anterior.
 */
async function createResearchLogo({ input }: { input: TCreateResearchLogoInput }) {
	const row = await getBusinessResearch(input.researchId);
	if (!row) throw new createHttpError.NotFound("Pesquisa da empresa não encontrada.");
	const result = latestResearchResult(row);
	const source = result?.identidadeConfirmada ? result.perfil?.logoUrl?.valor : null;
	if (!source) throw new createHttpError.NotFound("A pesquisa não encontrou um logo para esta empresa.");

	const image = await downloadResearchImage(source);
	if (!image) throw createHttpError(502, "Não foi possível copiar o logo agora. Você pode enviar o arquivo.", { expose: true });
	const hash = createHash("sha256").update(image.bytes).digest("hex").slice(0, 16);
	const { publicUrl } = await uploadPublicAsset({
		storagePath: `onboarding/research-logos/${row.id}/${hash}.${EXTENSIONS[image.mimeType] ?? "png"}`,
		body: Buffer.from(image.bytes),
		contentType: image.mimeType,
		errorLabel: "logo",
	});
	const cores = await extractBrandColors(image.bytes);
	return { data: { logoUrl: publicUrl, cores }, message: "Logo copiado com sucesso." };
}
export type TCreateResearchLogoOutput = Awaited<ReturnType<typeof createResearchLogo>>;

// ============================================================================
// ROUTE HANDLER
// ============================================================================

async function createResearchLogoRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	const input = CreateResearchLogoInputSchema.parse(await request.json());
	await assertRateLimit({ key: `onboarding-research-logo:${session.user.id}`, limit: 20, windowMs: 60 * 60_000, message: "Muitas cópias de logo seguidas." });
	return NextResponse.json(await createResearchLogo({ input }));
}

export const POST = appApiHandler({ POST: createResearchLogoRoute });
