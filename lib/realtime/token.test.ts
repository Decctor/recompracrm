import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { buildRealtimeTokenClaims, REALTIME_TOKEN_TTL_SECONDS, signRealtimeToken } from "./token";

function session({ hub = true, visualizar = true, organizacaoId = "org-a" as string | null } = {}) {
	return {
		user: { id: "user-1" },
		membership: organizacaoId
			? {
					organizacao: { id: organizacaoId, configuracao: { recursos: { hubAtendimentos: { acesso: hub } } } },
					permissoes: { atendimentos: { visualizar } },
				}
			: null,
	} as unknown as TAuthUserSession;
}

describe("buildRealtimeTokenClaims", () => {
	it("carrega organização e acesso a atendimentos", () => {
		const claims = buildRealtimeTokenClaims({ session: session(), nowSeconds: 1000 });
		assert.deepEqual(claims, {
			role: "authenticated",
			aud: "authenticated",
			iss: "recompracrm",
			sub: "user-1",
			organizacao_id: "org-a",
			atendimentos: true,
			iat: 1000,
			exp: 1000 + REALTIME_TOKEN_TTL_SECONDS,
		});
	});

	it("nega atendimentos sem o recurso do Hub", () => {
		assert.equal(buildRealtimeTokenClaims({ session: session({ hub: false }), nowSeconds: 0 })?.atendimentos, false);
	});

	it("nega atendimentos sem atendimentos.visualizar", () => {
		assert.equal(buildRealtimeTokenClaims({ session: session({ visualizar: false }), nowSeconds: 0 })?.atendimentos, false);
	});

	it("não emite sem organização", () => {
		assert.equal(buildRealtimeTokenClaims({ session: session({ organizacaoId: null }), nowSeconds: 0 }), null);
	});
});

describe("signRealtimeToken", () => {
	it("gera um JWT HS256 que confere com o secret", () => {
		const claims = buildRealtimeTokenClaims({ session: session(), nowSeconds: 1000 });
		assert.ok(claims);
		const token = signRealtimeToken({ claims, secret: "segredo-de-teste" });
		const [header, payload, signature] = token.split(".");
		assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), { alg: "HS256", typ: "JWT" });
		assert.deepEqual(JSON.parse(Buffer.from(payload, "base64url").toString()), claims);
		assert.equal(signature, createHmac("sha256", "segredo-de-teste").update(`${header}.${payload}`).digest("base64url"));
		assert.notEqual(signRealtimeToken({ claims, secret: "outro" }).split(".")[2], signature);
	});
});
