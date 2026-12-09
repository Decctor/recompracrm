import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { businessResearchView, getBusinessResearch, requestBusinessResearch, runBusinessResearch } from "@/lib/onboarding/research/research-cache";
import { assertRateLimit } from "@/lib/rate-limit";
import { OrganizationResearchInputSchema } from "@/schemas/organization-research";
import createHttpError from "http-errors";
import { after, type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

// A pesquisa roda em `after()`, dentro da vida desta função: até 240 s (`RESEARCH_TIME_LIMIT_MS`), com folga.
export const maxDuration = 300;

// ============================================================================
// INPUT SCHEMAS
// ============================================================================

const GetBusinessResearchInputSchema = z.object({
	id: z
		.string({ required_error: "Pesquisa não informada.", invalid_type_error: "Tipo inválido para a pesquisa." })
		.min(1, "Pesquisa não informada.")
		.max(255, "Pesquisa inválida."),
});
export type TGetBusinessResearchInput = z.infer<typeof GetBusinessResearchInputSchema>;

const StartBusinessResearchInputSchema = z.object({
	research: OrganizationResearchInputSchema.omit({ aspectos: true }),
	/** Refazer mesmo com dados frescos. Só administradores da plataforma. */
	force: z.boolean({ invalid_type_error: "Tipo inválido para refazer." }).optional().default(false),
});
export type TStartBusinessResearchInput = z.input<typeof StartBusinessResearchInputSchema>;

// ============================================================================
// SERVICES
// ============================================================================

/** Estado da pesquisa (a tela consulta enquanto `emAndamento`). Dados públicos da empresa. */
async function getBusinessResearchState({ input }: { input: TGetBusinessResearchInput }) {
	const row = await getBusinessResearch(input.id);
	if (!row) throw new createHttpError.NotFound("Pesquisa da empresa não encontrada.");
	return { data: businessResearchView(row), message: "Pesquisa consultada com sucesso." };
}
export type TGetBusinessResearchOutput = Awaited<ReturnType<typeof getBusinessResearchState>>;

/** Começa (ou reaproveita) a pesquisa da empresa. Duas pessoas pela mesma empresa = uma execução. */
async function startBusinessResearch({ input, isAdmin }: { input: z.infer<typeof StartBusinessResearchInputSchema>; isAdmin: boolean }) {
	if (input.force && !isAdmin) throw new createHttpError.Forbidden("Somente administradores podem refazer uma pesquisa.");
	const { negocio, iniciar } = await requestBusinessResearch(input.research, { force: input.force });
	if (iniciar) after(() => runBusinessResearch(negocio.id));
	return {
		data: { ...businessResearchView(negocio), iniciada: iniciar },
		message: iniciar ? "Pesquisa iniciada." : "Pesquisa encontrada.",
	};
}
export type TStartBusinessResearchOutput = Awaited<ReturnType<typeof startBusinessResearch>>;

// ============================================================================
// ROUTE HANDLERS
// ============================================================================

async function getBusinessResearchRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	const input = GetBusinessResearchInputSchema.parse({ id: request.nextUrl.searchParams.get("id") });
	return NextResponse.json(await getBusinessResearchState({ input }));
}

async function startBusinessResearchRoute(request: NextRequest) {
	// Sem organização: a pesquisa começa quando a pessoa escolhe o card, antes de criá-la.
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	const input = StartBusinessResearchInputSchema.parse(await request.json());
	// Reaproveitar uma pesquisa não custa nada, mas uma nova sim: 20 pedidos por hora por pessoa.
	await assertRateLimit({ key: `onboarding-research:${session.user.id}`, limit: 20, windowMs: 60 * 60_000, message: "Muitas pesquisas seguidas." });
	return NextResponse.json(await startBusinessResearch({ input, isAdmin: session.user.admin }), { status: 202 });
}

export const GET = appApiHandler({ GET: getBusinessResearchRoute });
export const POST = appApiHandler({ POST: startBusinessResearchRoute });
