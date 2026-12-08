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
const FOOTER_HEIGHT = 84;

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

/**
 * Cabeçalho do ranking: identidade da loja à esquerda, o placar à direita com a linha de quem
 * recebe destacada. Nome escondido vira uma barra de tamanho fixo — o nome real nunca chega aqui,
 * então não há o que "desborrar", e o tamanho da barra não entrega o tamanho do nome.
 *
 * Só pontos na imagem, nunca valores em reais: ela é encaminhável.
 *
 * Satori: toda `div` com filhos precisa de `display: flex`; só existem os pesos 400/600/700.
 */
export async function buildSellerRankingHeaderElement(payload: TSellerRankingHeaderPayload): Promise<ReactElement> {
	const recompraLogo = await loadBrandLogo("horizontalBlue");
	const background = darkenUntilReadableWithWhite(payload.organizationPrimaryColor ?? "") ?? RECOMPRA_BRAND_BLUE;
	const accent = parseHex(payload.organizationSecondaryColor ?? "") ? (payload.organizationSecondaryColor as string) : RECOMPRA_BRAND_YELLOW;
	const accentForeground = ensureReadableForeground(accent, payload.organizationSecondaryForeground ?? "#111111");
	const organizationName = truncate(payload.organizationName, 28);
	const rows = selectCompactStandingRows(payload.rows);

	return (
		<div style={{ display: "flex", flexDirection: "column", width: SELLER_RANKING_HEADER_WIDTH, height: SELLER_RANKING_HEADER_HEIGHT, fontFamily: "Outfit", background: "#FFFFFF" }}>
			<div
				style={{
					position: "relative",
					display: "flex",
					height: SELLER_RANKING_HEADER_HEIGHT - FOOTER_HEIGHT,
					padding: "44px 52px",
					backgroundColor: background,
					color: "#FFFFFF",
					overflow: "hidden",
				}}
			>
				<div style={{ position: "absolute", left: -140, bottom: -180, width: 420, height: 420, borderRadius: 999, background: "rgba(255,255,255,0.06)" }} />
				<div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 12, background: accent }} />

				<div style={{ display: "flex", flexDirection: "column", width: 400, paddingRight: 36 }}>
					<div style={{ display: "flex", alignItems: "center" }}>
						{payload.organizationLogoDataUrl ? (
							<img src={payload.organizationLogoDataUrl} alt="" width={64} height={64} style={{ borderRadius: 16, objectFit: "cover", background: "#FFFFFF" }} />
						) : (
							<div style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 64, height: 64, borderRadius: 16, background: accent, color: accentForeground, fontSize: 30, fontWeight: 700 }}>
								{organizationName.charAt(0).toUpperCase() || "?"}
							</div>
						)}
						<div style={{ display: "flex", marginLeft: 18, fontSize: 24, fontWeight: 600, color: "rgba(255,255,255,0.88)" }}>{organizationName}</div>
					</div>
					<div style={{ display: "flex", marginTop: 40, fontSize: 18, fontWeight: 700, letterSpacing: 2.4, color: accent }}>
						{payload.kind === "RESULTADO" ? "RESULTADO FINAL" : "RANKING PARCIAL"}
					</div>
					<div style={{ display: "flex", marginTop: 10, fontSize: truncate(payload.competitionTitle, 40).length > 22 ? 38 : 46, fontWeight: 700, lineHeight: 1.1 }}>
						{truncate(payload.competitionTitle, 40)}
					</div>
					<div style={{ display: "flex", marginTop: 16, fontSize: 22, fontWeight: 400, color: "rgba(255,255,255,0.8)" }}>{payload.periodLabel}</div>
				</div>

				<div style={{ display: "flex", flexDirection: "column", justifyContent: "center", flex: 1, padding: "22px 26px", borderRadius: 26, background: "#FFFFFF", color: "#102747" }}>
					{rows.length === 0 ? (
						<div style={{ display: "flex", fontSize: 24, color: "#5B6B80" }}>Ninguém pontuou ainda.</div>
					) : (
						rows.map((row, index) =>
							row === "GAP" ? (
								<div key={`gap-${index}`} style={{ display: "flex", justifyContent: "center", height: 22, fontSize: 22, color: "#9AA6B6" }}>
									• • •
								</div>
							) : (
								<div
									key={`row-${index}`}
									style={{
										display: "flex",
										alignItems: "center",
										height: 62,
										marginTop: index === 0 ? 0 : 6,
										padding: "0 18px",
										borderRadius: 16,
										background: row.ehVoce ? tint(background, 0.12) : "#FFFFFF",
										border: row.ehVoce ? `3px solid ${background}` : "3px solid transparent",
									}}
								>
									<div
										style={{
											display: "flex",
											alignItems: "center",
											justifyContent: "center",
											width: 44,
											height: 44,
											borderRadius: 999,
											background: row.posicao === 1 ? accent : tint(background, 0.14),
											color: row.posicao === 1 ? accentForeground : background,
											fontSize: 22,
											fontWeight: 700,
										}}
									>
										{row.posicao}
									</div>
									{row.nome ? (
										<div style={{ display: "flex", flex: 1, marginLeft: 18, fontSize: 26, fontWeight: row.ehVoce ? 700 : 600 }}>
											{row.ehVoce ? `${truncate(row.nome, 20)} (você)` : truncate(row.nome, 24)}
										</div>
									) : (
										<div style={{ display: "flex", flex: 1, marginLeft: 18 }}>
											<div style={{ display: "flex", width: 210, height: 20, borderRadius: 99, background: "#DCE2EA" }} />
										</div>
									)}
									<div style={{ display: "flex", fontSize: 26, fontWeight: 700, color: background }}>{POINTS_FORMATTER.format(row.pontuacao)} pts</div>
								</div>
							),
						)
					)}
				</div>
			</div>

			<div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: FOOTER_HEIGHT, padding: "0 52px", background: "#FFFFFF" }}>
				<div style={{ display: "flex", alignItems: "center" }}>
					<div style={{ display: "flex", fontSize: 20, fontWeight: 400, color: "#62728A", marginRight: 16 }}>Oferecido por</div>
					<img src={recompraLogo.dataUrl} alt="RecompraCRM" width={180} height={41} style={{ objectFit: "contain" }} />
				</div>
				<div style={{ display: "flex", alignItems: "center" }}>
					<div style={{ display: "flex", width: 40, height: 8, borderRadius: 99, background }} />
					<div style={{ display: "flex", width: 16, height: 8, borderRadius: 99, background: accent, marginLeft: 8 }} />
				</div>
			</div>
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
