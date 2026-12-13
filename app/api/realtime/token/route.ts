import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { buildRealtimeTokenClaims, signRealtimeToken } from "@/lib/realtime/token";
import createHttpError from "http-errors";
import { NextResponse } from "next/server";

// ============= GET - Token do Realtime =============

async function getRealtimeToken({ session }: { session: TAuthUserSession }) {
	const secret = process.env.SUPABASE_JWT_SECRET;
	if (!secret) throw new createHttpError.ServiceUnavailable("Atualização em tempo real indisponível.");

	const claims = buildRealtimeTokenClaims({ session, nowSeconds: Math.floor(Date.now() / 1000) });
	if (!claims) throw new createHttpError.BadRequest("Você precisa estar vinculado a uma organização.");

	return {
		data: {
			token: signRealtimeToken({ claims, secret }),
			organizacaoId: claims.organizacao_id,
			expiraEm: new Date(claims.exp * 1000).toISOString(),
		},
		message: "Token de tempo real emitido com sucesso.",
	};
}
export type TGetRealtimeTokenOutput = Awaited<ReturnType<typeof getRealtimeToken>>;

async function getRealtimeTokenRoute() {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você precisa estar autenticado.");
	const result = await getRealtimeToken({ session });
	return NextResponse.json(result, { status: 200, headers: { "Cache-Control": "no-store" } });
}

export const GET = appApiHandler({ GET: getRealtimeTokenRoute });
