import { appApiHandler } from "@/lib/app-api";
import { assertCronAuthorized } from "@/lib/cron/assert-cron-authorized";
import { processPaymentCharges } from "@/lib/payment-charges/worker";
import { NextResponse, type NextRequest } from "next/server";

async function processRoute(request: NextRequest) {
	assertCronAuthorized(request);
	return NextResponse.json({ data: await processPaymentCharges(), message: "Cobranças processadas com sucesso." });
}
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const GET = appApiHandler({ GET: processRoute });
