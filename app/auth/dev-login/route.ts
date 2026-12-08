import { appApiHandler } from "@/lib/app-api";
import { setSetSessionCookie, validateSession } from "@/lib/authentication/session";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

/**
 * Só em desenvolvimento: transforma um token de sessão em cookie de sessão.
 *
 * A rota não concede nada sozinha. O token precisa JÁ ser uma sessão válida no banco, criada por
 * `npm run dev:login` (que exige as credenciais do banco), então ela só poupa o navegador — ou o
 * agente que o dirige — de gravar um cookie httpOnly à mão. Fora do `next dev` e fora de localhost
 * ela não existe: 404 antes de ler qualquer coisa.
 *
 * Mesma rota e mesmos parâmetros da branch `feat/local-dev-environment`, que restringe ainda mais
 * (banco local); ao mergear, fica a guarda dela.
 */
const DevLoginInputSchema = z.object({
	token: z.string({ required_error: "Token não informado.", invalid_type_error: "Tipo inválido para token." }).min(1, "Token não informado."),
	next: z
		.string({ invalid_type_error: "Tipo inválido para destino." })
		.optional()
		.nullable()
		// Só caminhos da mesma origem.
		.transform((value) => (value && /^\/(?![/\\])/.test(value) ? value : "/dashboard")),
});
export type TDevLoginInput = z.infer<typeof DevLoginInputSchema>;

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function notFound() {
	return new NextResponse(null, { status: 404 });
}

async function devLoginRoute(request: NextRequest) {
	if (process.env.NODE_ENV !== "development") return notFound();
	if (!LOCAL_HOSTNAMES.has(request.nextUrl.hostname)) return notFound();

	const parsed = DevLoginInputSchema.safeParse({
		token: request.nextUrl.searchParams.get("token"),
		next: request.nextUrl.searchParams.get("next"),
	});
	if (!parsed.success) return notFound();

	const session = await validateSession(parsed.data.token);
	if (!session) return notFound();

	await setSetSessionCookie({ token: parsed.data.token, expiresAt: session.session.dataExpiracao });
	return NextResponse.redirect(new URL(parsed.data.next, request.nextUrl.origin));
}

export const GET = appApiHandler({ GET: devLoginRoute });
