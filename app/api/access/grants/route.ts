import { normalizeAgentAutonomyPolicy, sanitizeAutonomyPolicyOnScopeRevocation } from "@/lib/access/agent-autonomy";
import { getRequestClientInfo, recordAccessEvent } from "@/lib/access/events";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { AccessScopeEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { accessGrants, accessPrincipals } from "@/services/drizzle/schema";
import { and, eq, isNull } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const UpdateAccessGrantInputSchema = z.object({
	principalId: z.string({
		required_error: "ID do dispositivo não informado.",
		invalid_type_error: "Tipo não válido para o ID do dispositivo.",
	}),
	scope: AccessScopeEnum,
	acao: z.enum(["CONCEDER", "REVOGAR"], {
		required_error: "Ação não informada.",
		invalid_type_error: "Tipo não válido para a ação.",
	}),
});
export type TUpdateAccessGrantInput = z.infer<typeof UpdateAccessGrantInputSchema>;

type TUpdateAccessGrantParams = {
	input: TUpdateAccessGrantInput;
	organizacaoId: string;
	concedidoPorId: string;
	enderecoIp: string | null;
	userAgent: string | null;
};
// Gestão de scopes pós-enrollment. Efeito imediato: os grants são relidos a cada autenticação
// do dispositivo, então não há janela de cache entre a mudança e o enforcement.
async function updateAccessGrant({ input, organizacaoId, concedidoPorId, enderecoIp, userAgent }: TUpdateAccessGrantParams) {
	const principal = await db.query.accessPrincipals.findFirst({
		where: and(eq(accessPrincipals.id, input.principalId), eq(accessPrincipals.organizacaoId, organizacaoId)),
		with: { cliente: true },
	});
	if (!principal) throw new createHttpError.NotFound("Dispositivo não encontrado.");

	if (input.acao === "CONCEDER") {
		if (principal.status !== "ATIVO" || principal.dataRevogacao) throw new createHttpError.BadRequest("Dispositivo revogado ou inativo.");
		if (input.scope.startsWith("platform:")) {
			throw new createHttpError.BadRequest("Permissões de plataforma não podem ser concedidas a conexões de organização.");
		}
		// O teto do cliente continua valendo depois do enrollment.
		if (!principal.cliente.escoposPermitidos.includes(input.scope)) {
			throw new createHttpError.BadRequest("Permissão fora do teto da aplicação cliente deste dispositivo.");
		}

		// Re-concessão limpa data_revogacao em vez de criar linha nova (unique index principal+scope).
		await db
			.insert(accessGrants)
			.values({ principalId: principal.id, scope: input.scope, concedidoPorId })
			.onConflictDoUpdate({
				target: [accessGrants.principalId, accessGrants.scope],
				set: { dataRevogacao: null, concedidoPorId },
			});

		await recordAccessEvent({
			tipo: "SCOPE_CONCEDIDO",
			organizacaoId,
			principalId: principal.id,
			enderecoIp,
			userAgent,
			metadados: { scope: input.scope },
		});
		return { data: { principalId: principal.id, scope: input.scope }, message: "Permissão concedida com sucesso." };
	}

	// A linha do principal fica travada enquanto a política é recalculada: o PATCH da política
	// (/api/access/principals) trava a mesma linha, então nenhum dos dois grava sobre um estado
	// lido antes do outro — uma autonomia rebaixada aqui não volta por uma escrita concorrente.
	const { previousAutonomyPolicy, nextPolicy, autonomyDowngraded } = await db.transaction(async (tx) => {
		const [locked] = await tx
			.select({ politicaAutonomia: accessPrincipals.politicaAutonomia })
			.from(accessPrincipals)
			.where(eq(accessPrincipals.id, principal.id))
			.for("update");
		if (!locked) throw new createHttpError.NotFound("Dispositivo não encontrado.");

		const [revoked] = await tx
			.update(accessGrants)
			.set({ dataRevogacao: new Date() })
			.where(and(eq(accessGrants.principalId, principal.id), eq(accessGrants.scope, input.scope), isNull(accessGrants.dataRevogacao)))
			.returning({ id: accessGrants.id });
		if (!revoked) throw new createHttpError.BadRequest("Permissão já revogada ou nunca concedida a este dispositivo.");

		const previous = normalizeAgentAutonomyPolicy(locked.politicaAutonomia);
		const sanitized = sanitizeAutonomyPolicyOnScopeRevocation(previous, input.scope);
		const downgraded = sanitized.changed && principal.tipo === "CONTA_SERVICO";
		if (downgraded) {
			await tx
				.update(accessPrincipals)
				.set({ politicaAutonomia: sanitized.nextPolicy, dataAtualizacao: new Date() })
				.where(eq(accessPrincipals.id, principal.id));
		}
		return { previousAutonomyPolicy: previous, nextPolicy: sanitized.nextPolicy, autonomyDowngraded: downgraded };
	});

	await recordAccessEvent({
		tipo: "SCOPE_REMOVIDO",
		organizacaoId,
		principalId: principal.id,
		enderecoIp,
		userAgent,
		metadados: { scope: input.scope },
	});
	if (autonomyDowngraded) {
		await recordAccessEvent({
			tipo: "POLITICA_AUTONOMIA_ATUALIZADA",
			organizacaoId,
			principalId: principal.id,
			enderecoIp,
			userAgent,
			metadados: {
				alteradaPorUsuarioId: concedidoPorId,
				motivo: "SCOPE_REVOGADO",
				scopeRevogado: input.scope,
				anterior: previousAutonomyPolicy,
				nova: nextPolicy,
			},
		});
	}
	return { data: { principalId: principal.id, scope: input.scope }, message: "Permissão revogada com sucesso." };
}
export type TUpdateAccessGrantOutput = Awaited<ReturnType<typeof updateAccessGrant>>;

async function updateAccessGrantRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	if (!session.membership.permissoes.empresa.editar)
		throw new createHttpError.Forbidden("Você não possui permissão para gerenciar dispositivos da organização.");

	const { enderecoIp, userAgent } = getRequestClientInfo(request);
	const input = UpdateAccessGrantInputSchema.parse(await request.json());
	const result = await updateAccessGrant({
		input,
		organizacaoId: session.membership.organizacao.id,
		concedidoPorId: session.user.id,
		enderecoIp,
		userAgent,
	});
	return NextResponse.json(result);
}

export const PATCH = appApiHandler({ PATCH: updateAccessGrantRoute });
