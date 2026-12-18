import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { assertCanEditCommunication, assertCanPickMessageTemplates, assertCanPublishCommunication } from "@/lib/communication/access";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { MessageTemplateSchema } from "@/schemas/message-templates";
import { db } from "@/services/drizzle";
import { messageTemplates } from "@/services/drizzle/schema";
import { and, count, eq, or, type SQL, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import z from "zod";
import { isDeepStrictEqual } from "node:util";
import { canPublishCommunication } from "@/lib/permissions/communication";
import {
	assertMessageTemplateValidForWhatsapp,
	createEmptyMessageTemplateMetadata,
	deleteMessageTemplateFromMetaPhones,
	normalizeMessageTemplateContentParameters,
	withComputedMessageTemplateStatus,
} from "@/lib/message-templates";
import { submitMessageTemplateToConnectedPhones } from "@/lib/message-templates/connected-phones";
import {
	getMessageTemplateLifecycleUrgency,
	hasUnsentMessageTemplateChanges,
	matchesMessageTemplateLifecycleFilter,
	resolveMessageTemplateLifecycle,
} from "@/lib/message-templates/lifecycle";
import { MessageTemplateLifecycleFilterEnum, type TMessageTemplateLifecycleFilterEnum } from "@/schemas/enums";
import type { TMessageTemplateContent, TMessageTemplateMetadata } from "@/schemas/message-templates";
import type { TMessageTemplateCategory } from "@/lib/message-templates/types";
import { getOrganizationWhatsappPhoneIds, getOrganizationWhatsappPhones } from "@/lib/whatsapp/organization-phones";
import { validateSurveyButtons } from "@/lib/message-templates/survey-validation";
import { assertTemplateButtonsNotFrozen } from "@/lib/message-templates/survey-guards";
import { createSimplifiedSearchCondition } from "@/lib/search";
import { DEFAULT_PAGE_SIZE, pageSizeInputSchema } from "@/lib/pagination";

// JSONB devolve as chaves em outra ordem e sem `undefined`: compara a forma serializada, não o objeto cru.
function toPlainJson(value: unknown) {
	return JSON.parse(JSON.stringify(value ?? null));
}

// `metadados` é derivado das submissões à Meta e dos webhooks, nunca do cliente: aceitá-lo no payload
// permitiria que uma aba aberta antes de uma desconexão regravasse entradas de telefones já removidos.
export const CreateMessageTemplateInputSchema = z.object({
	messageTemplate: MessageTemplateSchema.omit({ autorId: true, dataInsercao: true, metadados: true }),
	// Salvar nunca envia à Meta por conta própria: quem envia pede explicitamente.
	submitWhatsapp: z.boolean().optional().default(false),
});
export type TCreateMessageTemplateInput = z.infer<typeof CreateMessageTemplateInputSchema>;

export async function createMessageTemplate({
	input,
	organizationId,
	authorId,
}: {
	input: TCreateMessageTemplateInput;
	organizationId: string;
	authorId: string;
}) {
	const content = normalizeMessageTemplateContentParameters(input.messageTemplate.conteudo);
	assertMessageTemplateValidForWhatsapp(content);
	await validateSurveyButtons({ organizationId, content });

	const [insertedTemplate] = await db
		.insert(messageTemplates)
		.values({
			...input.messageTemplate,
			organizacaoId: organizationId,
			nome: input.messageTemplate.nome,
			status: input.messageTemplate.status,
			alerta: input.messageTemplate.alerta,
			metadados: createEmptyMessageTemplateMetadata(),
			conteudo: content,
			linguagem: input.messageTemplate.linguagem,
			categoria: input.messageTemplate.categoria,
			autorId: authorId,
		})
		.returning();

	if (!input.submitWhatsapp) {
		return {
			data: { insertedId: insertedTemplate.id, submission: null },
			message: "Rascunho salvo. Ele só vai para a Meta quando você enviar para aprovação.",
		};
	}

	const submission = await submitMessageTemplateToConnectedPhones({ templateId: insertedTemplate.id, organizationId });
	return {
		data: { insertedId: insertedTemplate.id, submission },
		// Uma falha no envio não desfaz o template: ele fica salvo como rascunho e a listagem pede o envio.
		message: submission.falhas > 0 ? `Template salvo. ${submission.mensagem}` : submission.mensagem,
	};
}
export type TCreateMessageTemplateOutput = Awaited<ReturnType<typeof createMessageTemplate>>;

async function createMessageTemplateRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	assertCanEditCommunication(session);
	const payload = await request.json();
	const input = CreateMessageTemplateInputSchema.parse(payload);
	// Criar já enviando para a Meta é publicar.
	if (input.submitWhatsapp) assertCanPublishCommunication(session);
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const result = await createMessageTemplate({ input, organizationId, authorId: session.user.id });
	return NextResponse.json(result, { status: 201 });
}

