import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function hashPaymentChargeToken(token: string) {
	return createHash("sha256").update(token).digest("hex");
}
export function createPaymentChargeToken() {
	const token = randomBytes(32).toString("base64url");
	return { token, hash: hashPaymentChargeToken(token) };
}
export function verifyPaymentChargeToken(token: string, hash: string) {
	const expected = Buffer.from(hash, "hex");
	const actual = Buffer.from(hashPaymentChargeToken(token), "hex");
	return expected.length === actual.length && timingSafeEqual(expected, actual);
}
