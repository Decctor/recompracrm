import { loadBrandLogo } from "@/lib/brand/assets";
import { RECOMPRA_BRAND_BLUE, RECOMPRA_BRAND_YELLOW } from "@/lib/brand/watermark-layout";
import { darkenUntilReadableWithWhite, ensureReadableForeground } from "@/lib/organizations/colors";
import type { ReactElement } from "react";

// Proporção 1.91:1 — a que a Meta usa para cabeçalhos de imagem em templates.
export const OPERATOR_ACCESS_HEADER_WIDTH = 1200;
export const OPERATOR_ACCESS_HEADER_HEIGHT = 628;

const FOOTER_HEIGHT = 96;

export type TOperatorAccessHeaderPayload = {
	organizationName: string;
	/** Logo da organização já inlinado como data URL — satori não busca URL remota de forma confiável. */
	organizationLogoDataUrl: string | null;
	organizationPrimaryColor: string | null;
	organizationSecondaryColor: string | null;
	organizationSecondaryForeground: string | null;
	operatorName: string;
	password: string;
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

/** Mistura a cor com branco (`ratio` = quanto da cor fica). Satori lida melhor com hex sólido do que com alfa. */
function tint(hex: string, ratio: number) {
	const rgb = parseHex(hex);
	if (!rgb) return "#F1F4F8";
	return `#${rgb
		.map((channel) => Math.round(channel * ratio + 255 * (1 - ratio)))
		.map((channel) => channel.toString(16).padStart(2, "0"))
		.join("")}`;
}

function shade(hex: string, ratio: number) {
	const rgb = parseHex(hex);
	if (!rgb) return hex;
	return `#${rgb
		.map((channel) =>
			Math.round(channel * ratio)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`;
}

/**
 * Cabeçalho do acesso de operador: a identidade da loja (cor, logo, nome) em cima, a senha num
 * cartão claro e, no rodapé branco, "Oferecido por" com a marca RecompraCRM.
 *
 * A cor da loja vem do banco sem garantia de contraste; o fundo é escurecido até o branco passar
 * 4.5:1, a mesma regra da faixa do hub. Sem cor configurada, vale o azul da Recompra.
 *
 * Renderizado por satori — vale a regra do `lib/brand/README.md`: toda `div` com filhos precisa de
 * `display: flex`, e só existem os pesos 400/600/700.
 */
export async function buildOperatorAccessHeaderElement(payload: TOperatorAccessHeaderPayload): Promise<ReactElement> {
	const recompraLogo = await loadBrandLogo("horizontalBlue");

	const background = darkenUntilReadableWithWhite(payload.organizationPrimaryColor ?? "") ?? RECOMPRA_BRAND_BLUE;
	const backgroundDeep = shade(background, 0.72);
	const accent = parseHex(payload.organizationSecondaryColor ?? "") ? (payload.organizationSecondaryColor as string) : RECOMPRA_BRAND_YELLOW;
	const accentForeground = ensureReadableForeground(accent, payload.organizationSecondaryForeground ?? "#111111");

	const organizationName = truncate(payload.organizationName, 30);
	const organizationInitial = organizationName.charAt(0).toUpperCase() || "?";
	const operatorName = truncate(payload.operatorName, 34);
	// Nome longo quebra em duas linhas; a fonte menor impede a terceira, que empurraria o texto de apoio para fora.
	const operatorNameFontSize = operatorName.length > 20 ? 48 : 56;
	const digits = payload.password.split("").slice(0, 8);
	const digitWidth = digits.length > 6 ? 46 : 60;
	const digitFontSize = digits.length > 6 ? 40 : 52;

	return (
		<div
			style={{
				display: "flex",
				flexDirection: "column",
				width: OPERATOR_ACCESS_HEADER_WIDTH,
				height: OPERATOR_ACCESS_HEADER_HEIGHT,
				fontFamily: "Outfit",
				background: "#FFFFFF",
			}}
		>
			<div
				style={{
					position: "relative",
					display: "flex",
					height: OPERATOR_ACCESS_HEADER_HEIGHT - FOOTER_HEIGHT,
					padding: "52px 60px 48px",
					backgroundColor: background,
					backgroundImage: `linear-gradient(135deg, ${background} 0%, ${backgroundDeep} 100%)`,
					color: "#FFFFFF",
					overflow: "hidden",
				}}
			>
				{/* Formas decorativas: dois círculos claros atrás do cartão. */}
				<div
					style={{
						position: "absolute",
						right: -120,
						top: -150,
						width: 460,
						height: 460,
						borderRadius: 999,
						background: "rgba(255,255,255,0.07)",
					}}
				/>
				<div
					style={{
						position: "absolute",
						right: 250,
						bottom: -90,
						width: 220,
						height: 220,
						borderRadius: 999,
						border: "18px solid rgba(255,255,255,0.06)",
					}}
				/>
				<div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 14, background: accent }} />

				<div style={{ display: "flex", flexDirection: "column", flex: 1, paddingRight: 44 }}>
					<div style={{ display: "flex", alignItems: "center" }}>
						<div
							style={{
								display: "flex",
								alignItems: "center",
								justifyContent: "center",
								width: 112,
								height: 112,
								borderRadius: 28,
								background: "#FFFFFF",
								border: "3px solid rgba(255,255,255,0.35)",
								overflow: "hidden",
								color: background,
								fontSize: 40,
								fontWeight: 700,
							}}
						>
							{payload.organizationLogoDataUrl ? (
								<img src={payload.organizationLogoDataUrl} alt={organizationName} width={106} height={106} style={{ objectFit: "cover" }} />
							) : (
								organizationInitial
							)}
						</div>
						<div style={{ display: "flex", flexDirection: "column", marginLeft: 22 }}>
							<div style={{ display: "flex", fontSize: 32, fontWeight: 700, lineHeight: 1.1 }}>{organizationName}</div>
							<div style={{ display: "flex", marginTop: 6, fontSize: 20, fontWeight: 400, color: "rgba(255,255,255,0.72)" }}>Equipe da loja</div>
						</div>
					</div>

					<div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
						<div
							style={{
								display: "flex",
								alignSelf: "flex-start",
								padding: "10px 20px",
								borderRadius: 999,
								background: accent,
								color: accentForeground,
								fontSize: 18,
								fontWeight: 700,
								letterSpacing: 2.4,
							}}
						>
							ACESSO DE OPERADOR
						</div>
						<div style={{ display: "flex", marginTop: 22, fontSize: 26, fontWeight: 400, color: "rgba(255,255,255,0.78)" }}>Olá,</div>
						<div style={{ display: "flex", marginTop: 4, fontSize: operatorNameFontSize, fontWeight: 700, lineHeight: 1.05, letterSpacing: -1.2 }}>
							{operatorName}
						</div>
						<div style={{ display: "flex", marginTop: 18, fontSize: 23, fontWeight: 400, lineHeight: 1.35, color: "rgba(255,255,255,0.8)" }}>
							Use a senha no ponto de interação para registrar transações e resgates.
						</div>
					</div>
				</div>

				<div
					style={{
						display: "flex",
						flexDirection: "column",
						alignSelf: "center",
						width: 430,
						padding: "34px 34px 30px",
						borderRadius: 32,
						background: "#FFFFFF",
						color: "#102747",
					}}
				>
					<div style={{ display: "flex", fontSize: 17, fontWeight: 700, letterSpacing: 2.2, color: background }}>SUA SENHA DE OPERADOR</div>
					<div style={{ display: "flex", justifyContent: "space-between", marginTop: 22 }}>
						{digits.map((digit, index) => (
							<div
								// biome-ignore lint/suspicious/noArrayIndexKey: dígitos podem se repetir; a posição é a identidade
								key={index}
								style={{
									display: "flex",
									alignItems: "center",
									justifyContent: "center",
									width: digitWidth,
									height: 84,
									borderRadius: 16,
									background: tint(background, 0.08),
									border: `2px solid ${tint(background, 0.22)}`,
									color: background,
									fontSize: digitFontSize,
									fontWeight: 700,
								}}
							>
								{digit}
							</div>
						))}
					</div>
					<div
						style={{
							display: "flex",
							alignItems: "center",
							marginTop: 24,
							paddingTop: 20,
							borderTop: "2px solid #E6EBF2",
							fontSize: 19,
							fontWeight: 600,
							color: "#5B6B80",
						}}
					>
						<div style={{ display: "flex", width: 11, height: 11, borderRadius: 99, background: accent, marginRight: 12 }} />
						Pessoal e intransferível
					</div>
				</div>
			</div>

			<div
				style={{
					display: "flex",
					alignItems: "center",
					justifyContent: "space-between",
					height: FOOTER_HEIGHT,
					padding: "0 60px",
					background: "#FFFFFF",
				}}
			>
				<div style={{ display: "flex", alignItems: "center" }}>
					<div style={{ display: "flex", fontSize: 21, fontWeight: 400, color: "#62728A", marginRight: 16 }}>Oferecido por</div>
					<img src={recompraLogo.dataUrl} alt="RecompraCRM" width={196} height={45} style={{ objectFit: "contain" }} />
				</div>
				<div style={{ display: "flex", alignItems: "center" }}>
					<div style={{ display: "flex", width: 40, height: 8, borderRadius: 99, background: background }} />
					<div style={{ display: "flex", width: 16, height: 8, borderRadius: 99, background: accent, marginLeft: 8 }} />
				</div>
			</div>
		</div>
	);
}
