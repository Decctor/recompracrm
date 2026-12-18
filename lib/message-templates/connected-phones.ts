import { lockConnectedWhatsappPhone, mergeMessageTemplatePhoneMetadataSql } from "@/lib/db-utils";
import { getOrganizationWhatsappPhones } from "@/lib/whatsapp/organization-phones";
import { db } from "@/services/drizzle";
import { messageTemplates } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { submitMessageTemplateToWhatsappPhone } from "./channels/whatsapp/submission";
import type { TWhatsappTemplateSyncPatch } from "./channels/whatsapp/sync";
import { buildSubmittedPhoneMetadata, resolveMessageTemplateSubmissionTargets, resolveSyncedPhoneWrite } from "./lifecycle";
import type { TMessageTemplateEntityLike, TMessageTemplatePhoneMetadata } from "./types";

type TPhoneSubmissionResult = { telefoneId: string; telefoneNumero: string; sucesso: boolean; mensagem: string | null };

/**
 * Envia o template à Meta nos números conectados onde um envio faz sentido agora
 * (`resolveMessageTemplateSubmissionTargets`): os que nunca receberam, e os que receberam outra versão.
 * Cada número bem-sucedido grava o que foi enviado; o que falhou fica como estava, e o card continua
 * pedindo o envio.
 */
export async function submitMessageTemplateToConnectedPhones({ templateId, organizationId }: { templateId: string; organizationId: string }) {
	const [template, phones] = await Promise.all([
		db.query.messageTemplates.findFirst({
			where: and(eq(messageTemplates.id, templateId), eq(messageTemplates.organizacaoId, organizationId)),
		}),
		getOrganizationWhatsappPhones(organizationId),
	]);
	if (!template) throw new createHttpError.NotFound("Template não encontrado.");
	if (template.status === "ARQUIVADO") throw new createHttpError.BadRequest("Desarquive o template antes de enviar à Meta.");
	if (phones.length === 0) throw new createHttpError.BadRequest("Nenhum número de WhatsApp conectado para receber o template.");

	const targets = resolveMessageTemplateSubmissionTargets({ template, connectedPhoneIds: phones.map((phone) => phone.id) });
	const results: TPhoneSubmissionResult[] = [];

	for (const target of targets) {
		const phone = phones.find((item) => item.id === target.telefoneId);
		if (!phone) continue;
		try {
			const result = await submitMessageTemplateToWhatsappPhone({ template, phone, organizationId, mode: target.modo });
			if (!result.success) {
				results.push({ telefoneId: phone.id, telefoneNumero: phone.numero, sucesso: false, mensagem: result.message ?? null });
				continue;
			}
			const persisted = await persistMessageTemplatePhoneEntry({
				templateId: template.id,
				organizationId,
				phoneId: phone.id,
				entry: buildSubmittedPhoneMetadata({ template, idExterno: result.idExterno, at: new Date() }),
			});
			results.push({
				telefoneId: phone.id,
				telefoneNumero: phone.numero,
				sucesso: persisted,
				mensagem: persisted ? null : "O número foi desconectado durante o envio.",
			});
		} catch (error) {
			results.push({
				telefoneId: phone.id,
				telefoneNumero: phone.numero,
				sucesso: false,
				mensagem: error instanceof Error ? error.message : "Erro desconhecido.",
			});
		}
	}

	const enviados = results.filter((result) => result.sucesso).length;
	const falhas = results.length - enviados;
	return {
		templateId: template.id,
		nome: template.nome,
		enviados,
		falhas,
		ignorados: phones.length - targets.length,
		detalhes: results,
		mensagem: describeSubmissionOutcome({ enviados, falhas, alvos: targets.length, primeiraFalha: results.find((r) => !r.sucesso)?.mensagem ?? null }),
	};
}
export type TSubmitMessageTemplateToConnectedPhonesResult = Awaited<ReturnType<typeof submitMessageTemplateToConnectedPhones>>;

function describeSubmissionOutcome({
	enviados,
	falhas,
	alvos,
	primeiraFalha,
}: {
	enviados: number;
	falhas: number;
	alvos: number;
	primeiraFalha: string | null;
}) {
	if (alvos === 0) return "Nada novo para enviar: o template já está na Meta em todos os números possíveis.";
	if (falhas === 0) return enviados === 1 ? "Template enviado para aprovação." : `Template enviado para aprovação em ${enviados} números.`;
	if (enviados === 0) return `O envio à Meta falhou: ${primeiraFalha ?? "erro desconhecido"}`;
	return `Enviado em ${enviados} número(s); ${falhas} falharam: ${primeiraFalha ?? "erro desconhecido"}`;
}

/**
 * Grava a entrada de um número **sobre o valor atual da linha** e só se o número ainda estiver conectado:
 * a chamada à Meta antes disso abre uma janela em que o número pode ter sido desconectado.
 */
export async function persistMessageTemplatePhoneEntry({
	templateId,
	organizationId,
	phoneId,
	entry,
	templateFields,
}: {
	templateId: string;
	organizationId: string;
	phoneId: string;
	entry: TMessageTemplatePhoneMetadata;
	templateFields?: Partial<Pick<TWhatsappTemplateSyncPatch, "nome" | "categoria" | "linguagem" | "conteudo" | "alerta">>;
}) {
	return db.transaction(async (tx) => {
		const connected = await lockConnectedWhatsappPhone({ trx: tx, organizationId, phoneId });
		if (!connected) return false;

		const updatedRows = await tx
			.update(messageTemplates)
			.set({
				...templateFields,
				metadados: mergeMessageTemplatePhoneMetadataSql({ entries: { [phoneId]: entry }, mode: "replace" }),
				dataAtualizacao: new Date(),
			})
			.where(and(eq(messageTemplates.id, templateId), eq(messageTemplates.organizacaoId, organizationId)))
			.returning({ id: messageTemplates.id });
		return updatedRows.length > 0;
	});
}

/**
 * Grava o que o sync trouxe da Meta para um número, sem apagar alterações locais ainda não enviadas
 * (`resolveSyncedPhoneWrite`).
 */
export async function persistMessageTemplateSyncForPhone({
	template,
	organizationId,
	phoneId,
	patch,
}: {
	template: TMessageTemplateEntityLike & { id: string };
	organizationId: string;
	phoneId: string;
	patch: TWhatsappTemplateSyncPatch;
}) {
	const write = resolveSyncedPhoneWrite({ template, phoneId, patch, rejectedReason: patch.rejectedReason, at: new Date() });
	const persisted = await persistMessageTemplatePhoneEntry({
		templateId: template.id,
		organizationId,
		phoneId,
		entry: write.phoneMetadata,
		templateFields: write.keepLocalContent
			? undefined
			: { nome: patch.nome, categoria: patch.categoria, linguagem: patch.linguagem, conteudo: patch.conteudo, alerta: patch.alerta },
	});
	return { persisted, keepLocalContent: write.keepLocalContent, phoneMetadata: write.phoneMetadata };
}
