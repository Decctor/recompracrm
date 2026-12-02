"use client";

import type { TGetOrganizationSubscriptionAccessOutput } from "@/app/api/admin/organizations/subscription-access/route";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { SUBSCRIPTION_ACCESS_TONE_CLASSES, describeSubscriptionAccess } from "@/lib/subscriptions/access-labels";
import { cn } from "@/lib/utils";
import dayjs from "dayjs";
import { ShieldCheck } from "lucide-react";

type TSubscriptionAccessData = TGetOrganizationSubscriptionAccessOutput["data"];

type AdminOrganizationSubscriptionAccessSummaryBlockProps = {
	organization: TSubscriptionAccessData["organizacao"];
	access: TSubscriptionAccessData["acesso"];
};

// `dayjs` direto, sem `formatDateAsLocale`: aquele soma 3 horas, e as datas de fim aqui são 23:59 —
// o fim de 31/12 sairia como 01/01.
function formatDate(date: Date | string | null) {
	return date ? dayjs(date).format("DD/MM/YYYY") : "—";
}

export default function AdminOrganizationSubscriptionAccessSummaryBlock({ organization, access }: AdminOrganizationSubscriptionAccessSummaryBlockProps) {
	const { label, tone } = describeSubscriptionAccess({
		motivo: access.motivo,
		diasRestantes: access.diasRestantes,
		assinaturaCobranca: organization.assinaturaCobranca,
		stripeSubscriptionStatus: organization.stripeSubscriptionStatus,
	});

	const rows = [
		{ label: "Status no Stripe", value: organization.stripeSubscriptionStatus ?? "sem assinatura" },
		{ label: "Pago pelo Stripe até", value: formatDate(organization.assinaturaPeriodoPagoFim) },
		{ label: "Pago manualmente até", value: formatDate(organization.assinaturaManualPagoFim) },
		{ label: "Teste", value: `${formatDate(organization.periodoTesteInicio)} a ${formatDate(organization.periodoTesteFim)}` },
	];

	return (
		<ResponsiveMenuSection title="SITUAÇÃO ATUAL" icon={<ShieldCheck className="h-4 w-4 min-h-4 min-w-4" />}>
			<div className="flex flex-wrap items-center gap-2">
				<span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold tracking-tight", SUBSCRIPTION_ACCESS_TONE_CLASSES[tone])}>
					{label}
				</span>
				<span className="text-xs text-muted-foreground">{access.ativo ? "Entra no app normalmente." : "Cai no paywall ao entrar."}</span>
			</div>
			<dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
				{rows.map((row) => (
					<div key={row.label} className="flex items-baseline justify-between gap-2 border-b border-border/60 py-1">
						<dt className="text-muted-foreground">{row.label}</dt>
						<dd className="font-medium tabular-nums text-foreground/80">{row.value}</dd>
					</div>
				))}
			</dl>
			<p className="text-xs text-muted-foreground">Reflete o que está salvo. Alterações abaixo valem depois de salvar.</p>
		</ResponsiveMenuSection>
	);
}
