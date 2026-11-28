import type { TPaymentChargeStatusEnum, TPaymentChargeOrderStatusEnum, TPaymentMethodEnum } from "@/schemas/enums";
import type { TPaymentChargeObservation } from "@/schemas/payment-charges";

export const OPEN_PAYMENT_CHARGE_STATUSES = ["ABERTA", "PAGA", "INCERTA"] as const;
export const OPEN_PAYMENT_CHARGE_ORDER_STATUSES = ["PENDENTE_REGISTRO", "REGISTRADO"] as const;
export function isOpenPaymentChargeStatus(status: TPaymentChargeStatusEnum) {
	return (OPEN_PAYMENT_CHARGE_STATUSES as readonly TPaymentChargeStatusEnum[]).includes(status);
}
export function isOpenPaymentChargeOrderStatus(status: TPaymentChargeOrderStatusEnum) {
	return (OPEN_PAYMENT_CHARGE_ORDER_STATUSES as readonly TPaymentChargeOrderStatusEnum[]).includes(status);
}

const CHARGE_TRANSITIONS: Record<TPaymentChargeStatusEnum, readonly TPaymentChargeStatusEnum[]> = {
	ABERTA: ["PAGA", "EXPIRADA", "CANCELADA", "INCERTA"],
	PAGA: ["CONSUMIDA", "INCERTA"],
	CONSUMIDA: ["ESTORNADA"],
	ESTORNADA: [],
	EXPIRADA: [],
	CANCELADA: [],
	INCERTA: [],
};
const ORDER_TRANSITIONS: Record<TPaymentChargeOrderStatusEnum, readonly TPaymentChargeOrderStatusEnum[]> = {
	// The registration response may have been lost: a subsequent query can already see payment.
	PENDENTE_REGISTRO: ["REGISTRADO", "PAGO", "EXPIRADO", "CANCELADO", "FALHOU"],
	REGISTRADO: ["PAGO", "EXPIRADO", "CANCELADO"],
	PAGO: ["ESTORNO_SOLICITADO", "ESTORNADO"],
	EXPIRADO: ["PAGO"],
	CANCELADO: ["PAGO"],
	FALHOU: [],
	ESTORNO_SOLICITADO: ["ESTORNADO"],
	ESTORNADO: [],
};
export function canTransitionPaymentCharge(from: TPaymentChargeStatusEnum, to: TPaymentChargeStatusEnum) {
	return CHARGE_TRANSITIONS[from].includes(to);
}
export function canTransitionPaymentChargeOrder(from: TPaymentChargeOrderStatusEnum, to: TPaymentChargeOrderStatusEnum) {
	return ORDER_TRANSITIONS[from].includes(to);
}
export type TPaymentChargeResolution<TStatus> =
	| { kind: "TRANSITION"; nextStatus: TStatus }
	| { kind: "NOOP" }
	| { kind: "CONFLICT"; pagamentoExcedente: boolean };

export function resolvePaymentChargeOrderObservation({
	status,
	observation,
}: {
	status: TPaymentChargeOrderStatusEnum;
	observation: TPaymentChargeObservation;
}): TPaymentChargeResolution<TPaymentChargeOrderStatusEnum> {
	if (status === observation.status) return { kind: "NOOP" };
	if (canTransitionPaymentChargeOrder(status, observation.status)) return { kind: "TRANSITION", nextStatus: observation.status };
	return { kind: "CONFLICT", pagamentoExcedente: false };
}

/** repeatedPayment must be derived from persisted evidence of this SAME provider order. */
export function resolvePaymentChargeObservation({
	status,
	valor,
	metodosAceitos,
	observation,
	repeatedPayment = false,
}: {
	status: TPaymentChargeStatusEnum;
	valor: number;
	metodosAceitos: readonly TPaymentMethodEnum[];
	observation: TPaymentChargeObservation;
	repeatedPayment?: boolean;
}): TPaymentChargeResolution<TPaymentChargeStatusEnum> {
	if (observation.status === "PAGO") {
		if (repeatedPayment) return { kind: "NOOP" };
		if (["PAGA", "CONSUMIDA", "CANCELADA", "EXPIRADA", "ESTORNADA"].includes(status)) return { kind: "CONFLICT", pagamentoExcedente: true };
		if (status !== "ABERTA") return { kind: "CONFLICT", pagamentoExcedente: false };
		const matches =
			Number.isFinite(observation.valorPago) &&
			observation.valorPago !== null &&
			Math.abs(observation.valorPago - valor) <= 0.005 &&
			observation.metodo !== null &&
			metodosAceitos.includes(observation.metodo) &&
			observation.metodo !== "A_DEFINIR";
		return { kind: "TRANSITION", nextStatus: matches ? "PAGA" : "INCERTA" };
	}
	if (observation.status === "ESTORNADO") {
		if (status === "ESTORNADA") return { kind: "NOOP" };
		return status === "CONSUMIDA" ? { kind: "TRANSITION", nextStatus: "ESTORNADA" } : { kind: "CONFLICT", pagamentoExcedente: false };
	}
	// An order's refusal, cancellation or expiration never closes the durable charge.
	return { kind: "NOOP" };
}
