import { appApiHandler } from "@/lib/app-api";
import { assertCronAuthorized } from "@/lib/cron/assert-cron-authorized";
import { getErrorMessage } from "@/lib/errors";
import { notifyFiscalPendingDigest } from "@/lib/fiscal/notifications";
import { getFiscalPendingSummary } from "@/lib/fiscal/pending";
import { db } from "@/services/drizzle";
import { NextRequest, NextResponse } from "next/server";

// Paused on 2026-12-01: the daily e-mail read as spam to the stores. The cron stays scheduled and
// returns without sending until a better delivery (frequency, recipients, threshold) is decided.
// Pending work is still surfaced by the sidebar badge and the Pendências tab.
const FISCAL_PENDING_DIGEST_ENABLED = false;

/**
 * Resumo diario de pendencias fiscais por organizacao com fiscal configurado. Roda uma vez ao dia
 * (vercel.json); quem nao tem pendencia nao recebe nada.
 */
async function sendFiscalPendingDigestRoute(_request: NextRequest) {
	if (!FISCAL_PENDING_DIGEST_ENABLED) {
		return NextResponse.json({
			data: { organizacoes: 0, enviados: 0, falhas: [] },
			message: "Resumo fiscal de pendências desabilitado temporariamente.",
		});
	}

	const organizations = await db.query.organizations.findMany({
		where: (fields, operators) => operators.isNotNull(fields.fiscalConfiguracao),
		columns: { id: true, nome: true, fiscalConfiguracao: true, fiscalProvedor: true },
	});

	let enviados = 0;
	const falhas: Array<{ organizacaoId: string; erro: string }> = [];
	for (const organization of organizations) {
		try {
			const summary = await getFiscalPendingSummary({ organizationId: organization.id, provider: organization.fiscalProvedor });
			const result = await notifyFiscalPendingDigest({ organization, summary });
			if (result.sent) enviados += 1;
		} catch (error) {
			falhas.push({ organizacaoId: organization.id, erro: getErrorMessage(error) });
		}
	}

	return NextResponse.json({
		data: { organizacoes: organizations.length, enviados, falhas },
		message: `Resumo fiscal enviado para ${enviados} organização(ões); ${falhas.length} falha(s).`,
	});
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = appApiHandler({
	GET: async (req) => {
		assertCronAuthorized(req);
		return sendFiscalPendingDigestRoute(req);
	},
});