export const UpdateMessageTemplateInputSchema = z.object({
	messageTemplateId: z.string({ required_error: "ID do template não informado." }),
	messageTemplate: MessageTemplateSchema.omit({ autorId: true, dataInsercao: true, metadados: true }).partial(),
	submitWhatsapp: z.boolean().optional().default(false),
});
export type TUpdateMessageTemplateInput = z.infer<typeof UpdateMessageTemplateInputSchema>;

export async function updateMessageTemplate({
	input,
	organizationId,
	canPublish = true,
}: {
	input: TUpdateMessageTemplateInput;
	organizationId: string;
	/** `comunicacao.publicar` de quem edita. Sem ela, um template já enviado à Meta não muda de conteúdo nem de categoria. */
	canPublish?: boolean;
}) {
	const existingTemplate = await db.query.messageTemplates.findFirst({
		where: and(eq(messageTemplates.id, input.messageTemplateId), eq(messageTemplates.organizacaoId, organizationId)),
	});
	if (!existingTemplate) throw new createHttpError.NotFound("Template não encontrado.");
	if (!canPublish && Object.keys(existingTemplate.metadados.porNumeroTelefone).length > 0) {
		// Campanhas e atendimentos montam o envio a partir do conteúdo local contra o template aprovado na
		// Meta: mudar o conteúdo sem reenviar desalinha os dois. Só quem publica pode fazer isso.
		const contentChanged =
			!!input.messageTemplate.conteudo &&
			!isDeepStrictEqual(
				toPlainJson(normalizeMessageTemplateContentParameters(input.messageTemplate.conteudo)),
				toPlainJson(normalizeMessageTemplateContentParameters(existingTemplate.conteudo)),
			);
		const categoryChanged = !!input.messageTemplate.categoria && input.messageTemplate.categoria !== existingTemplate.categoria;
		if (contentChanged || categoryChanged)
			throw new createHttpError.Forbidden(
				"Este template já foi enviado à Meta. Alterar o conteúdo ou a categoria exige a permissão de publicar templates.",
			);
	}

	console.log("[UPDATE_MESSAGE_TEMPLATE] Content pre-normalization:", JSON.stringify(input.messageTemplate.conteudo, null, 2));

	const content = input.messageTemplate.conteudo
		? normalizeMessageTemplateContentParameters(input.messageTemplate.conteudo)
		: existingTemplate.conteudo;
	assertMessageTemplateValidForWhatsapp(content);
	if (input.messageTemplate.conteudo) {
		await validateSurveyButtons({ organizationId, content });
		await assertTemplateButtonsNotFrozen({
			organizationId,
			templateId: existingTemplate.id,
			currentContent: existingTemplate.conteudo,
			nextContent: content,
		});
	}
	console.log("[UPDATE_MESSAGE_TEMPLATE] Content post-normalization:", JSON.stringify(content, null, 2));

	const updateSet = {
		nome: input.messageTemplate.nome ?? existingTemplate.nome,
		status: input.messageTemplate.status ?? existingTemplate.status,
		alerta: input.messageTemplate.alerta === undefined ? existingTemplate.alerta : input.messageTemplate.alerta,
		conteudo: content,
		linguagem: input.messageTemplate.linguagem ?? existingTemplate.linguagem,
		categoria: input.messageTemplate.categoria ?? existingTemplate.categoria,
		dataAtualizacao: new Date(),
	};
	await db
		.update(messageTemplates)
		.set(updateSet)
		.where(and(eq(messageTemplates.id, existingTemplate.id), eq(messageTemplates.organizacaoId, organizationId)));

	if (!input.submitWhatsapp) {
		return {
			data: { updatedId: existingTemplate.id, submission: null },
			message: describeSaveWithoutSubmission({ input, existingTemplate, content }),
		};
	}

	const submission = await submitMessageTemplateToConnectedPhones({ templateId: existingTemplate.id, organizationId });
	return {
		data: { updatedId: existingTemplate.id, submission },
		message: submission.falhas > 0 ? `Alterações salvas. ${submission.mensagem}` : submission.mensagem,
	};
}
export type TUpdateMessageTemplateOutput = Awaited<ReturnType<typeof updateMessageTemplate>>;

