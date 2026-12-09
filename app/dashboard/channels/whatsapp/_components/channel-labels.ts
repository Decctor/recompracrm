import type { TTone } from "@/components/ui/tone";
import type { TWhatsappChannelStatus } from "@/lib/whatsapp/channel-status";
import dayjs from "dayjs";
import type { TMetaNameStatus, TMetaQualityRating } from "@/lib/whatsapp/channel-activation";

/*
 * Rótulos da página do canal. Ficam juntos porque a lista de números e os indicadores do número
 * escolhido dizem a mesma coisa em dois tamanhos — e um "Média" amarelo numa e laranja na outra é
 * como a página começa a se contradizer.
 */

type TChannelPhone = TWhatsappChannelStatus["telefones"][number];
type TLabel = { label: string; tone: TTone; note: string };

export const TONE_TEXT: Record<TTone, string> = {
	success: "text-success-surface-foreground",
	warning: "text-warning-surface-foreground",
	danger: "text-destructive-surface-foreground",
	info: "text-info-surface-foreground",
	neutral: "text-muted-foreground",
	plain: "text-foreground",
};

export const TONE_PILL: Record<TTone, string> = {
	success: "bg-success-surface text-success-surface-foreground",
	warning: "bg-warning-surface text-warning-surface-foreground",
	danger: "bg-destructive-surface text-destructive-surface-foreground",
	info: "bg-info-surface text-info-surface-foreground",
	neutral: "bg-muted text-muted-foreground",
	plain: "bg-muted text-foreground",
};

export function describeQuality(quality: TMetaQualityRating | null | undefined): TLabel {
	switch (quality) {
		case "GREEN":
			return { label: "Alta", tone: "success", note: "Poucos bloqueios e denúncias" };
		case "YELLOW":
			return { label: "Média", tone: "warning", note: "Mais bloqueios que o normal: reveja a frequência das campanhas" };
		case "RED":
			return { label: "Baixa", tone: "danger", note: "Muitos bloqueios: a Meta pode reduzir o limite do número" };
		default:
			return { label: "—", tone: "neutral", note: "A Meta mede depois dos primeiros envios" };
	}
}

/** "TIER_2K" → { valor: "2.000", unidade: "clientes / 24h" }. Sem nível definido → "—". */
export function describeLimit(tier: string | null | undefined): { valor: string; unidade: string | null; note: string } {
	if (tier === "TIER_UNLIMITED") return { valor: "Sem limite", unidade: null, note: "O maior nível da Meta" };
	const match = tier ? /^TIER_(\d+)(K?)$/.exec(tier) : null;
	if (!match) return { valor: "—", unidade: null, note: "A Meta informa depois da primeira checagem do número" };
	const value = Number(match[1]) * (match[2] ? 1000 : 1);
	return {
		valor: value.toLocaleString("pt-BR"),
		unidade: "clientes / 24h",
		note: value <= 250 ? "Número novo: começa em 250 e sobe com o uso" : "Sobe com o uso e a qualidade alta",
	};
}

export function describePayment(phone: Pick<TChannelPhone, "pagamento" | "teste">): TLabel {
	const test = phone.teste;
	switch (phone.pagamento) {
		case "VERIFICADO":
			return {
				label: "Verificado",
				tone: "success",
				note: test?.status === "ENTREGUE" ? `Teste entregue em ${formatShortDate(test.atualizadoEm)}` : "Uma mensagem cobrada foi entregue",
			};
		case "PENDENTE":
			return { label: "Pendente", tone: "warning", note: "A Meta recusou um envio por falta de cartão (erro 131042)" };
		case "CONFIRMADO_PELO_USUARIO":
			return { label: "Informado", tone: "neutral", note: "Confirma na primeira mensagem entregue" };
		default:
			return { label: "A verificar", tone: "neutral", note: "O teste de conexão confirma se a Meta consegue cobrar" };
	}
}

export function describeNameStatus(status: TMetaNameStatus | null | undefined): { label: string; tone: TTone } | null {
	switch (status) {
		case "APPROVED":
		case "AVAILABLE_WITHOUT_REVIEW":
			return { label: "APROVADO", tone: "success" };
		case "PENDING_REVIEW":
			return { label: "EM ANÁLISE", tone: "info" };
		case "DECLINED":
			return { label: "RECUSADO", tone: "danger" };
		case "EXPIRED":
			return { label: "EXPIRADO", tone: "warning" };
		default:
			return null;
	}
}

/** Estado do número numa palavra, para a lista: pronto, com algo para a loja fazer, ou esperando a Meta. */
export function describePhoneStatus(phone: TChannelPhone): { label: string; tone: TTone } {
	const { canal } = phone;
	if (canal.pronto) return { label: "CONECTADO", tone: "success" };
	if (canal.passos[0]?.tom !== "ok") return { label: "RECONECTAR", tone: "danger" };
	const next = canal.proximo;
	if (next?.tom === "falhou" || next?.tom === "pendente") return { label: "AÇÃO NECESSÁRIA", tone: "warning" };
	return { label: "EM PREPARO", tone: "info" };
}

export function percent(part: number, total: number) {
	if (total <= 0) return null;
	return Math.round((part / total) * 100);
}

export function formatCount(value: number) {
	return value.toLocaleString("pt-BR");
}

/** Data de um carimbo (timestamp), no fuso do navegador: "02/12". */
export function formatShortDate(value: string | Date) {
	return dayjs(value).format("DD/MM");
}

export function formatShortDateTime(value: string | Date) {
	return dayjs(value).format("DD/MM [às] HH:mm");
}
