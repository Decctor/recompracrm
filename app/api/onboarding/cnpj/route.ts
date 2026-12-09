import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { lookupCnpj, normalizeCnpj } from "@/lib/onboarding/research/cnpj";
import { assertRateLimit } from "@/lib/rate-limit";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

// ============================================================================
// INPUT SCHEMA
// ============================================================================

const GetCnpjCompanyInputSchema = z.object({
	cnpj: z
		.string({ required_error: "CNPJ não informado.", invalid_type_error: "Tipo inválido para CNPJ." })
		.transform((value) => normalizeCnpj(value))
		.refine((value): value is string => value !== null, "CNPJ inválido. Confira os 14 dígitos."),
});
export type TGetCnpjCompanyInput = z.input<typeof GetCnpjCompanyInputSchema>;

// ============================================================================
// SERVICE
// ============================================================================

/**
 * Cadastro da Receita para a etapa Empresa (sem sócios nem capital social). O que ele sugere — nome,
 * endereço, segmento pela CNAE — sai de `buildOnboardingSetupProposal`, junto com a pesquisa.
 */
async function getCnpjCompany({ input }: { input: z.infer<typeof GetCnpjCompanyInputSchema> }) {
	const { empresa } = await lookupCnpj(input.cnpj);
	return {
		data: { empresa },
		message: empresa ? "Empresa encontrada na Receita Federal." : "CNPJ não encontrado na Receita Federal.",
	};
}
export type TGetCnpjCompanyOutput = Awaited<ReturnType<typeof getCnpjCompany>>;

// ============================================================================
// ROUTE HANDLER
// ============================================================================

async function getCnpjCompanyRoute(request: NextRequest) {
	// Sem organização: o CNPJ entra na etapa Empresa, antes de criá-la.
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	// Dígitos verificadores errados são recusados aqui, antes de contar ou pagar qualquer consulta.
	const input = GetCnpjCompanyInputSchema.parse({ cnpj: request.nextUrl.searchParams.get("cnpj") });
	// A BrasilAPI é grátis, mas a reserva (Strale) custa US$ 0,054 por consulta nova: 20 por hora por pessoa sobra.
	await assertRateLimit({ key: `onboarding-cnpj:${session.user.id}`, limit: 20, windowMs: 60 * 60_000, message: "Muitas consultas de CNPJ seguidas." });
	try {
		return NextResponse.json(await getCnpjCompany({ input }));
	} catch (error) {
		// 5xx do http-errors não expõe a mensagem: sem `expose`, a tela receberia "Oops, algo deu errado!".
		throw createHttpError(502, error instanceof Error ? error.message : "Não foi possível consultar a Receita Federal agora.", { expose: true });
	}
}

export const GET = appApiHandler({ GET: getCnpjCompanyRoute });