function describeSaveWithoutSubmission({
	input,
	existingTemplate,
	content,
}: {
	input: TUpdateMessageTemplateInput;
	existingTemplate: { status: string; categoria: string; conteudo: TMessageTemplateContent; metadados: TMessageTemplateMetadata };
	content: TMessageTemplateContent;
}) {
	const nextStatus = input.messageTemplate.status;
	if (nextStatus && nextStatus !== existingTemplate.status) {
		if (nextStatus === "ARQUIVADO") return "Template arquivado.";
		if (existingTemplate.status === "ARQUIVADO") return "Template desarquivado.";
	}
	const changedWhatsapp = Object.values(existingTemplate.metadados.porNumeroTelefone).some((entry) =>
		hasUnsentMessageTemplateChanges({
			template: { conteudo: content, categoria: input.messageTemplate.categoria ?? (existingTemplate.categoria as TMessageTemplateCategory) },
			entry,
		}),
	);
	if (changedWhatsapp) return "Alterações salvas. Os disparos seguem com a versão aprovada até você enviar as alterações à Meta.";
	return Object.keys(existingTemplate.metadados.porNumeroTelefone).length > 0 ? "Template salvo." : "Rascunho salvo.";
}

async function updateMessageTemplateRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	assertCanEditCommunication(session);
	const input = UpdateMessageTemplateInputSchema.parse(await request.json());
	if (input.submitWhatsapp) assertCanPublishCommunication(session);
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const result = await updateMessageTemplate({ input, organizationId, canPublish: canPublishCommunication(session.membership?.permissoes) });
	return NextResponse.json(result, { status: 200 });
}

const DeleteMessageTemplateInputSchema = z.object({
	id: z.string({ required_error: "ID do template não informado." }),
	deleteFromMeta: z
		.string()
		.optional()
		.nullable()
		.transform((value) => value !== "false"),
});
export type TDeleteMessageTemplateInput = z.infer<typeof DeleteMessageTemplateInputSchema>;

async function deleteMessageTemplate({ input, session }: { input: TDeleteMessageTemplateInput; session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const template = await db.query.messageTemplates.findFirst({
		where: and(eq(messageTemplates.id, input.id), eq(messageTemplates.organizacaoId, organizationId)),
	});
	if (!template) throw new createHttpError.NotFound("Template não encontrado.");

	const phones = input.deleteFromMeta ? await getOrganizationWhatsappPhones(organizationId) : [];
	const metaResults = input.deleteFromMeta ? await deleteMessageTemplateFromMetaPhones({ template, phones }) : [];
	await db.delete(messageTemplates).where(eq(messageTemplates.id, template.id));

	return {
		data: { deleted: true as const, metaResults },
		message: "Template excluído com sucesso.",
	};
}
export type TDeleteMessageTemplateOutput = Awaited<ReturnType<typeof deleteMessageTemplate>>;

async function deleteMessageTemplateRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	const input = DeleteMessageTemplateInputSchema.parse({
		id: request.nextUrl.searchParams.get("id") ?? undefined,
		deleteFromMeta: request.nextUrl.searchParams.get("deleteFromMeta") ?? undefined,
	});
	assertCanEditCommunication(session);
	// Excluir também na Meta (o padrão) mexe no que está aprovado lá: publicar.
	if (input.deleteFromMeta) assertCanPublishCommunication(session);
	const result = await deleteMessageTemplate({ input, session });
	return NextResponse.json(result, { status: 200 });
}

