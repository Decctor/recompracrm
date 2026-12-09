import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { removeMessageTemplatePhoneMetadata } from "@/lib/db-utils";
import { deleteSession } from "@/lib/whatsapp/internal-gateway";
import { db } from "@/services/drizzle";
import { whatsappConnectionPhones, whatsappConnections } from "@/services/drizzle/schema/whatsapp-connections";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";

// A conexão por QR (gateway interno, API não oficial) foi descontinuada: não se cria mais nenhuma.
// Fica só o DELETE, para as lojas que ainda têm uma sessão antiga desligarem pela página do WhatsApp.

// ============= DELETE - Remove Internal Gateway Connection =============

async function deleteInternalGatewayConnection({ session, connectionId }: { session: TAuthUserSession; connectionId: string }) {
	const organizacaoId = session.membership?.organizacao.id;

	if (!organizacaoId) {
		throw new createHttpError.BadRequest("Você precisa estar vinculado a uma organização para desconectar o WhatsApp.");
	}

	// Get connection to verify ownership and get session ID
	const connection = await db.query.whatsappConnections.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.id, connectionId), eq(fields.organizacaoId, organizacaoId)),
		with: {
			telefones: true,
		},
	});

	if (!connection) {
		throw new createHttpError.NotFound("Conexão não encontrada.");
	}

	if (connection.tipoConexao !== "INTERNAL_GATEWAY") {
		throw new createHttpError.BadRequest("Esta conexão não é do tipo Gateway Interno.");
	}

	// Delete session from gateway
	if (connection.gatewaySessaoId) {
		try {
			await deleteSession(connection.gatewaySessaoId);
		} catch (error) {
			console.error("[INTERNAL_GATEWAY_DELETE] Error deleting session from gateway:", error);
			// Continue with database cleanup even if gateway delete fails
		}
	}

	await db.transaction(async (tx) => {
		const phones = await tx
			.select({ id: whatsappConnectionPhones.id })
			.from(whatsappConnectionPhones)
			.where(eq(whatsappConnectionPhones.conexaoId, connectionId));

		// Delete first so writers that lock a connected phone must finish before the final cleanup.
		await tx.delete(whatsappConnections).where(and(eq(whatsappConnections.id, connectionId), eq(whatsappConnections.organizacaoId, organizacaoId)));

		await removeMessageTemplatePhoneMetadata({
			trx: tx,
			organizationId: organizacaoId,
			phoneIds: phones.map((phone) => phone.id),
		});
	});

	return {
		data: { deletedId: connectionId },
		message: "Conexão do Gateway Interno removida com sucesso.",
	};
}

export type TDeleteInternalGatewayOutput = Awaited<ReturnType<typeof deleteInternalGatewayConnection>>;

async function deleteHandler(req: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) {
		throw new createHttpError.Unauthorized("Você precisa estar autenticado para acessar esse recurso.");
	}

	const connectionId = req.nextUrl.searchParams.get("id");
	if (!connectionId) {
		throw new createHttpError.BadRequest("ID da conexão não informado.");
	}

	const result = await deleteInternalGatewayConnection({ session, connectionId });
	return NextResponse.json(result, { status: 200 });
}

// ============= Export handlers =============

export const DELETE = appApiHandler({
	DELETE: deleteHandler,
});
