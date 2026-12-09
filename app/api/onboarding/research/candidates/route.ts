import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { findOrganizationCandidates } from "@/lib/onboarding/research/research-organization";
import { assertRateLimit } from "@/lib/rate-limit";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

// ============================================================================
// INPUT SCHEMA
// ============================================================================

const text = (label: string, max: number) =>
	z
		.string({ required_error: `${label} não informado.`, invalid_type_error: `Tipo inválido para ${label.toLowerCase()}.` })
		.trim()
		.min(1, `${label} não informado.`)
		.max(max, `${label} muito longo.`);

const GetOrganizationCandidatesInputSchema = z.object({
	nome: text("Nome da empresa", 200),
	cidade: text("Cidade", 120),
	pais: z
		.string({ invalid_type_error: "Tipo inválido para país." })
		.trim()
		.max(80, "País muito longo.")
		.optional()
		.nullable()
		.transform((value) => value || "Brasil"),
});
export type TGetOrganizationCandidatesInput = z.input<typeof GetOrganizationCandidatesInputSchema>;

// ============================================================================
// SERVICE
// ============================================================================

/** "É esta a sua empresa?": lugares do Google Maps com esse nome na cidade, sem modelo. */
async function getOrganizationCandidates({ input }: { input: z.infer<typeof GetOrganizationCandidatesInputSchema> }) {
	const found = await findOrganizationCandidates({ nome: input.nome, localizacao: { cidade: input.cidade, pais: input.pais } });
	return {
		data: { candidatos: found.candidatos, sugeridoId: found.sugeridoId },
		message: found.candidatos.length ? "Empresas encontradas." : "Nenhuma empresa encontrada no Google Maps.",
	};
}
export type TGetOrganizationCandidatesOutput = Awaited<ReturnType<typeof getOrganizationCandidates>>;

// ============================================================================
// ROUTE HANDLER
// ============================================================================

async function getOrganizationCandidatesRoute(request: NextRequest) {
	// Sem organização: a busca acontece na etapa Empresa, antes de criá-la.
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	const params = request.nextUrl.searchParams;
	const input = GetOrganizationCandidatesInputSchema.parse({ nome: params.get("nome"), cidade: params.get("cidade"), pais: params.get("pais") });
	// Cada busca é uma chamada paga ao Google Maps: 30 a cada 10 minutos por pessoa sobra para digitar.
	await assertRateLimit({ key: `onboarding-candidates:${session.user.id}`, limit: 30, windowMs: 10 * 60_000, message: "Muitas buscas seguidas." });
	try {
		return NextResponse.json(await getOrganizationCandidates({ input }));
	} catch (error) {
		// As mensagens da pesquisa já são neutras (nunca o erro do provedor).
		// 5xx do http-errors não expõe a mensagem: sem `expose`, a tela receberia "Oops, algo deu errado!".
		throw createHttpError(502, error instanceof Error ? error.message : "Não foi possível consultar o Google Maps agora.", { expose: true });
	}
}

export const GET = appApiHandler({ GET: getOrganizationCandidatesRoute });
