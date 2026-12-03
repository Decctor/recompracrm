import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { loadSaleDeletionContext } from "@/lib/sales/sale-deletion";
import { db } from "@/services/drizzle";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

const GetSaleDeletionPreviewInputSchema = z.object({
	saleId: z.string({ required_error: "ID da venda não informado.", invalid_type_error: "Tipo não válido para ID da venda." }),
});
export type TGetSaleDeletionPreviewInput = z.infer<typeof GetSaleDeletionPreviewInputSchema>;

/** O que bloqueia a exclusão e o que ela apagaria, lido pela mesma função que o DELETE usa. */
async function getSaleDeletionPreview({ input, session }: { input: TGetSaleDeletionPreviewInput; session: TAuthUserSession }) {
	const orgId = session.membership!.organizacao.id;
	const { preview } = await db.transaction((tx) => loadSaleDeletionContext({ tx, orgId, saleId: input.saleId }));
	return { data: preview, message: "Prévia da exclusão carregada." };
}
export type TGetSaleDeletionPreviewOutput = Awaited<ReturnType<typeof getSaleDeletionPreview>>;

async function getSaleDeletionPreviewRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você precisa estar autenticado para acessar esse recurso.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	if (!session.membership.permissoes.vendas.excluir) throw new createHttpError.Forbidden("Você não possui permissão para excluir vendas.");
	const input = GetSaleDeletionPreviewInputSchema.parse({ saleId: request.nextUrl.searchParams.get("saleId") });
	const result = await getSaleDeletionPreview({ input, session });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getSaleDeletionPreviewRoute });
