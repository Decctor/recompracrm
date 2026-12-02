"use client";

import CheckboxInput from "@/components/Inputs/CheckboxInput";
import DateInput from "@/components/Inputs/DateInput";
import TextareaInput from "@/components/Inputs/TextareaInput";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { Button } from "@/components/ui/button";
import { formatDateForInputValue, formatDateOnInputChange } from "@/lib/formatting";
import { grantRequiresReason } from "@/lib/subscriptions/manual-billing";
import type { TOrganizationSubscriptionAccessState, TUseInternalOrganizationSubscriptionAccessState } from "@/state-hooks/use-internal-organization-subscription-access-state";
import dayjs from "dayjs";
import { Gift } from "lucide-react";

type AdminOrganizationSubscriptionAccessGrantBlockProps = {
	access: TOrganizationSubscriptionAccessState["access"];
	updateAccess: TUseInternalOrganizationSubscriptionAccessState["updateAccess"];
	/** Quem mexeu na concessão por último, do registro salvo. */
	lastChange: { autorNome: string | null; data: Date | string | null };
};

export default function AdminOrganizationSubscriptionAccessGrantBlock({ access, updateAccess, lastChange }: AdminOrganizationSubscriptionAccessGrantBlockProps) {
	const reasonRequired = grantRequiresReason(access);
	const setCourtesyEnd = (date: dayjs.Dayjs) => updateAccess({ assinaturaCortesiaFim: date.endOf("day").toDate() });

	return (
		<ResponsiveMenuSection title="ISENÇÃO E CORTESIA" icon={<Gift className="h-4 w-4 min-h-4 min-w-4" />}>
			<p className="text-xs text-muted-foreground">
				Libera o acesso sem cobrança, mesmo com a assinatura cancelada no Stripe. A isenção não expira; a cortesia vale até a data.
			</p>

			<CheckboxInput
				checked={access.assinaturaIsenta}
				labelTrue="ISENTA DE COBRANÇA"
				labelFalse="ISENTA DE COBRANÇA"
				description="Conta interna, parceiro ou caso especial: entra sempre, sem teste nem assinatura."
				justify="justify-start"
				handleChange={(value) => updateAccess({ assinaturaIsenta: value })}
			/>

			<div className="flex flex-col gap-2">
				<DateInput
					label="CORTESIA ATÉ"
					value={formatDateForInputValue(access.assinaturaCortesiaFim)}
					handleChange={(value) => updateAccess({ assinaturaCortesiaFim: formatDateOnInputChange(value, "date", "end") })}
				/>
				<div className="flex flex-wrap gap-2">
					<Button type="button" variant="outline" size="sm" onClick={() => setCourtesyEnd(dayjs().endOf("month"))}>
						Fim do mês
					</Button>
					<Button type="button" variant="outline" size="sm" onClick={() => setCourtesyEnd(dayjs().endOf("year"))}>
						Fim do ano
					</Button>
					<Button type="button" variant="outline" size="sm" onClick={() => setCourtesyEnd(dayjs().add(30, "day"))}>
						+30 dias
					</Button>
					{access.assinaturaCortesiaFim ? (
						<Button type="button" variant="ghost" size="sm" onClick={() => updateAccess({ assinaturaCortesiaFim: null })}>
							Remover cortesia
						</Button>
					) : null}
				</div>
			</div>

			<TextareaInput
				label="MOTIVO"
				placeholder="Ex.: cancelou em 12/2026, acesso mantido até o fim do ano como brinde."
				value={access.assinaturaConcessaoMotivo ?? ""}
				handleChange={(value) => updateAccess({ assinaturaConcessaoMotivo: value })}
				required={reasonRequired}
			/>
			{lastChange.data ? (
				<p className="text-xs text-muted-foreground">
					Última alteração{lastChange.autorNome ? ` por ${lastChange.autorNome}` : ""} em {dayjs(lastChange.data).format("DD/MM/YYYY")}.
				</p>
			) : null}
		</ResponsiveMenuSection>
	);
}
