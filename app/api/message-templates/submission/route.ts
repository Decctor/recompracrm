import { appApiHandler } from "@/lib/app-api";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { assertCanPublishCommunication } from "@/lib/communication/access";
import { submitMessageTemplateToConnectedPhones, type TSubmitMessageTemplateToConnectedPhonesResult } from "@/lib/message-templates/connected-phones";
import createHttpError from "http-errors";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import z from "zod";

// 1. Input
const SubmitMessageTemplatesInputSchema = z.object({
	messageTemplateIds: z
		.array(z.string({ invalid_type_error: "Tipo inválido para ID do template." }), {
			required_error: "Informe os templates a enviar.",
			invalid_type_error: "Tipo inválido para a lista de templates.",
		})
		.min(1, "Informe ao menos um template.")
		.max(50, "Envie no máximo 50 templates por vez."),
});
export type TSubmitMessageTemplatesInput = z.infer<typeof SubmitMessageTemplatesInputSchema>;

// 2. Service
/**
 * Envia um ou mais templates à Meta em todos os números conectados onde o envio faz sentido agora.
 * Um template que falha não interrompe os outros: cada um devolve seu resultado.
 */
async function submitMessageTemplates({ input, session }: { input: TSubmitMessageTemplatesInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");

	const results: Array<
		| TSubmitMessageTemplateToConnectedPhonesResult
		| { templateId: string; nome: null; enviados: 0; falhas: 1; ignorados: 0; detalhes: []; mensagem: string }
	> = [];
	for (const templateId of new Set(input.messageTemplateIds)) {
		try {
			results.push(await submitMessageTemplateToConnectedPhones({ templateId, organizationId }));
		} catch (error) {
			results.push({
				templateId,
				nome: null,
				enviados: 0,
				falhas: 1,
				ignorados: 0,
				detalhes: [],
				mensagem: error instanceof Error ? error.message : "Erro desconhecido.",
			});
		}
	}

	const submitted = results.filter((result) => result.enviados > 0 && result.falhas === 0).length;
	const failed = results.filter((result) => result.falhas > 0);
	const message =
		results.length === 1
			? results[0].mensagem
			: failed.length === 0
				? `${submitted} template(s) enviados para aprovação.`
				: `${submitted} template(s) enviados; ${failed.length} com falha: ${failed.map((result) => result.nome ?? result.templateId).join(", ")}.`;

	return { data: { results, submitted, failed: failed.length }, message };
}
export type TSubmitMessageTemplatesOutput = Awaited<ReturnType<typeof submitMessageTemplates>>;

// 3. Route
async function submitMessageTemplatesRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	// Enviar à Meta é falar em nome da organização: publicar.
	assertCanPublishCommunication(session);
	const input = SubmitMessageTemplatesInputSchema.parse(await request.json());
	const result = await submitMessageTemplates({ input, session });
	return NextResponse.json(result, { status: 200 });
}

// 4. Export
export const POST = appApiHandler({ POST: submitMessageTemplatesRoute });
