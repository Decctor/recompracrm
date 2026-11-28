import "server-only";
import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { readIntegrationSecretsKey } from "@/lib/integrations/secrets";

export function hashPaymentChargeToken(token: string) {
	return createHash("sha256").update(token).digest("hex");
}
/** Domain-separated from the AES key; never expose or persist the derived signing key. */
export function getPaymentChargeToken(chargeId: string) {
	const key = Buffer.from(hkdfSync("sha256", readIntegrationSecretsKey(), Buffer.alloc(0), "payment-charge-link-key:v1", 32));
	return createHmac("sha256", key).update(`payment-charge-link:v1:${chargeId}`).digest("base64url");
}

export function buildPaymentChargePublicUrl(chargeId: string) {
	// Same canonical origin resolution as absoluteUrl and OAuth redirects.
	return new URL(`/pagamento/${getPaymentChargeToken(chargeId)}`, process.env.NEXT_PUBLIC_APP_URL).href;
}
export function verifyPaymentChargeToken(token: string, hash: string) {
	const expected = Buffer.from(hash, "hex");
	const actual = Buffer.from(hashPaymentChargeToken(token), "hex");
	return expected.length === actual.length && timingSafeEqual(expected, actual);
}