export const GetMessageTemplatesInputSchema = z.object({
	id: z
		.string({
			invalid_type_error: "Tipo inválido para ID do template.",
		})
		.optional()
		.nullable(),
	page: z
		.string()
		.optional()
		.nullable()
		.transform((value) => (value ? Number(value) : 1)),
	search: z
		.string({
			invalid_type_error: "Tipo inválido para busca.",
		})
		.optional()
		.nullable(),
	pageSize: pageSizeInputSchema(),
	// Com filtro, a listagem passa a vir com o ciclo de vida filtrado e contado (tela de templates).
	// Sem filtro, segue como antes, incluindo arquivados (seletores de campanha e do hub).
	lifecycleFilter: MessageTemplateLifecycleFilterEnum.optional().nullable(),
});
export type TGetMessageTemplatesInput = z.infer<typeof GetMessageTemplatesInputSchema>;

// O registro do conteúdo enviado por número fica no `byId` (comparação); na lista só pesaria.
function withoutSentContent(metadata: TMessageTemplateMetadata): TMessageTemplateMetadata {
	return {
		...metadata,
		porNumeroTelefone: Object.fromEntries(
			Object.entries(metadata.porNumeroTelefone).map(([phoneId, entry]) => [phoneId, { ...entry, conteudoEnviado: null }]),
		),
	};
}

function withLifecycle<T extends Parameters<typeof resolveMessageTemplateLifecycle>[0]["template"]>(
	template: T,
	connectedPhoneIds: ReadonlySet<string>,
) {
	return {
		...withComputedMessageTemplateStatus(template, connectedPhoneIds),
		ciclo: resolveMessageTemplateLifecycle({ template, connectedPhoneIds }),
	};
}

const LIFECYCLE_FILTERS = MessageTemplateLifecycleFilterEnum.options;

export async function getMessageTemplates({ input, organizationId }: { input: TGetMessageTemplatesInput; organizationId: string }) {
	if (input.id) {
		const [template, connectedPhoneIds] = await Promise.all([
			db.query.messageTemplates.findFirst({
				where: and(eq(messageTemplates.id, input.id), eq(messageTemplates.organizacaoId, organizationId)),
				with: { autor: { columns: { id: true, nome: true, avatarUrl: true } } },
			}),
			getOrganizationWhatsappPhoneIds(organizationId),
		]);
		if (!template) throw new createHttpError.NotFound("Template não encontrado.");
		return {
			data: { byId: withLifecycle(template, connectedPhoneIds), default: null },
			message: "Template encontrado com sucesso.",
		};
	}

	const PAGE_SIZE = input.pageSize ?? DEFAULT_PAGE_SIZE;
	const page = input.page || 1;
	const conditions: SQL[] = [eq(messageTemplates.organizacaoId, organizationId)];
	if (input.search?.trim()) {
		// Busca por nome OU pelo corpo da mensagem. O corpo guarda as variáveis como `{{clientName}}`,
		// então procurar pelo identificador de uma variável também cai aqui.
		const term = input.search;
		conditions.push(
			or(
				createSimplifiedSearchCondition(messageTemplates.nome, term),
				createSimplifiedSearchCondition(sql`${messageTemplates.conteudo}->'corpo'->>'conteudo'`, term),
			) as SQL,
		);
	}

	if (input.lifecycleFilter) {
		return getMessageTemplatesByLifecycle({ conditions, filter: input.lifecycleFilter, page, pageSize: PAGE_SIZE, organizationId });
	}

	const [templatesMatchedResult, templates, connectedPhoneIds] = await Promise.all([
		db
			.select({ count: count() })
			.from(messageTemplates)
			.where(and(...conditions)),
		db.query.messageTemplates.findMany({
			where: and(...conditions),
			with: { autor: { columns: { id: true, nome: true, avatarUrl: true } } },
			orderBy: (fields, { desc }) => desc(fields.dataInsercao),
			offset: PAGE_SIZE * (page - 1),
			limit: PAGE_SIZE,
		}),
		getOrganizationWhatsappPhoneIds(organizationId),
	]);
	const templatesMatchedCount = templatesMatchedResult[0].count as number;

	return {
		data: {
			byId: null,
			default: {
				messageTemplates: templates.map((template) => {
					const item = withLifecycle(template, connectedPhoneIds);
					return { ...item, metadados: withoutSentContent(item.metadados) };
				}),
				messageTemplatesMatched: templatesMatchedCount,
				totalPages: Math.ceil(templatesMatchedCount / PAGE_SIZE),
				contagens: null as Record<TMessageTemplateLifecycleFilterEnum, number> | null,
			},
		},
		message: "Templates encontrados com sucesso.",
	};
}

