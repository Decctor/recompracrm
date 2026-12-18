import { normalizeAgentAutonomyPolicy, resolveAutonomyPermissionSummary, validateAutonomyPolicyConfiguration } from "@/lib/access/agent-autonomy";
import { revokePrincipal } from "@/lib/access/credentials";
import { getRequestClientInfo, recordAccessEvent } from "@/lib/access/events";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { AgentAutonomyPolicyPatchSchema, type TAgentAutonomyPolicy } from "@/schemas/access";
import { AccessPrincipalStatusEnum, AccessPrincipalTypeEnum } from "@/schemas/enums";
import type { TOrganizationMemberPermissions } from "@/schemas/organizations";
import { db } from "@/services/drizzle";
import { accessGrants, accessPrincipals, organizationMembers } from "@/services/drizzle/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const GetAccessPrincipalsInputSchema = z.object({
	id: z.string({ invalid_type_error: "Tipo não válido para o ID do dispositivo." }).optional().nullable(),
	// Separa as duas telas que leem esta rota: Dispositivos pede DISPOSITIVO/AGENTE_DESKTOP,
	// Conexões de IA pede CONTA_SERVICO. Sem o filtro, uma conexão de agente apareceria na lista
	// de aparelhos do balcão, onde ninguém saberia o que ela é.
	types: z
		.string({ invalid_type_error: "Tipo não válido para os tipos de principal." })
		.optional()
		.nullable()
		.transform((value) => (value ? value.split(",").filter(Boolean) : []))
		.pipe(z.array(AccessPrincipalTypeEnum)),
});
export type TGetAccessPrincipalsInput = z.infer<typeof GetAccessPrincipalsInputSchema>;

type TGetAccessPrincipalsParams = {
	input: TGetAccessPrincipalsInput;
	organizacaoId: string;
	actorPermissions: TOrganizationMemberPermissions;
};
async function getAccessPrincipals({ input, organizacaoId, actorPermissions }: TGetAccessPrincipalsParams) {
	const principalColumns = {
		id: true,
		nome: true,
		tipo: true,
		status: true,
		lojaId: true,
		responsavelUsuarioId: true,
		politicaAutonomia: true,
		metadados: true,
		ultimoAcesso: true,
		dataInsercao: true,
		dataRevogacao: true,
	} as const;
	const principalWith = {
		// escoposPermitidos alimenta a UI de gestão de permissões (teto do cliente).
		cliente: { columns: { codigo: true, nome: true, categoria: true, escoposPermitidos: true } },
		grants: { columns: { scope: true, dataRevogacao: true } },
		// Nunca expõe hash ou segredo — apenas identificação e ciclo de vida.
		credenciais: {
			columns: { id: true, tipo: true, prefixoExibicao: true, expiraEm: true, ultimoUso: true, dataInsercao: true, dataRevogacao: true },
		},
	} as const;

	if (input.id) {
		const principal = await db.query.accessPrincipals.findFirst({
			where: and(eq(accessPrincipals.id, input.id), eq(accessPrincipals.organizacaoId, organizacaoId)),
			columns: principalColumns,
			with: principalWith,
		});
		if (!principal) throw new createHttpError.NotFound("Dispositivo não encontrado.");

		let responsavelPermissoesAutonomia: Record<"ativarCampanha" | "submeterTemplate", boolean> | null = null;
		if (principal.tipo === "CONTA_SERVICO" && principal.responsavelUsuarioId) {
			const responsibleMembership = await db.query.organizationMembers.findFirst({
				where: and(eq(organizationMembers.organizacaoId, organizacaoId), eq(organizationMembers.usuarioId, principal.responsavelUsuarioId)),
				columns: { permissoes: true },
			});
			if (responsibleMembership) {
				responsavelPermissoesAutonomia = resolveAutonomyPermissionSummary(responsibleMembership.permissoes, "RESPONSIBLE");
			}
		}

		return {
			data: {
				byId: {
					...principal,
					politicaAutonomia: normalizeAgentAutonomyPolicy(principal.politicaAutonomia),
					permissoesAutonomia: resolveAutonomyPermissionSummary(actorPermissions, "MANAGE"),
					responsavelPermissoesAutonomia,
				},
				default: null,
			},
			message: "Dispositivo encontrado com sucesso.",
		};
	}

	const principals = await db.query.accessPrincipals.findMany({
		where:
			input.types.length > 0
				? and(eq(accessPrincipals.organizacaoId, organizacaoId), inArray(accessPrincipals.tipo, input.types))
				: eq(accessPrincipals.organizacaoId, organizacaoId),
		columns: principalColumns,
		with: principalWith,
		orderBy: (fields, { desc }) => desc(fields.dataInsercao),
	});
	return {
		data: {
			byId: null,
			default: principals.map((principal) => ({
				...principal,
				politicaAutonomia: normalizeAgentAutonomyPolicy(principal.politicaAutonomia),
			})),
		},
		message: "Dispositivos listados com sucesso.",
	};
}
export type TGetAccessPrincipalsOutput = Awaited<ReturnType<typeof getAccessPrincipals>>;

