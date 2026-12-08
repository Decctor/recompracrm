import { loadBrandLogo } from "@/lib/brand/assets";
import { renderBrandAssetPng } from "@/lib/brand/render";
import { RECOMPRA_BRAND_BLUE, RECOMPRA_BRAND_YELLOW } from "@/lib/brand/watermark-layout";
import { fetchOrganizationLogoAsDataUrl } from "@/lib/organizations/invite-header/render";
import { darkenUntilReadableWithWhite, ensureReadableForeground } from "@/lib/organizations/colors";
import type { ReactElement } from "react";
import { selectCompactStandingRows, type TStandingViewRow } from "./visibility";
import type { TSellerRankingMessageKind } from "./whatsapp-template";

// Proporção 1.91:1 — a que a Meta usa para cabeçalhos de imagem em templates.
export const SELLER_RANKING_HEADER_WIDTH = 1200;
export const SELLER_RANKING_HEADER_HEIGHT = 628;
const PADDING = 44;
const HERO_WIDTH = 350;

export type TSellerRankingHeaderPayload = {
	organizationName: string;
	organizationLogoDataUrl: string | null;
	organizationPrimaryColor: string | null;
	organizationSecondaryColor: string | null;
	organizationSecondaryForeground: string | null;
	competitionTitle: string;
	periodLabel: string;
	kind: TSellerRankingMessageKind;
	/** Linhas já filtradas pelo anonimato (`buildStandingsView`): nome null = não pode aparecer. */
	rows: TStandingViewRow[];
};

function truncate(value: string, maximumLength: number) {
	const normalized = value.replace(/\s+/g, " ").trim();
	return normalized.length <= maximumLength ? normalized : `${normalized.slice(0, maximumLength - 1).trimEnd()}…`;
}

/** "Gabriela Rocha de Oliveira Nascimento" → "Gabriela Nascimento": no placar pequeno, o nome que se reconhece. */
function shortName(name: string) {
	const parts = name.replace(/\s+/g, " ").trim().split(" ");
	return parts.length <= 2 ? parts.join(" ") : `${parts[0]} ${parts[parts.length - 1]}`;
}

function parseHex(hex: string) {
	const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
	if (!match) return null;
	return [match[1], match[2], match[3]].map((channel) => Number.parseInt(channel, 16)) as [number, number, number];
}

function tint(hex: string, ratio: number) {
	const rgb = parseHex(hex);
	if (!rgb) return "#F1F4F8";
	return `#${rgb
		.map((channel) => Math.round(channel * ratio + 255 * (1 - ratio)))
		.map((channel) => channel.toString(16).padStart(2, "0"))
		.join("")}`;
}

const POINTS_FORMATTER = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const points = (value: number) => `${POINTS_FORMATTER.format(value)} pts`;

/**
 * A frase curta sob a posição. Nunca o prêmio por extenso: a descrição é texto livre e pode
 * carregar valor em reais, e a imagem é encaminhável.
 */
function describeHeroHint({ kind, self, rows }: { kind: TSellerRankingMessageKind; self: TStandingViewRow; rows: TStandingViewRow[] }) {
	if (kind === "RESULTADO" && self.premiacaoDescricao) return { text: "PREMIADO", strong: true };
	// A posição logo acima (com empate, a dos empatados): "a 92,5 pts do 5º" diz mais que "para subir".
	const nextUp = rows.findLast((row) => row.pontuacao > self.pontuacao);
	if (self.pontosParaProxima !== null && nextUp)
		return { text: `${kind === "RESULTADO" ? "Ficou a" : "A"} ${points(self.pontosParaProxima)} do ${nextUp.posicao}º`, strong: false };
	if (self.posicao === 1 && self.pontuacao > 0) return { text: kind === "RESULTADO" ? "CAMPEÃO DA RODADA" : "NA LIDERANÇA", strong: true };
	return null;
}

function TrophyIcon({ size, color }: { size: number; color: string }) {
	// lucide "trophy": satori desenha SVG em linha, não fonte de ícones.
	return (
		<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
			<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
			<path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
			<path d="M4 22h16" />
			<path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
			<path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
			<path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
		</svg>
	);
}

/**
 * Cabeçalho do ranking, desenhado para o tamanho em que é visto: no balão do WhatsApp a imagem tem
 * ~300pt de largura, então cada px daqui vira ~0,25pt. Por isso uma coisa só é grande — a posição de
 * quem recebe —, o placar ao lado tem no máximo quatro linhas e o que o texto da mensagem já diz
 * (loja, competição, período) fica numa faixa discreta no topo.
 *
 * Nome escondido vira uma barra de tamanho fixo: o nome real nunca chega aqui, então não há o que
 * "desborrar", e o tamanho da barra não entrega o tamanho do nome. Só pontos, nunca reais.
 *
 * Satori: toda `div` com filhos precisa de `display: flex`; só existem os pesos 400/600/700.
 */
