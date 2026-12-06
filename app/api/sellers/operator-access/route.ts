import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { sendOperatorAccessWhatsapp } from "@/lib/sellers/operator-access/send";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const SendOperatorAccessInputSchema = z.object({
	sellerId: z
		.string({ required_error: "Vendedor não informado.", invalid_type_error: "Tipo inválido para vendedor." })
		.min(1, "Vendedor não informado."),
});
export type TSendOperatorAccessInput = z.infer<typeof SendOperatorAccessInputSchema>;

async function sendOperatorAccess({ input, session }: { input: TSendOperatorAccessInput; session: TAuthUserSession }) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const result = await sendOperatorAccessWhatsapp({ organizacaoId, sellerId: input.sellerId });
	return {
		data: { sellerId: result.sellerId, whatsappMessageId: result.whatsappMessageId },
		message: `Senha enviada para o WhatsApp ${result.telefone}.`,
	};
}
export type TSendOperatorAccessOutput = Awaited<ReturnType<typeof sendOperatorAccess>>;

async function sendOperatorAccessRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	// Mesma regra de `PUT /api/sellers`: a senha do operador é cadastro de equipe.
	if (!session.membership?.permissoes.usuarios.editar)
		throw new createHttpError.Forbidden("Você não tem permissão para enviar o acesso de operadores.");

	const input = SendOperatorAccessInputSchema.parse(await request.json());
	const result = await sendOperatorAccess({ input, session });
	return NextResponse.json(result);
}

export const POST = appApiHandler({ POST: sendOperatorAccessRoute });
