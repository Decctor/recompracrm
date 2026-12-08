import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { getErrorMessage } from "@/lib/errors";
import { generateOperatorPassword } from "@/lib/sellers/operator-access/password-generator";
import { sendOperatorAccessWhatsapp } from "@/lib/sellers/operator-access/send";
import { db } from "@/services/drizzle";
import { sellers } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const RegenerateOperatorPasswordInputSchema = z.object({
	sellerId: z
		.string({ required_error: "Vendedor não informado.", invalid_type_error: "Tipo inválido para vendedor." })
		.min(1, "Vendedor não informado."),
});
export type TRegenerateOperatorPasswordInput = z.infer<typeof RegenerateOperatorPasswordInputSchema>;

/**
 * "Gerar nova senha e enviar": sorteia uma senha forte e livre na loja, grava e manda ao WhatsApp do
 * vendedor pelo template de acesso do operador. É a troca sob demanda das senhas antigas (padrão
 * "0000", sequência dos convites): nada é trocado sem o gestor pedir, porque a senha é o que o
 * operador digita no caixa.
 *
 * A senha é gravada antes do envio. Se o envio falhar, ou o vendedor não tiver celular, a senha nova
 * já vale — a resposta diz isso, e o gestor a vê no cadastro para repassar.
 */
async function regenerateOperatorPassword({ input, session }: { input: TRegenerateOperatorPasswordInput; session: TAuthUserSession }) {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const seller = await db.query.sellers.findFirst({
		where: and(eq(sellers.id, input.sellerId), eq(sellers.organizacaoId, organizacaoId)),
		columns: { id: true, ativo: true, telefone: true },
	});
	if (!seller) throw new createHttpError.NotFound("Vendedor não encontrado.");
	if (!seller.ativo) throw new createHttpError.BadRequest("O vendedor está inativo. Ative o cadastro antes de gerar uma nova senha.");

	const senhaOperador = await generateOperatorPassword({ organizacaoId });
	await db
		.update(sellers)
		.set({ senhaOperador })
		.where(and(eq(sellers.id, seller.id), eq(sellers.organizacaoId, organizacaoId)));

	if (!seller.telefone?.trim()) {
		return {
			data: { senhaOperador, envio: "SEM_TELEFONE" as const },
			message: `Nova senha gerada: ${senhaOperador}. Cadastre o telefone do vendedor para enviá-la pelo WhatsApp.`,
		};
	}
	try {
		const sent = await sendOperatorAccessWhatsapp({ organizacaoId, sellerId: seller.id });
		return {
			data: { senhaOperador, envio: "ENVIADA" as const },
			message: `Nova senha gerada e enviada para o WhatsApp ${sent.telefone}.`,
		};
	} catch (error) {
		console.error("[ERROR] [SELLERS] Senha de operador trocada, mas o envio falhou.", { sellerId: seller.id, error });
		return {
			data: { senhaOperador, envio: "FALHOU" as const },
			message: `Nova senha gerada: ${senhaOperador}, mas o envio falhou (${getErrorMessage(error)}). Repasse a senha ao vendedor.`,
		};
	}
}
export type TRegenerateOperatorPasswordOutput = Awaited<ReturnType<typeof regenerateOperatorPassword>>;

async function regenerateOperatorPasswordRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	// Mesma regra de `PUT /api/sellers`: a senha do operador é cadastro de equipe.
	if (!session.membership?.permissoes.usuarios.editar) throw new createHttpError.Forbidden("Você não tem permissão para trocar a senha de operadores.");

	const input = RegenerateOperatorPasswordInputSchema.parse(await request.json());
	return NextResponse.json(await regenerateOperatorPassword({ input, session }));
}

export const POST = appApiHandler({ POST: regenerateOperatorPasswordRoute });