export async function buildSellerRankingHeaderElement(payload: TSellerRankingHeaderPayload): Promise<ReactElement> {
	const recompraLogo = await loadBrandLogo("horizontalWhite");
	const background = darkenUntilReadableWithWhite(payload.organizationPrimaryColor ?? "") ?? RECOMPRA_BRAND_BLUE;
	const accent = parseHex(payload.organizationSecondaryColor ?? "") ? (payload.organizationSecondaryColor as string) : RECOMPRA_BRAND_YELLOW;
	const accentForeground = ensureReadableForeground(accent, payload.organizationSecondaryForeground ?? "#111111");
	const organizationName = truncate(payload.organizationName, 34);
	const self = payload.rows.find((row) => row.ehVoce) ?? null;
	const rows = selectCompactStandingRows(payload.rows, 4);
	const hint = self ? describeHeroHint({ kind: payload.kind, self, rows: payload.rows }) : null;
	const positionLabel = self ? `${self.posicao}º` : "–";

	return (
		<div
			style={{
				position: "relative",
				display: "flex",
				flexDirection: "column",
				width: SELLER_RANKING_HEADER_WIDTH,
				height: SELLER_RANKING_HEADER_HEIGHT,
				padding: PADDING,
				fontFamily: "Outfit",
				backgroundColor: background,
				color: "#FFFFFF",
				overflow: "hidden",
			}}
		>
			{/* Faixa do topo: de quem é a competição e de quando é o placar. */}
			<div style={{ display: "flex", alignItems: "center", height: 72 }}>
				{payload.organizationLogoDataUrl ? (
					<img src={payload.organizationLogoDataUrl} alt="" width={68} height={68} style={{ borderRadius: 18, objectFit: "cover", background: "#FFFFFF" }} />
				) : (
					<div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 68, height: 68, borderRadius: 18, background: accent, color: accentForeground, fontSize: 34, fontWeight: 700 }}>
						{organizationName.charAt(0).toUpperCase() || "?"}
					</div>
				)}
				<div style={{ display: "flex", flexDirection: "column", flex: 1, marginLeft: 20 }}>
					<div style={{ display: "flex", fontSize: 24, fontWeight: 400, color: "rgba(255,255,255,0.78)" }}>{organizationName}</div>
					<div style={{ display: "flex", fontSize: 34, fontWeight: 700, lineHeight: 1.1 }}>{truncate(payload.competitionTitle, 36)}</div>
				</div>
				<div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
					<div style={{ display: "flex", padding: "6px 16px", borderRadius: 999, background: accent, color: accentForeground, fontSize: 22, fontWeight: 700, letterSpacing: 1.6 }}>
						{payload.kind === "RESULTADO" ? "RESULTADO FINAL" : "PARCIAL"}
					</div>
					<div style={{ display: "flex", marginTop: 8, fontSize: 24, fontWeight: 600, color: "rgba(255,255,255,0.85)" }}>{payload.periodLabel}</div>
				</div>
			</div>

			<div style={{ display: "flex", flex: 1, marginTop: 28 }}>
				{/* A posição de quem recebe: a única coisa que precisa ser lida sem abrir a imagem. */}
				<div style={{ display: "flex", flexDirection: "column", width: HERO_WIDTH, paddingRight: 28 }}>
					<div style={{ display: "flex", alignItems: "center", fontSize: 22, fontWeight: 700, letterSpacing: 2, color: accent }}>
						{self?.posicao === 1 && self.pontuacao > 0 ? <TrophyIcon size={26} color={accent} /> : null}
						<div style={{ display: "flex", marginLeft: self?.posicao === 1 && self.pontuacao > 0 ? 10 : 0 }}>SUA POSIÇÃO</div>
					</div>
					<div style={{ display: "flex", marginTop: 2, fontSize: positionLabel.length > 3 ? 140 : 168, fontWeight: 700, lineHeight: 1, letterSpacing: -6 }}>
						{positionLabel}
					</div>
					{payload.rows.length > 1 ? (
						<div style={{ display: "flex", marginTop: 2, fontSize: 28, fontWeight: 600, color: "rgba(255,255,255,0.75)" }}>lugar de {payload.rows.length}</div>
					) : null}
					{self ? <div style={{ display: "flex", marginTop: 18, fontSize: 44, fontWeight: 700, lineHeight: 1 }}>{points(self.pontuacao)}</div> : null}
					{hint ? (
						<div
							style={{
								display: "flex",
								alignSelf: "flex-start",
								marginTop: 14,
								padding: hint.strong ? "6px 16px" : 0,
								borderRadius: 999,
								background: hint.strong ? accent : "transparent",
								color: hint.strong ? accentForeground : "rgba(255,255,255,0.85)",
								fontSize: hint.strong ? 24 : 26,
								fontWeight: hint.strong ? 700 : 600,
								letterSpacing: hint.strong ? 1.4 : 0,
							}}
						>
							{hint.text}
						</div>
					) : null}
				</div>

				{/* O placar: pódio e a linha de quem recebe, quatro linhas no máximo. */}
				<div style={{ display: "flex", flexDirection: "column", flex: 1, padding: 14, borderRadius: 28, background: "#FFFFFF", color: "#102747" }}>
					{rows.length === 0 ? (
						<div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "center", fontSize: 30, color: "#5B6B80" }}>Ninguém pontuou ainda.</div>
					) : (
						rows.map((row, index) =>
							row === "GAP" ? (
								<div key={`gap-${index}`} style={{ display: "flex", justifyContent: "center", alignItems: "center", height: 18 }}>
									<div style={{ display: "flex", width: 8, height: 8, borderRadius: 99, background: "#C5CEDA" }} />
									<div style={{ display: "flex", width: 8, height: 8, borderRadius: 99, background: "#C5CEDA", marginLeft: 10 }} />
									<div style={{ display: "flex", width: 8, height: 8, borderRadius: 99, background: "#C5CEDA", marginLeft: 10 }} />
								</div>
							) : (
								<div
									key={`row-${index}`}
									style={{
										display: "flex",
										flex: 1,
										alignItems: "center",
										marginTop: index === 0 ? 0 : 6,
										padding: "0 22px 0 16px",
										borderRadius: 18,
										background: row.ehVoce ? tint(background, 0.13) : "#FFFFFF",
										border: row.ehVoce ? `4px solid ${background}` : "4px solid transparent",
									}}
								>
									<div
										style={{
											display: "flex",
											alignItems: "center",
											justifyContent: "center",
											width: 60,
											height: 60,
											borderRadius: 999,
											background: row.posicao === 1 ? accent : tint(background, 0.14),
											color: row.posicao === 1 ? accentForeground : background,
											fontSize: 30,
											fontWeight: 700,
										}}
									>
										{row.posicao}
									</div>
									{row.ehVoce ? (
										// A imagem é de quem recebe: a linha dele diz "Você", e o nome não disputa espaço com uma etiqueta.
										<div style={{ display: "flex", flex: 1, marginLeft: 20, fontSize: 34, fontWeight: 700 }}>Você</div>
									) : row.nome ? (
										<div style={{ display: "flex", flex: 1, marginLeft: 20, fontSize: 34, fontWeight: 600 }}>{truncate(shortName(row.nome), 22)}</div>
									) : (
										<div style={{ display: "flex", flex: 1, marginLeft: 20 }}>
											<div style={{ display: "flex", width: 230, height: 24, borderRadius: 99, background: "#DCE2EA" }} />
										</div>
									)}
									<div style={{ display: "flex", fontSize: 34, fontWeight: 700, color: background }}>{points(row.pontuacao)}</div>
								</div>
							),
						)
					)}
				</div>
			</div>

			{/* A assinatura fica num canto: o rodapé do template já diz "RecompraCRM". */}
			<img
				src={recompraLogo.dataUrl}
				alt="RecompraCRM"
				width={150}
				height={Math.round((150 * recompraLogo.height) / recompraLogo.width)}
				style={{ position: "absolute", left: PADDING, bottom: PADDING - 6, objectFit: "contain", opacity: 0.7 }}
			/>
		</div>
	);
}

export async function renderSellerRankingHeaderPng({
	organizationLogoUrl,
	...payload
}: Omit<TSellerRankingHeaderPayload, "organizationLogoDataUrl"> & { organizationLogoUrl: string | null }): Promise<Buffer> {
	const organizationLogoDataUrl = await fetchOrganizationLogoAsDataUrl(organizationLogoUrl);
	const element = await buildSellerRankingHeaderElement({ ...payload, organizationLogoDataUrl });
	return renderBrandAssetPng({ element, width: SELLER_RANKING_HEADER_WIDTH, height: SELLER_RANKING_HEADER_HEIGHT });
}
