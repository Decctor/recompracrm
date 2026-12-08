import type { TCouponCalendarRule } from "@/schemas/coupons";
import { isCouponCalendarOpen } from "./calendar";

export type TCouponStatusKey = "INATIVO" | "EXPIRADO" | "AGENDADO" | "FORA_DO_DIA" | "ATIVO";

export type TCouponStatus = {
	key: TCouponStatusKey;
	label: string;
	tone: "success" | "warning" | "info" | "danger" | "neutral";
	/** Frase curta para o tooltip/título: por que o cupom está nesse estado. */
	hint: string;
};

type TCouponStatusInput = {
	ativo: boolean;
	vigenciaInicio: Date | string | null;
	vigenciaFim: Date | string | null;
	condicaoCalendario: TCouponCalendarRule[] | null;
};

/**
 * Situação do cupom agora, na ordem em que um resgate seria recusado: desligado, vencido, ainda
 * não começou, fora dos dias de uso. Os dias de uso só contam com o cupom vigente — um cupom
 * vencido não "deixa de valer hoje", ele deixou de valer.
 */
export function resolveCouponStatus(coupon: TCouponStatusInput, now: Date): TCouponStatus {
	if (!coupon.ativo) return { key: "INATIVO", label: "INATIVO", tone: "neutral", hint: "Desativado: não pode ser resgatado." };
	if (coupon.vigenciaFim && new Date(coupon.vigenciaFim) <= now)
		return { key: "EXPIRADO", label: "EXPIRADO", tone: "danger", hint: "A vigência terminou." };
	if (coupon.vigenciaInicio && new Date(coupon.vigenciaInicio) > now)
		return { key: "AGENDADO", label: "AGENDADO", tone: "info", hint: "A vigência ainda não começou." };
	if (!isCouponCalendarOpen(coupon.condicaoCalendario, now))
		return { key: "FORA_DO_DIA", label: "HOJE NÃO VALE", tone: "warning", hint: "Vigente, mas hoje não é um dos dias de uso." };
	return { key: "ATIVO", label: "ATIVO", tone: "success", hint: "Pode ser resgatado agora." };
}
