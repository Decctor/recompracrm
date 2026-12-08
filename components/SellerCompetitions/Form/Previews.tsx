"use client";

import { WhatsappMessageText } from "@/components/Whatsapp/WhatsappMessageText";
import { useDebouncedText } from "@/lib/hooks/use-debounced-text";
import { OPERATION_TIMEZONE } from "@/lib/operation-timezone";
import { describeCriterionRule, SELLER_COMPETITION_METRICS } from "@/lib/seller-competitions/metrics";
import { buildCompetitionPeriods, formatPeriodLabel, resolveCompetitionBounds } from "@/lib/seller-competitions/periods";
import { buildSampleStandingRows, SAMPLE_VIEWER_ID } from "@/lib/seller-competitions/preview";
import { describePrizeCondition } from "@/lib/seller-competitions/scoring";
import { buildStandingsView } from "@/lib/seller-competitions/visibility";
import {
	buildSellerRankingMessageValues,
	renderSellerRankingMessageBody,
	SELLER_RANKING_TEMPLATE_BUTTON_TEXT,
	SELLER_RANKING_TEMPLATE_FOOTER_TEXT,
	type TSellerRankingMessageKind,
} from "@/lib/seller-competitions/whatsapp-template";
import { cn } from "@/lib/utils";
import type { TSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { ExternalLink, ImageOff, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CompetitionBoard, type TCompetitionBoardData } from "../CompetitionBoard";

/** A primeira rodada que as datas escolhidas gerariam; sem datas válidas, a semana corrente de exemplo. */
function resolveSampleRound(state: TSellerCompetitionState) {
	const bounds = resolveCompetitionBounds({ recorrencia: state.competition.recorrencia, startDay: state.period.startDay, lastDay: state.period.lastDay });
	const first = bounds.ok ? buildCompetitionPeriods({ recorrencia: state.competition.recorrencia, dataInicio: bounds.dataInicio, dataFim: bounds.dataFim, until: bounds.dataInicio })[0] : undefined;
	if (first) return { ...first, rotulo: formatPeriodLabel(first) };
	const now = new Date();
	return { inicio: now, fim: new Date(now.getTime() + 7 * 86_400_000), rotulo: "Rodada de exemplo" };
}

/** Só prêmios completos entram na conta da prévia; o que ainda está sendo escrito não vira "undefined" no placar. */
function completePrizes(prizes: TSellerCompetitionState["prizes"]) {
	return prizes.filter((prize) => (prize.valor !== null && prize.valor !== undefined ? prize.valor > 0 : !!prize.descricao.trim()));
}

/** O time de exemplo pontuado pelas regras do cadastro e visto pelo vendedor de exemplo, com o anonimato aplicado. */
function buildSampleView(state: TSellerCompetitionState) {
	const round = resolveSampleRound(state);
	const prizes = completePrizes(state.prizes).map((prize) => ({ ...prize, descricao: prize.descricao.trim() || "Bônus em dinheiro" }));
	const criteria = state.criteria.filter((criterion) => criterion.pontosPorUnidade > 0);
	const ranking = buildStandingsView({
		rows: buildSampleStandingRows({ criteria, prizes }),
		viewer: { tipo: "VENDEDOR", vendedorId: SAMPLE_VIEWER_ID },
		exibicaoIdentidade: state.competition.exibicaoIdentidade,
		exibicaoValores: state.competition.exibicaoValores,
	});
	return { round, prizes, criteria, ranking };
}

/**
 * A tela que um vendedor vai ver, com um time de exemplo pontuado pelas regras do cadastro — o
 * mesmo `CompetitionBoard` do app e do link, com o anonimato aplicado como o servidor aplicaria.
 */
export function SellerViewPreview({ state }: { state: TSellerCompetitionState }) {
	const board = useMemo<TCompetitionBoardData>(() => {
		const { round, prizes, criteria, ranking } = buildSampleView(state);
		return {
			competicao: {
				id: "previa",
				titulo: state.competition.titulo.trim() || "Sua competição",
				descricao: state.competition.descricao?.trim() || null,
				recorrencia: state.competition.recorrencia,
				periodo: { startDay: state.period.startDay, lastDay: state.period.lastDay ?? null },
				situacao: "EM_ANDAMENTO",
				exibicaoIdentidade: state.competition.exibicaoIdentidade,
				exibicaoValores: state.competition.exibicaoValores,
				criterios: criteria.map((criterion) => ({
					...criterion,
					label: SELLER_COMPETITION_METRICS[criterion.metrica].label,
					regra: describeCriterionRule(criterion),
				})),
				premiacoes: prizes.map((prize) => ({ ...prize, condicao: describePrizeCondition(prize) })),
			},
			periodos: [{ id: "previa", inicio: round.inicio, fim: round.fim, rotulo: round.rotulo, apurado: false, emAndamento: true }],
			periodo: { id: "previa", inicio: round.inicio, fim: round.fim, rotulo: round.rotulo, dataApuracao: null, emAndamento: true, apuracaoPrevista: null },
			ranking,
			vendasSemVendedor: null,
			visao: "VENDEDOR",
		};
	}, [state]);

	return (
		<div className="pointer-events-none select-none" aria-label="Prévia da tela do vendedor">
			<CompetitionBoard board={board} navigation={{ onSelectPeriod: () => {} }} compact />
		</div>
	);
}

/** A URL da imagem com as regras do cadastro; só muda quando algo que aparece na imagem muda. */
function buildRankingPreviewUrl(state: TSellerCompetitionState, kind: "PARCIAL" | "RESULTADO") {
	const params = new URLSearchParams();
	params.set(
		"regras",
		JSON.stringify({
			titulo: state.competition.titulo.trim(),
			rotulo: resolveSampleRound(state).rotulo,
			tipo: kind,
			exibicaoIdentidade: state.competition.exibicaoIdentidade,
			exibicaoValores: state.competition.exibicaoValores,
			criterios: state.criteria.filter((criterion) => criterion.pontosPorUnidade > 0),
			premiacoes: completePrizes(state.prizes),
		}),
	);
	return `/api/seller-competitions/ranking-preview?${params.toString()}`;
}

/** A imagem que chega no WhatsApp de cada vendedor, nas cores da loja. Só pontos — dinheiro nunca entra nela. */
function WhatsappHeaderPreview({ state, kind, className }: { state: TSellerCompetitionState; kind: TSellerRankingMessageKind; className?: string }) {
	const url = useDebouncedText(buildRankingPreviewUrl(state, kind), 700);
	const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
	useEffect(() => setStatus("loading"), [url]);

	return (
		<div className={cn("relative w-full overflow-hidden bg-muted/40", className)} style={{ aspectRatio: "1200 / 628" }}>
			{/* biome-ignore lint/performance/noImgElement: PNG gerado sob demanda pela rota de prévia, sem otimização do next/image. */}
			<img
				key={url}
				src={url}
				alt="Prévia da imagem do ranking no WhatsApp"
				className={cn("size-full object-cover transition-opacity", status === "ready" ? "opacity-100" : "opacity-40")}
				onLoad={() => setStatus("ready")}
				onError={() => setStatus("error")}
			/>
			{status === "loading" ? (
				<span className="absolute inset-0 flex items-center justify-center">
					<LoaderCircle className="size-5 animate-spin text-muted-foreground" aria-hidden />
				</span>
			) : null}
			{status === "error" ? (
				<span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-muted text-xs text-muted-foreground">
					<ImageOff className="size-5" aria-hidden />
					Não foi possível gerar a prévia.
				</span>
			) : null}
		</div>
	);
}

const WEEKDAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const SEND_DAY_FORMATTER = new Intl.DateTimeFormat("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: OPERATION_TIMEZONE });

/**
 * A conversa que o vendedor de exemplo recebe no WhatsApp, em ordem: a parcial (só em rodadas
 * mensais ou de período único) e o resultado da rodada. Cada mensagem é o template aprovado com a
 * imagem, o corpo preenchido pela mesma função do envio, o rodapé e o botão.
 */
export function WhatsappConversationPreview({ state, organizationName }: { state: TSellerCompetitionState; organizationName: string }) {
	const delivery = state.competition.envioRanking;
	const hour = `${String(delivery.hora).padStart(2, "0")}:00`;
	const round = useMemo(() => resolveSampleRound(state), [state]);
	const hasPartial = state.competition.recorrencia !== "SEMANAL";

	return (
		<div className="flex flex-col gap-3 rounded-xl bg-[#efeae2] p-3" aria-label="Prévia das mensagens no WhatsApp">
			{hasPartial ? (
				<>
					<WhatsappDayChip label={`Parcial · toda ${WEEKDAY_NAMES[delivery.diaSemana]}`} />
					<WhatsappMessageBubble state={state} kind="PARCIAL" organizationName={organizationName} timeLabel={hour} />
				</>
			) : null}
			<WhatsappDayChip label={`Resultado · ${SEND_DAY_FORMATTER.format(round.fim).replace(".", "")}`} />
			<WhatsappMessageBubble state={state} kind="RESULTADO" organizationName={organizationName} timeLabel={hour} />
		</div>
	);
}

function WhatsappDayChip({ label }: { label: string }) {
	return <span className="self-center rounded-md bg-white/90 px-2 py-0.5 text-[0.65rem] font-medium uppercase tracking-wide text-[#54656f] shadow-xs">{label}</span>;
}

function WhatsappMessageBubble({
	state,
	kind,
	organizationName,
	timeLabel,
}: {
	state: TSellerCompetitionState;
	kind: TSellerRankingMessageKind;
	organizationName: string;
	timeLabel: string;
}) {
	const body = useMemo(() => {
		const { round, ranking } = buildSampleView(state);
		const own = ranking.find((row) => row.ehVoce);
		if (!own) return null;
		const values = buildSellerRankingMessageValues({
			kind,
			vendedorNome: own.nome ?? "Vendedor",
			competicaoTitulo: state.competition.titulo.trim() || "Sua competição",
			organizacaoNome: organizationName,
			periodo: round.rotulo,
			participantes: ranking.length,
			own,
		});
		return renderSellerRankingMessageBody(values);
	}, [state, kind, organizationName]);

	return (
		<div className="flex w-full max-w-[92%] flex-col overflow-hidden rounded-lg rounded-tl-none bg-white text-[#111b21] shadow-xs">
			<div className="p-1">
				<WhatsappHeaderPreview state={state} kind={kind} className="rounded-md" />
			</div>
			<div className="flex flex-col gap-1 px-2 pb-1.5 pt-0.5">
				{body ? <WhatsappMessageText text={body} className="text-[0.8rem] leading-[1.35]" /> : null}
				<div className="flex items-end justify-between gap-2">
					<span className="text-[0.7rem] text-[#667781]">{SELLER_RANKING_TEMPLATE_FOOTER_TEXT}</span>
					<span className="text-[0.65rem] tabular-nums text-[#667781]">{timeLabel}</span>
				</div>
			</div>
			<span className="flex items-center justify-center gap-1.5 border-t border-[#e9edef] py-2 text-[0.8rem] font-medium text-[#027eb5]">
				<ExternalLink className="size-3.5" aria-hidden />
				{SELLER_RANKING_TEMPLATE_BUTTON_TEXT}
			</span>
		</div>
	);
}
