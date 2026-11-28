import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { encryptIntegrationSecret, decryptIntegrationSecret } from "./secrets";

test("AES-GCM encrypts uniquely, round-trips Unicode and empty strings, and authenticates data", () => {
	const original = process.env.INTEGRATION_SECRETS_KEY;
	try {
		process.env.INTEGRATION_SECRETS_KEY = randomBytes(32).toString("base64");
		for (const value of ["", "chave secreta çã🔐", "-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----"]) {
			const encrypted = encryptIntegrationSecret(value);
			assert.equal(encrypted.versao, 1);
			assert.equal(decryptIntegrationSecret(encrypted), value);
			assert.notEqual(encryptIntegrationSecret(value).cifra, encrypted.cifra);
			const bytes = Buffer.from(encrypted.cifra, "base64");
			bytes[12] ^= 1;
			assert.throws(() => decryptIntegrationSecret({ versao: 1, cifra: bytes.toString("base64") }));
		}
		const encrypted = encryptIntegrationSecret("secret");
		process.env.INTEGRATION_SECRETS_KEY = randomBytes(32).toString("base64");
		assert.throws(() => decryptIntegrationSecret(encrypted));
		for (const invalid of ["", "invalid", randomBytes(16).toString("base64")]) {
			process.env.INTEGRATION_SECRETS_KEY = invalid;
			assert.throws(() => encryptIntegrationSecret("secret"), /INTEGRATION_SECRETS_KEY/);
		}
		delete process.env.INTEGRATION_SECRETS_KEY;
		assert.throws(() => encryptIntegrationSecret("secret"), /INTEGRATION_SECRETS_KEY/);
		assert.throws(() => decryptIntegrationSecret({ versao: 1, cifra: "broken" }));
		assert.throws(() => decryptIntegrationSecret({ versao: 2, cifra: "" } as never), /Versão/);
	} finally {
		if (original === undefined) delete process.env.INTEGRATION_SECRETS_KEY;
		else process.env.INTEGRATION_SECRETS_KEY = original;
	}
});
