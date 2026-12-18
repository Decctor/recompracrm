import { recordLinkAccess, resolveLink } from "@/lib/links/service";
import { isMessageTemplateButtonExampleParameter } from "@/lib/message-templates/buttons/presets";
import { formatPhoneForInternalGateway } from "@/lib/whatsapp/utils";
import { db } from "@/services/drizzle";
import { clients } from "@/services/drizzle/schema";
import { waitUntil } from "@vercel/functions";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import z, { ZodError } from "zod";

// Formato legado (?type=…): templates já aprovados pela Meta têm essa URL gravada e não mudam sem
// nova aprovação. Links novos usam ?link=<codigo> (lib/links/README.md).
const LegacyRedirectInputSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("client-poi-profile"),
		orgId: z.string({
			required_error: "ID da organização não informado.",
			invalid_type_error: "Tipo não válido para o ID da organização.",
		}),
		clientId: z.string({
			required_error: "ID do cliente não informado.",
			invalid_type_error: "Tipo não válido para o ID do cliente.",
		}),
		interactionId: z
			.string({
				invalid_type_error: "Tipo não válido para o ID da interação.",
			})
			.optional()
			.nullable(),
	}),
	z.object({
		type: z.literal("client-whatsapp"),
		phone: z.string({
			required_error: "Telefone do cliente não informado.",
			invalid_type_error: "Tipo não válido para o telefone do cliente.",
		}),
	}),
]);

// 302, nunca 301: o navegador guarda o 301 para sempre e uma revogação deixaria de valer.
function temporaryRedirect(url: string | URL) {
	const response = NextResponse.redirect(url, 302);
	response.headers.set("Cache-Control", "no-store");
	return response;
}

async function resolveLinkRedirect(request: NextRequest, codigo: string) {
	const origin = request.nextUrl.origin;
	const resolution = await resolveLink({ codigo, origin });
	if (resolution.status === "OK") {
		// Redireciona primeiro; a contagem vai depois da resposta e nunca atrasa nem derruba o clique.
		waitUntil(recordLinkAccess(resolution.link.id).catch((error) => console.error("[REDIRECTS] Failed to record link access.", error)));
		return temporaryRedirect(resolution.url);
	}
	const unavailableUrl = new URL("/redirects/unavailable", origin);
	if (resolution.status === "INDISPONIVEL" && resolution.organizacaoId) unavailableUrl.searchParams.set("org", resolution.organizacaoId);
	return temporaryRedirect(unavailableUrl);
}

export async function GET(request: NextRequest) {
	const linkCode = request.nextUrl.searchParams.get("link");
	// O verificador de links da Meta abre o botão com o valor de exemplo do template: não há cliente
	// nem link por trás dele, e não vale um log de erro.
	if (isMessageTemplateButtonExampleParameter(linkCode ?? request.nextUrl.searchParams.get("clientId"))) {
		return temporaryRedirect(new URL("/redirects/unavailable", request.nextUrl.origin));
	}
	if (linkCode !== null) {
		try {
			return await resolveLinkRedirect(request, linkCode);
		} catch (error) {
			console.error("[REDIRECTS] Failed to resolve link.", error);
			return temporaryRedirect(new URL("/redirects/unavailable", request.nextUrl.origin));
		}
	}

	try {
		const input = LegacyRedirectInputSchema.parse({
			type: request.nextUrl.searchParams.get("type"),
			orgId: request.nextUrl.searchParams.get("orgId"),
			clientId: request.nextUrl.searchParams.get("clientId"),
			interactionId: request.nextUrl.searchParams.get("interactionId"),
			phone: request.nextUrl.searchParams.get("phone"),
		});

		if (input.type === "client-poi-profile") {
			const client = await db
				.select({ id: clients.id })
				.from(clients)
				.where(and(eq(clients.id, input.clientId), eq(clients.organizacaoId, input.orgId)))
				.limit(1);

			if (!client[0]) throw new createHttpError.NotFound("Cliente não encontrado.");

			const targetUrl = new URL(`/point-of-interaction/${input.orgId}/client-profile/${input.clientId}?mode=mobile`, request.nextUrl.origin);
			return NextResponse.redirect(targetUrl);
		}

		const phone = formatPhoneForInternalGateway(input.phone);
		if (!/^55\d{10,11}$/.test(phone)) throw new createHttpError.BadRequest("Telefone do cliente inválido.");
		return NextResponse.redirect(`https://wa.me/${phone}`);
	} catch (error) {
		// Cliente excluído ou parâmetro faltando é esperado em links antigos; erro de verdade é o resto.
		const expected = error instanceof ZodError || (createHttpError.isHttpError(error) && error.status < 500);
		if (expected) console.warn("[REDIRECTS] Legacy redirect unavailable.", error.message);
		else console.error("[REDIRECTS] Failed to resolve redirect.", error);
		return temporaryRedirect(new URL("/redirects/unavailable", request.nextUrl.origin));
	}
}
