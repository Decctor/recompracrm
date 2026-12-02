"use client";

import type { TGetOrganizationSubscriptionAccessOutput } from "@/app/api/admin/organizations/subscription-access/route";
import SelectInput from "@/components/Inputs/SelectInput";
import { AdminNewOrganizationManualPayment } from "@/components/Modals/Organizations/AdminNewOrganizationManualPayment";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import { formatToMoney } from "@/lib/formatting";
import { deleteOrganizationManualPayment } from "@/lib/mutations/admin";
import { MANUAL_PAYMENT_METHOD_LABELS, SUBSCRIPTION_BILLING_MODE_LABELS } from "@/lib/subscriptions/manual-billing";
import { hasChargeableStripeSubscription } from "@/lib/subscriptions/stripe-status";
import { SubscriptionBillingModeEnum, type TSubscriptionBillingModeEnum } from "@/schemas/enums";
import type { TOrganizationSubscriptionAccessState, TUseInternalOrganizationSubscriptionAccessState } from "@/state-hooks/use-internal-organization-subscription-access-state";
import { useMutation } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Landmark, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type TSubscriptionAccessData = TGetOrganizationSubscriptionAccessOutput["data"];

type AdminOrganizationSubscriptionBillingBlockProps = {
	organizationId: string;
	access: TOrganizationSubscriptionAccessState["access"];
	updateAccess: TUseInternalOrganizationSubscriptionAccessState["updateAccess"];
	/** Registro salvo: pagamentos só entram numa organização já salva como cobrança manual. */
	savedOrganization: TSubscriptionAccessData["organizacao"];
	payments: TSubscriptionAccessData["pagamentos"];
	/** Recarrega o acesso depois de incluir ou excluir um pagamento. */
	onPaymentsChanged: () => void;
};

const BILLING_MODE_OPTIONS = SubscriptionBillingModeEnum.options.map((mode, index) => ({
	id: index,
	value: mode,
	label: SUBSCRIPTION_BILLING_MODE_LABELS[mode],
}));

// `dayjs` direto, sem `formatDateAsLocale` (que soma 3 horas e empurra o fim do dia para o dia seguinte).
const formatDate = (date: Date | string | null) => (date ? dayjs(date).format("DD/MM/YYYY") : "—");

export default function AdminOrganizationSubscriptionBillingBlock({
	organizationId,
	access,
	updateAccess,
	savedOrganization,
	payments,
	onPaymentsChanged,
}: AdminOrganizationSubscriptionBillingBlockProps) {
	const [newPaymentOpen, setNewPaymentOpen] = useState(false);
	const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

	const savedAsManual = savedOrganization.assinaturaCobranca === "MANUAL";
	const switchingToManualWithLiveStripe =
		access.assinaturaCobranca === "MANUAL" && !savedAsManual && hasChargeableStripeSubscription(savedOrganization.stripeSubscriptionStatus);

	const { mutate: deletePayment, isPending: isDeleting } = useMutation({
		mutationKey: ["delete-organization-manual-payment", organizationId],
		mutationFn: deleteOrganizationManualPayment,
		onSuccess: (data) => {
			toast.success(data.message);
			setPendingDeleteId(null);
			onPaymentsChanged();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	return (
		<ResponsiveMenuSection title="COBRANÇA" icon={<Landmark className="h-4 w-4 min-h-4 min-w-4" />}>
			<SelectInput
				label="FORMA DE COBRANÇA"
				value={access.assinaturaCobranca}
				options={BILLING_MODE_OPTIONS}
				resetOptionLabel="Selecione a forma de cobrança"
				handleChange={(value) => updateAccess({ assinaturaCobranca: value as TSubscriptionBillingModeEnum })}
				onReset={() => updateAccess({ assinaturaCobranca: "STRIPE" })}
			/>
			<p className="text-xs text-muted-foreground">
				Na cobrança manual, o checkout do Stripe fica bloqueado para a loja e o acesso vale até o fim do último período pago, com{" "}
				15 dias de carência antes do paywall.
			</p>
			{switchingToManualWithLiveStripe ? (
				<p className="text-xs font-medium text-destructive">
					A organização ainda tem uma assinatura cobrando no Stripe ({savedOrganization.stripeSubscriptionStatus}). Cancele-a antes de passar para
					cobrança manual, ou a loja pagaria duas vezes.
				</p>
			) : null}

			{access.assinaturaCobranca === "MANUAL" || payments.length > 0 ? (
				<div className="flex flex-col gap-2">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<span className="text-xs font-medium tracking-tight text-muted-foreground">
							PAGAMENTOS REGISTRADOS · PAGO ATÉ {formatDate(savedOrganization.assinaturaManualPagoFim)}
						</span>
						<Button type="button" variant="outline" size="sm" disabled={!savedAsManual} onClick={() => setNewPaymentOpen(true)}>
							<Plus className="h-3.5 w-3.5" />
							REGISTRAR PAGAMENTO
						</Button>
					</div>
					{!savedAsManual ? (
						<p className="text-xs text-muted-foreground">Salve a forma de cobrança como manual para registrar pagamentos.</p>
					) : null}

					{payments.length === 0 ? (
						<p className="rounded-lg border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground">Nenhum pagamento registrado.</p>
					) : (
						<ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
							{payments.map((payment) => (
								<li key={payment.id} className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
									<div className="flex min-w-0 flex-col gap-0.5">
										<span className="text-sm font-semibold tabular-nums">
											{formatToMoney(payment.valor)} · {MANUAL_PAYMENT_METHOD_LABELS[payment.meioPagamento]}
										</span>
										<span className="text-xs text-muted-foreground tabular-nums">
											Cobre {formatDate(payment.periodoInicio)} a {formatDate(payment.periodoFim)} · pago em {formatDate(payment.dataPagamento)}
											{payment.autor?.nome ? ` · por ${payment.autor.nome}` : ""}
										</span>
										{payment.observacao ? <span className="truncate text-xs text-foreground/70">{payment.observacao}</span> : null}
									</div>
									{pendingDeleteId === payment.id ? (
										<div className="flex shrink-0 items-center gap-1 self-end sm:self-auto">
											<Button
												type="button"
												variant="destructive"
												size="sm"
												disabled={isDeleting}
												onClick={() => deletePayment({ organizationId, paymentId: payment.id })}
											>
												CONFIRMAR EXCLUSÃO
											</Button>
											<Button type="button" variant="ghost" size="sm" disabled={isDeleting} onClick={() => setPendingDeleteId(null)}>
												MANTER
											</Button>
										</div>
									) : (
										<Button
											type="button"
											variant="ghost"
											size="icon-sm"
											className="shrink-0 self-end sm:self-auto"
											aria-label="Excluir pagamento"
											onClick={() => setPendingDeleteId(payment.id)}
										>
											<Trash2 className="h-3.5 w-3.5" />
										</Button>
									)}
								</li>
							))}
						</ul>
					)}
				</div>
			) : null}

			{newPaymentOpen ? (
				<AdminNewOrganizationManualPayment
					organizationId={organizationId}
					currentPaidEnd={savedOrganization.assinaturaManualPagoFim ? new Date(savedOrganization.assinaturaManualPagoFim) : null}
					closeModal={() => setNewPaymentOpen(false)}
					callbacks={{ onSuccess: onPaymentsChanged }}
				/>
			) : null}
		</ResponsiveMenuSection>
	);
}
