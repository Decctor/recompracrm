import { createHmac } from "node:crypto";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { hasChatPermission } from "@/lib/chats/access";

/**
 * Token do Realtime do Supabase para o navegador.
 *
 * O app autentica com Lucia, não com o Supabase Auth, então o Realtime não tem de quem tirar a
 * organização. Este token é um JWT HS256 assinado com o JWT secret do projeto (o mesmo que assina
 * a chave anon), com role `authenticated` e duas claims que as policies de
 * `drizzle/0184_chats_realtime_rls.sql` leem:
 * - `organizacao_id`: só linhas da organização do membro;
 * - `atendimentos`: as tabelas de conversa exigem o recurso do Hub + atendimentos.visualizar,
 *   a mesma regra de `assertChatAccess`. Solicitações do POI exigem só o vínculo.
 *
 * Curto de propósito: o mesmo token abre o PostgREST para essas linhas, e trocar de permissão ou
 * de organização tem de valer logo. O cliente renova antes de vencer.
 */
export const REALTIME_TOKEN_TTL_SECONDS = 60 * 60;

export type TRealtimeTokenClaims = {
	role: "authenticated";
	aud: "authenticated";
	iss: "recompracrm";
	sub: string;
	organizacao_id: string;
	atendimentos: boolean;
	iat: number;
	exp: number;
};

export function buildRealtimeTokenClaims({ session, nowSeconds }: { session: TAuthUserSession; nowSeconds: number }): TRealtimeTokenClaims | null {
	const organizacaoId = session.membership?.organizacao.id;
	if (!organizacaoId) return null;
	const hubAccess = session.membership?.organizacao.configuracao?.recursos?.hubAtendimentos?.acesso ?? false;
	return {
		role: "authenticated",
		aud: "authenticated",
		iss: "recompracrm",
		sub: session.user.id,
		organizacao_id: organizacaoId,
		atendimentos: hubAccess && hasChatPermission({ session, permission: "visualizar" }),
		iat: nowSeconds,
		exp: nowSeconds + REALTIME_TOKEN_TTL_SECONDS,
	};
}

function base64Url(input: string | Buffer) {
	return Buffer.from(input).toString("base64url");
}

export function signRealtimeToken({ claims, secret }: { claims: TRealtimeTokenClaims; secret: string }) {
	const header = base64Url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
	const payload = base64Url(JSON.stringify(claims));
	const signature = createHmac("sha256", secret).update(`${header}.${payload}`).digest("base64url");
	return `${header}.${payload}.${signature}`;
}
