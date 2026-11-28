import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { isPaymentChargesEnabled } from "@/lib/payment-charges/release";
import createHttpError from "http-errors";
import { NextResponse } from "next/server";

// 1. Input: none — the organization comes from the session.

// 2. Service
async function getPaymentChargesAvailability({ organizationId }: { organizationId: string }) {
	return { data: { enabled: isPaymentChargesEnabled(organizationId) }, message: "Disponibilidade consultada com sucesso." };
}
export type TGetPaymentChargesAvailabilityOutput = Awaited<ReturnType<typeof getPaymentChargesAvailability>>;

// 3. Route handler
async function getRoute() {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você não está autenticado.");
	return NextResponse.json(await getPaymentChargesAvailability({ organizationId: session.membership.organizacao.id }));
}

// 4. Export
export const GET = appApiHandler({ GET: getRoute });