async function getAccessPrincipalsRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!session.membership.permissoes.empresa.visualizar)
		throw new createHttpError.Forbidden("Você não possui permissão para visualizar dispositivos da organização.");

	const input = GetAccessPrincipalsInputSchema.parse({
		id: request.nextUrl.searchParams.get("id"),
		types: request.nextUrl.searchParams.get("types"),
	});
	const result = await getAccessPrincipals({
		input,
		organizacaoId: session.membership.organizacao.id,
		actorPermissions: session.membership.permissoes,
	});
	return NextResponse.json(result);
}

const UpdateAccessPrincipalInputSchema = z.object({
	id: z.string({
		required_error: "ID do dispositivo não informado.",
		invalid_type_error: "Tipo não válido para o ID do dispositivo.",
	}),
	nome: z
		.string({ invalid_type_error: "Tipo não válido para o nome do dispositivo." })
		.min(1, "Nome do dispositivo não pode ser vazio.")
		.optional()
		.nullable(),
	lojaId: z.string({ invalid_type_error: "Tipo não válido para o ID da loja." }).optional().nullable(),
	status: AccessPrincipalStatusEnum.optional().nullable(),
	responsavelUsuarioId: z.string({ invalid_type_error: "Tipo não válido para o ID do usuário responsável." }).optional().nullable(),
	politicaAutonomia: AgentAutonomyPolicyPatchSchema.optional(),
});
export type TUpdateAccessPrincipalInput = z.infer<typeof UpdateAccessPrincipalInputSchema>;

