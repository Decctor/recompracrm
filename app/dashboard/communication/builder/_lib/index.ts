"use server";

import { db } from "@/services/drizzle";

export async function getMessageTemplateById({ templateId, organizationId }: { templateId: string | null; organizationId: string }) {
	if (!templateId || !organizationId) return null;
	const template = await db.query.messageTemplates.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.id, templateId), eq(fields.organizacaoId, organizationId)),
	});
	if (!template) throw new Error("Template não encontrado.");
	return template;
}
export type TGetBuilderMessageTemplateById = Awaited<ReturnType<typeof getMessageTemplateById>>;

/**
 * Rascunho para "criar nova versão": o conteúdo do template de origem, com nome livre na organização
 * (`base_v2`, `base_v3`…) e sem nada da Meta. Nasce como rascunho e só vai à Meta quando enviado.
 */
export async function getMessageTemplateDuplicateDraft({ templateId, organizationId }: { templateId: string | null; organizationId: string }) {
	const source = await getMessageTemplateById({ templateId, organizationId });
	if (!source) return null;
	const baseName = source.nome.replace(/_v\d+$/, "");
	const siblings = await db.query.messageTemplates.findMany({
		where: (fields, { and, eq, like }) => and(eq(fields.organizacaoId, organizationId), like(fields.nome, `${baseName}%`)),
		columns: { nome: true },
	});
	const usedNames = new Set(siblings.map((sibling) => sibling.nome));
	let version = 2;
	while (usedNames.has(`${baseName}_v${version}`)) version += 1;
	const { id: _id, alerta: _alerta, ...rest } = source;
	return {
		...rest,
		nome: `${baseName}_v${version}`,
		status: "RASCUNHO" as const,
		alerta: null,
		metadados: { porNumeroTelefone: {} },
	};
}
export type TGetBuilderMessageTemplateDuplicateDraft = Awaited<ReturnType<typeof getMessageTemplateDuplicateDraft>>;
