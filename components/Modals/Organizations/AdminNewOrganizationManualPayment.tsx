"use client";

import type { TCreateOrganizationManualPaymentInput } from "@/app/api/admin/organizations/manual-payments/route";
import DateInput from "@/components/Inputs/DateInput";
import NumberInput from "@/components/Inputs/NumberInput";
import SelectInput from "@/components/Inputs/SelectInput";
import TextareaInput from "@/components/Inputs/TextareaInput";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { getErrorMessage } from "@/lib/errors";
import { formatDateForInputValue, formatDateOnInputChange } from "@/lib/formatting";
import { createOrganizationManualPayment } from "@/lib/mutations/admin";
import { MANUAL_PAYMENT_METHOD_LABELS, suggestManualPaymentPeriod } from "@/lib/subscriptions/manual-billing";
import { ManualPaymentMethodEnum, type TManualPaymentMethodEnum } from "@/schemas/enums";
import { useInternalOrganizationManualPaymentState } from "@/state-hooks/use-internal-organization-manual-payment-state";
import { useMutation } from "@tanstack/react-query";
import dayjs from "dayjs";
import { CalendarRange, Receipt } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type AdminNewOrganizationManualPaymentProps = {
	organizationId: string;
	/** Fim do período já pago por pagamentos manuais: o próximo continua dele. */
	currentPaidEnd: Date | null;
	closeModal: () => void;
	callbacks?: {
		onMutate?: (variables: TCreateOrganizationManualPaymentInput) => void;
		onSuccess?: () => void;
		onError?: (error: Error) => void;
		onSettled?: () => void;
	};
};

const PAYMENT_METHOD_OPTIONS = ManualPaymentMethodEnum.options.map((method, index) => ({
	id: index,
	value: method,
	label: MANUAL_PAYMENT_METHOD_LABELS[method],
}));

export function AdminNewOrganizationManualPayment({ organizationId, currentPaidEnd, closeModal, callbacks }: AdminNewOrganizationManualPaymentProps) {
	// O período sugerido sai uma vez, na abertura: depois, as datas são do admin.
	const [initialState] = useState(() => {
		const paymentDate = new Date();
		return {
			payment: {
				valor: 0,
				meioPagamento: "BOLETO" as const,
				dataVencimento: null,
				dataPagamento: paymentDate,
				...suggestManualPaymentPeriod({ currentPaidEnd, paymentDate }),
				observacao: null,
			},
		};
	});
	const { state, updatePayment } = useInternalOrganizationManualPaymentState({ initialState });
	const { payment } = state;

	const { mutate, isPending } = useMutation({
		mutationKey: ["create-organization-manual-payment", organizationId],
		mutationFn: createOrganizationManualPayment,
		onMutate: (variables) => callbacks?.onMutate?.(variables),
		onSuccess: (data) => {
			callbacks?.onSuccess?.();
			toast.success(data.message);
			closeModal();
		},
		onError: (error) => {
			callbacks?.onError?.(error);
			toast.error(getErrorMessage(error));
		},
		onSettled: () => callbacks?.onSettled?.(),
	});

	const periodDays = dayjs(payment.periodoFim).diff(dayjs(payment.periodoInicio), "day") + 1;

	return (
		<ResponsiveMenu
			menuTitle="REGISTRAR PAGAMENTO"
			menuDescription="Lance um pagamento recebido fora do Stripe. O acesso da organização passa a valer até o fim do período coberto."
			menuActionButtonText="REGISTRAR"
			menuCancelButtonText="CANCELAR"
			actionFunction={() => mutate({ organizationId, payment })}
			actionIsLoading={isPending}
			stateIsLoading={false}
			stateError={null}
			closeMenu={closeModal}
			dialogVariant="md"
		>
			<ResponsiveMenuSection title="PAGAMENTO" icon={<Receipt className="h-4 w-4 min-h-4 min-w-4" />}>
				<div className="flex w-full flex-col gap-3 lg:flex-row">
					<NumberInput
						label="VALOR (R$)"
						placeholder="Preencha o valor pago..."
						value={payment.valor}
						handleChange={(value) => updatePayment({ valor: value })}
						required
					/>
					<SelectInput
						label="MEIO DE PAGAMENTO"
						value={payment.meioPagamento}
						options={PAYMENT_METHOD_OPTIONS}
						resetOptionLabel="Selecione o meio"
						handleChange={(value) => updatePayment({ meioPagamento: value as TManualPaymentMethodEnum })}
						onReset={() => updatePayment({ meioPagamento: "BOLETO" })}
						required
					/>
				</div>
				<div className="flex w-full flex-col gap-3 lg:flex-row">
					<DateInput
						label="DATA DO PAGAMENTO"
						value={formatDateForInputValue(payment.dataPagamento)}
						handleChange={(value) => {
							const date = formatDateOnInputChange(value, "date");
							if (date) updatePayment({ dataPagamento: date });
						}}
						required
					/>
					<DateInput
						label="VENCIMENTO (OPCIONAL)"
						value={formatDateForInputValue(payment.dataVencimento)}
						handleChange={(value) => updatePayment({ dataVencimento: formatDateOnInputChange(value, "date") })}
					/>
				</div>
				<TextareaInput
					label="OBSERVAÇÃO"
					placeholder="Ex.: boleto nº, competência, combinado com o cliente..."
					value={payment.observacao ?? ""}
					handleChange={(value) => updatePayment({ observacao: value })}
				/>
			</ResponsiveMenuSection>

			<ResponsiveMenuSection title="PERÍODO COBERTO" icon={<CalendarRange className="h-4 w-4 min-h-4 min-w-4" />}>
				<p className="text-xs text-muted-foreground">
					{currentPaidEnd
						? `Sugestão: continua do último período pago (até ${dayjs(currentPaidEnd).format("DD/MM/YYYY")}).`
						: "Sugestão: primeiro pagamento, a partir do dia do pagamento."}{" "}
					Ajuste se o boleto cobrir outro período.
				</p>
				<div className="flex w-full flex-col gap-3 lg:flex-row">
					<DateInput
						label="INÍCIO"
						value={formatDateForInputValue(payment.periodoInicio)}
						handleChange={(value) => {
							const date = formatDateOnInputChange(value, "date", "start");
							if (date) updatePayment({ periodoInicio: date });
						}}
						required
					/>
					<DateInput
						label="FIM"
						value={formatDateForInputValue(payment.periodoFim)}
						handleChange={(value) => {
							const date = formatDateOnInputChange(value, "date", "end");
							if (date) updatePayment({ periodoFim: date });
						}}
						required
					/>
				</div>
				<p className="text-xs font-medium text-foreground/80">
					{periodDays > 0 ? `${periodDays} dia${periodDays !== 1 ? "s" : ""} de acesso.` : "O fim precisa ser depois do início."}
				</p>
			</ResponsiveMenuSection>
		</ResponsiveMenu>
	);
}