type TUpdateAccessPrincipalParams = {
	input: TUpdateAccessPrincipalInput;
	organizacaoId: string;
	usuarioId: string;
	actorPermissions: TOrganizationMemberPermissions;
	enderecoIp: string | null;
	userAgent: string | null;
};
async function updateAccessPrincipal({ input, organizacaoId, usuarioId, actorPermissions, enderecoIp, userAgent }: TUpdateAccessPrincipalParams) {
	const principal = await db.query.accessPrincipals.findFirst({
		where: and(eq(accessPrincipals.id, input.id), eq(accessPrincipals.organizacaoId, organizacaoId)),
	});
	if (!principal) throw new createHttpError.NotFound("Dispositivo não encontrado.");

	// Revogação tem efeitos em cascata (credenciais) — passa pelo fluxo dedicado.
	if (input.status === "REVOGADO") {
		await revokePrincipal({ principalId: principal.id, organizacaoId, enderecoIp, userAgent });
		return { data: { id: principal.id }, message: "Dispositivo revogado com sucesso." };
	}

	if (principal.dataRevogacao) throw new createHttpError.BadRequest("Dispositivo revogado não pode ser alterado.");

	if (input.responsavelUsuarioId) {
		const membership = await db.query.organizationMembers.findFirst({
			where: and(eq(organizationMembers.organizacaoId, organizacaoId), eq(organizationMembers.usuarioId, input.responsavelUsuarioId)),
			columns: { id: true },
		});
		if (!membership) throw new createHttpError.BadRequest("O usuário responsável precisa ser membro da organização.");
	}

	// Política e grants são relidos com a linha do principal travada: a revogação de escopo
	// (PATCH /api/access/grants) trava a mesma linha, então uma não sobrescreve a decisão da outra
	// com um estado lido antes dela.
	const { nextAutonomyPolicy, previousAutonomyPolicy } = await db.transaction(async (tx) => {
		const [locked] = await tx
			.select({ politicaAutonomia: accessPrincipals.politicaAutonomia, dataRevogacao: accessPrincipals.dataRevogacao })
			.from(accessPrincipals)
			.where(and(eq(accessPrincipals.id, principal.id), eq(accessPrincipals.organizacaoId, organizacaoId)))
			.for("update");
		if (!locked || locked.dataRevogacao) throw new createHttpError.BadRequest("Dispositivo revogado não pode ser alterado.");

		const previous = normalizeAgentAutonomyPolicy(locked.politicaAutonomia);
		let next: TAgentAutonomyPolicy | undefined;
		if (input.politicaAutonomia) {
			const activeGrants = await tx
				.select({ scope: accessGrants.scope })
				.from(accessGrants)
				.where(and(eq(accessGrants.principalId, principal.id), isNull(accessGrants.dataRevogacao)));
			next = validateAutonomyPolicyConfiguration({
				principalType: principal.tipo,
				organizationId: principal.organizacaoId,
				scopes: activeGrants.map((grant) => grant.scope),
				currentPolicy: previous,
				patch: input.politicaAutonomia,
				actorPermissions,
			});
		}

		await tx
			.update(accessPrincipals)
			.set({
				...(input.nome ? { nome: input.nome } : {}),
				...(input.lojaId !== undefined ? { lojaId: input.lojaId } : {}),
				...(input.status ? { status: input.status } : {}),
				...(input.responsavelUsuarioId !== undefined ? { responsavelUsuarioId: input.responsavelUsuarioId } : {}),
				...(next ? { politicaAutonomia: next } : {}),
				dataAtualizacao: new Date(),
			})
			.where(eq(accessPrincipals.id, principal.id));
		return { nextAutonomyPolicy: next, previousAutonomyPolicy: previous };
	});

	if (nextAutonomyPolicy) {
		await recordAccessEvent({
			tipo: "POLITICA_AUTONOMIA_ATUALIZADA",
			organizacaoId,
			principalId: principal.id,
			enderecoIp,
			userAgent,
			metadados: {
				alteradaPorUsuarioId: usuarioId,
				anterior: previousAutonomyPolicy,
				nova: nextAutonomyPolicy,
			},
		});
	}

	return {
		data: { id: principal.id, ...(nextAutonomyPolicy ? { politicaAutonomia: nextAutonomyPolicy } : {}) },
		message: nextAutonomyPolicy ? "Política de autonomia atualizada com sucesso." : "Dispositivo atualizado com sucesso.",
	};
}
export type TUpdateAccessPrincipalOutput = Awaited<ReturnType<typeof updateAccessPrincipal>>;

async function updateAccessPrincipalRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!session.membership.permissoes.empresa.editar)
		throw new createHttpError.Forbidden("Você não possui permissão para gerenciar dispositivos da organização.");

	const { enderecoIp, userAgent } = getRequestClientInfo(request);
	const input = UpdateAccessPrincipalInputSchema.parse(await request.json());
	const result = await updateAccessPrincipal({
		input,
		organizacaoId: session.membership.organizacao.id,
		usuarioId: session.user.id,
		actorPermissions: session.membership.permissoes,
		enderecoIp,
		userAgent,
	});
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getAccessPrincipalsRoute });
export const PATCH = appApiHandler({ PATCH: updateAccessPrincipalRoute });