/**
 * O estado é derivado (metadados por número × números conectados × conteúdo enviado), então filtro e
 * contagem acontecem depois de ler. Uma organização tem dezenas de templates, não milhares.
 */
async function getMessageTemplatesByLifecycle({
	conditions,
	filter,
	page,
	pageSize,
	organizationId,
}: {
	conditions: SQL[];
	filter: TMessageTemplateLifecycleFilterEnum;
	page: number;
	pageSize: number;
	organizationId: string;
}) {
	const [templates, connectedPhoneIds] = await Promise.all([
		db.query.messageTemplates.findMany({
			where: and(...conditions),
			with: { autor: { columns: { id: true, nome: true, avatarUrl: true } } },
			orderBy: (fields, { desc }) => desc(fields.dataInsercao),
		}),
		getOrganizationWhatsappPhoneIds(organizationId),
	]);
	const items = templates.map((template) => withLifecycle(template, connectedPhoneIds));
	const contagens = Object.fromEntries(
		LIFECYCLE_FILTERS.map((option) => [option, items.filter((item) => matchesMessageTemplateLifecycleFilter(item.ciclo, option)).length]),
	) as Record<TMessageTemplateLifecycleFilterEnum, number>;
	const matched = items.filter((item) => matchesMessageTemplateLifecycleFilter(item.ciclo, filter));
	// Em "precisam de ação", o que já trava campanha vem primeiro; a ordem estável mantém a data dentro de cada grupo.
	if (filter === "ACAO") matched.sort((a, b) => getMessageTemplateLifecycleUrgency(a.ciclo) - getMessageTemplateLifecycleUrgency(b.ciclo));

	return {
		data: {
			byId: null,
			default: {
				messageTemplates: matched
					.slice(pageSize * (page - 1), pageSize * page)
					.map((item) => ({ ...item, metadados: withoutSentContent(item.metadados) })),
				messageTemplatesMatched: matched.length,
				totalPages: Math.ceil(matched.length / pageSize),
				contagens: contagens as Record<TMessageTemplateLifecycleFilterEnum, number> | null,
			},
		},
		message: "Templates encontrados com sucesso.",
	};
}
export type TGetMessageTemplatesOutput = Awaited<ReturnType<typeof getMessageTemplates>>;
export type TGetMessageTemplatesOutputDefault = Exclude<TGetMessageTemplatesOutput["data"]["default"], null>;
export type TGetMessageTemplatesOutputById = Exclude<TGetMessageTemplatesOutput["data"]["byId"], null>;

async function getMessageTemplatesRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	// A lista também alimenta os seletores do builder de campanhas e do hub de atendimentos.
	assertCanPickMessageTemplates(session);
	const input = GetMessageTemplatesInputSchema.parse({
		id: request.nextUrl.searchParams.get("id") ?? undefined,
		search: request.nextUrl.searchParams.get("search") ?? undefined,
		page: request.nextUrl.searchParams.get("page") ?? undefined,
		pageSize: request.nextUrl.searchParams.get("pageSize") ?? undefined,
		lifecycleFilter: request.nextUrl.searchParams.get("lifecycleFilter") ?? undefined,
	});
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const result = await getMessageTemplates({ input, organizationId });
	return NextResponse.json(result, { status: 200 });
}

export const GET = appApiHandler({ GET: getMessageTemplatesRoute });
export const POST = appApiHandler({ POST: createMessageTemplateRoute });
export const PUT = appApiHandler({ PUT: updateMessageTemplateRoute });
export const DELETE = appApiHandler({ DELETE: deleteMessageTemplateRoute });
