import { resolvePoiActorContext } from "@/lib/access/poi-actor";
import { appApiHandler } from "@/lib/app-api";
import { getClientClubLink } from "@/lib/links/client-club";
import { db } from "@/services/drizzle";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

const GetPoiClubLinkInputSchema = z.object({
	// Opcional para dispositivos autenticados (a organização deriva do principal); obrigatório no modo legado.
	orgId: z.string({ invalid_type_error: "Tipo não válido para ID da organização." }).optional().nullable(),
	clientId: z.string({
		required_error: "ID do cliente não informado.",
		invalid_type_error: "Tipo não válido para ID do cliente.",
	}),
});
export type TGetPoiClubLinkInput = z.infer<typeof GetPoiClubLinkInputSchema>;

/**
 * O link pessoal do clube do cliente (lib/links), para o QR da tela de sucesso e o "salvar meu
 * acesso" do celular. Devolve o código, não a URL: quem exibe monta a URL na própria origem, para o
 * QR do ambiente de teste não apontar para produção.
 */
async function getPoiClubLink({ input }: { input: Omit<TGetPoiClubLinkInput, "orgId"> & { orgId: string } }) {
	const client = await db.query.clients.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.id, input.clientId), eq(fields.organizacaoId, input.orgId)),
		columns: { id: true },
	});
	if (!client) throw new createHttpError.NotFound("Cliente não encontrado.");

	const link = await getClientClubLink({ organizacaoId: input.orgId, clienteId: client.id, origem: "PONTO_INTERACAO", origin: "" });
	return {
		data: { codigo: link.codigo },
		message: "Link do clube obtido com sucesso.",
	};
}
export type TGetPoiClubLinkOutput = Awaited<ReturnType<typeof getPoiClubLink>>;

async function getPoiClubLinkRoute(request: NextRequest) {
	const input = GetPoiClubLinkInputSchema.parse({
		orgId: request.nextUrl.searchParams.get("orgId") ?? undefined,
		clientId: request.nextUrl.searchParams.get("clientId") ?? undefined,
	});
	// Dual-mode, como o lookup: dispositivo autenticado com poi:clients:read, ou modo legado com orgId.
	const resolution = await resolvePoiActorContext({ request, requiredScope: "poi:clients:read", payloadOrgId: input.orgId });
	const result = await getPoiClubLink({ input: { ...input, orgId: resolution.organizationId } });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getPoiClubLinkRoute });
