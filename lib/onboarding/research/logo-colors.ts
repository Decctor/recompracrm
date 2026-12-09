import sharp from "sharp";
import { getContrastRatio } from "@/lib/organizations/colors";

/*
 * Cor da marca a partir do logo encontrado pela pesquisa, sem modelo: a cor saturada mais
 * frequente. Fundo branco, contornos pretos e cinzas não contam. Um logo só preto e branco não tem
 * cor de marca: devolve null e a organização fica com as cores padrão.
 */

export type TBrandColors = { corPrimaria: string; corPrimariaForeground: string };

const toHex = (r: number, g: number, b: number) => `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** Saturação e luz (HSL, 0–1) de um pixel. */
function saturationAndLightness(r: number, g: number, b: number) {
	const max = Math.max(r, g, b) / 255;
	const min = Math.min(r, g, b) / 255;
	const lightness = (max + min) / 2;
	const saturation = max === min ? 0 : lightness > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min);
	return { saturation, lightness };
}

/** Texto sobre a cor: branco ou quase preto, o que tiver mais contraste. */
export function foregroundFor(hex: string) {
	return getContrastRatio(hex, "#ffffff") >= getContrastRatio(hex, "#111111") ? "#ffffff" : "#111111";
}

/**
 * Pixels RGBA → cor dominante. Agrupa em baldes de 32 níveis por canal e tira a média do balde mais
 * cheio entre os pixels opacos e com cor. Exige ao menos 4% dos pixels opacos para não eleger um
 * detalhe.
 */
export function dominantBrandColor(rgba: Uint8Array | Buffer): string | null {
	const buckets = new Map<number, { count: number; r: number; g: number; b: number }>();
	let opaque = 0;
	for (let i = 0; i + 3 < rgba.length; i += 4) {
		const [r, g, b, a] = [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
		if (a < 200) continue;
		opaque++;
		const { saturation, lightness } = saturationAndLightness(r, g, b);
		if (saturation < 0.25 || lightness < 0.12 || lightness > 0.92) continue;
		const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
		const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
		bucket.count++;
		bucket.r += r;
		bucket.g += g;
		bucket.b += b;
		buckets.set(key, bucket);
	}
	const best = [...buckets.values()].sort((a, b) => b.count - a.count)[0];
	if (!best || best.count < Math.max(1, opaque * 0.04)) return null;
	return toHex(best.r / best.count, best.g / best.count, best.b / best.count);
}

/** Bytes do logo (PNG/JPEG/WEBP) → cores da marca, ou null quando o logo não tem cor. */
export async function extractBrandColors(bytes: Uint8Array): Promise<TBrandColors | null> {
	try {
		const { data } = await sharp(bytes).resize(64, 64, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
		const corPrimaria = dominantBrandColor(data);
		return corPrimaria ? { corPrimaria, corPrimariaForeground: foregroundFor(corPrimaria) } : null;
	} catch {
		return null;
	}
}
