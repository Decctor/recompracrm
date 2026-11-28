import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { TEncryptedSecret } from "@/schemas/payment-charges";

export type { TEncryptedSecret } from "@/schemas/payment-charges";

export function readIntegrationSecretsKey() {
	const encoded = process.env.INTEGRATION_SECRETS_KEY;
	if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
		throw new Error("INTEGRATION_SECRETS_KEY deve conter uma chave de 32 bytes em base64.");
	}
	const key = Buffer.from(encoded, "base64");
	if (key.length !== 32 || key.toString("base64") !== encoded) throw new Error("INTEGRATION_SECRETS_KEY inválida: esperados 32 bytes em base64.");
	return key;
}

/** v1 packs nonce (12), authentication tag (16), then ciphertext, all in base64. */
export function encryptIntegrationSecret(secret: string): TEncryptedSecret {
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", readIntegrationSecretsKey(), iv);
	cipher.setAAD(Buffer.from("integration-secret:v1"));
	const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
	return { versao: 1, cifra: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64") };
}

export function decryptIntegrationSecret(secret: TEncryptedSecret): string {
	if (secret.versao !== 1) throw new Error("Versão de segredo de integração não suportada.");
	const payload = Buffer.from(secret.cifra, "base64");
	if (payload.length < 28 || payload.toString("base64") !== secret.cifra) throw new Error("Segredo de integração cifrado inválido.");
	const decipher = createDecipheriv("aes-256-gcm", readIntegrationSecretsKey(), payload.subarray(0, 12));
	decipher.setAAD(Buffer.from("integration-secret:v1"));
	decipher.setAuthTag(payload.subarray(12, 28));
	return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]).toString("utf8");
}
