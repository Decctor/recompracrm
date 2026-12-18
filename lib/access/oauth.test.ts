import assert from "node:assert/strict";
import test from "node:test";
import { AGENT_MUTATION_ACCESS_SCOPES, AGENT_READ_ACCESS_SCOPES, NATIVE_ACCESS_CLIENTS } from "./clients-catalog";
import {
	getAvailableOauthOrgMutationScopes,
	isValidOauthRedirectUri,
	OAUTH_SUPPORTED_SCOPES,
	resolveAccessClientCodigoForRedirectUris,
	resolveOauthOrganizationScopes,
	verifyPkceS256Challenge,
} from "./oauth";

test("redirect uri validation requires https except loopback and rejects fragments", () => {
	assert.ok(isValidOauthRedirectUri("https://claude.ai/api/mcp/auth_callback"));
	assert.ok(isValidOauthRedirectUri("http://localhost:33418/callback"));
	assert.ok(isValidOauthRedirectUri("http://127.0.0.1:8080/callback"));
	assert.ok(!isValidOauthRedirectUri("http://example.com/callback"));
	assert.ok(!isValidOauthRedirectUri("https://example.com/callback#fragment"));
	assert.ok(!isValidOauthRedirectUri("custom-scheme://callback"));
	assert.ok(!isValidOauthRedirectUri("not a url"));
});

test("known redirect hosts map to catalog applications, everything else falls back to the generic client", () => {
	assert.equal(resolveAccessClientCodigoForRedirectUris(["https://claude.ai/api/mcp/auth_callback"]), "AGENT_CLAUDE");
	assert.equal(resolveAccessClientCodigoForRedirectUris(["https://claude.com/api/callback"]), "AGENT_CLAUDE");
	assert.equal(resolveAccessClientCodigoForRedirectUris(["https://chatgpt.com/connector_platform_oauth_redirect"]), "AGENT_CHATGPT");
	assert.equal(resolveAccessClientCodigoForRedirectUris(["https://cursor.com/oauth/callback"]), "AGENT_MCP");
	assert.equal(resolveAccessClientCodigoForRedirectUris(["http://localhost:3000/callback"]), "AGENT_MCP");
	// A sub-host of a known domain still counts; a lookalike suffix does not.
	assert.equal(resolveAccessClientCodigoForRedirectUris(["https://connectors.claude.ai/callback"]), "AGENT_CLAUDE");
	assert.equal(resolveAccessClientCodigoForRedirectUris(["https://evilclaude.ai/callback"]), "AGENT_MCP");
});

test("pkce s256 verification matches the RFC 7636 appendix B vector and rejects a wrong verifier", () => {
	const codeVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
	const codeChallenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
	assert.ok(verifyPkceS256Challenge({ codeVerifier, codeChallenge }));
	assert.ok(!verifyPkceS256Challenge({ codeVerifier: `${codeVerifier}x`, codeChallenge }));
});

test("oauth self-service never offers pii or platform scopes", () => {
	assert.ok(OAUTH_SUPPORTED_SCOPES.length > 0);
	assert.ok(OAUTH_SUPPORTED_SCOPES.every((scope) => scope !== "agent:clients:pii" && !scope.startsWith("platform:")));
});

test("oauth de organização nunca concede escopos de mutação silenciosamente e respeita opt-in explícito e teto do cliente", () => {
	const claudeCeiling = NATIVE_ACCESS_CLIENTS.find((c) => c.codigo === "AGENT_CLAUDE")!.escoposPermitidos;
	const genericCeiling = NATIVE_ACCESS_CLIENTS.find((c) => c.codigo === "AGENT_MCP")!.escoposPermitidos;

	// Sem scope pedido nem opt-in: apenas leitura.
	const defaultScopes = resolveOauthOrganizationScopes({ requestedScope: null, clientAllowedScopes: claudeCeiling });
	assert.deepEqual(defaultScopes, AGENT_READ_ACCESS_SCOPES);
	assert.ok(defaultScopes.every((scope) => !AGENT_MUTATION_ACCESS_SCOPES.includes(scope as never)));

	// Com opt-in explícito no consentimento: adiciona apenas os scopes marcados pelo usuário.
	const withOptIn = resolveOauthOrganizationScopes({
		requestedScope: null,
		selectedMutationScopes: ["agent:campaigns:write", "agent:campaigns:activate"],
		clientAllowedScopes: claudeCeiling,
	});
	assert.ok(withOptIn.includes("agent:campaigns:write"));
	assert.ok(withOptIn.includes("agent:campaigns:activate"));
	assert.ok(!withOptIn.includes("agent:message-templates:submit"));
	assert.ok(!withOptIn.includes("agent:clients:pii"));
	assert.ok(!withOptIn.some((scope) => scope.startsWith("platform:")));

	// Cliente desconhecido (AGENT_MCP) não oferece mutações e recusa qualquer tentativa de opt-in.
	assert.deepEqual(getAvailableOauthOrgMutationScopes(genericCeiling), []);
	assert.throws(
		() =>
			resolveOauthOrganizationScopes({
				requestedScope: null,
				selectedMutationScopes: ["agent:campaigns:activate"],
				clientAllowedScopes: genericCeiling,
			}),
		/não suportadas/i,
	);

	// Escopos fora da lista de opt-in de organização (PII, plataforma, conciliação) são recusados.
	for (const forbidden of ["agent:clients:pii", "platform:organizations:read", "agent:finances:reconcile"]) {
		assert.throws(
			() =>
				resolveOauthOrganizationScopes({
					requestedScope: null,
					selectedMutationScopes: [forbidden],
					clientAllowedScopes: claudeCeiling,
				}),
			/não suportadas/i,
		);
	}
});
