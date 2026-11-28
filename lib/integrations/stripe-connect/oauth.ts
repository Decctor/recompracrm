import { timingSafeEqual } from "node:crypto";

export const STRIPE_CONNECT_STATE_COOKIE = "stripe-connect-state";
export function verifyStripeConnectState(actual: string | null, expected: string | undefined, organizationId: string) {
	if (!actual || !expected) return false;
	const [state, organization] = expected.split(":");
	return (
		organization === organizationId &&
		Buffer.byteLength(actual) === Buffer.byteLength(state) &&
		timingSafeEqual(Buffer.from(actual), Buffer.from(state))
	);
}
