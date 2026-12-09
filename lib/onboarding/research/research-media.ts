import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
/** Onde a imagem copiada fica: o chamador decide (Storage público, pasta local nos testes). */
export interface FileStorage {
	save(input: { organizacaoId: string; bytes: Uint8Array; mimeType: string }): Promise<{ url: string; storageId: string }>;
}
import { isPublicResearchUrl } from "@/schemas/organization-research";

/*
 * Imagens achadas na pesquisa (logo do Instagram, fotos de itens) são URLs assinadas que expiram.
 * Antes de gravar em `organizations.logo_url` ou `catalog_items.imagem_url`, o servidor baixa e
 * guarda no storage da organização. A URL vem de fonte externa: só HTTPS público, sem
 * redirecionamento, host que não resolve para rede privada, até 5 MB, PNG/JPEG/WEBP conferidos
 * pelos bytes (não pelo cabeçalho).
 */

export const RESEARCH_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

/** IPv4/IPv6 de rede privada, loopback, link-local, CGNAT, multicast ou reservada. */
export function isPrivateAddress(address: string) {
	if (isIP(address) === 4) {
		const [a, b] = address.split(".").map(Number);
		return (
			a === 0 ||
			a === 10 ||
			a === 127 ||
			(a === 100 && b >= 64 && b <= 127) ||
			(a === 169 && b === 254) ||
			(a === 172 && b >= 16 && b <= 31) ||
			(a === 192 && b === 168) ||
			(a === 198 && (b === 18 || b === 19)) ||
			a >= 224
		);
	}
	const value = address.toLowerCase();
	if (value.startsWith("::ffff:")) return isPrivateAddress(value.slice(7));
	return value === "::" || value === "::1" || /^f[cd]/.test(value) || /^fe[89ab]/.test(value) || value.startsWith("ff");
}

/** Tipo pelos primeiros bytes; `null` para qualquer outra coisa (SVG, HTML, GIF…). */
export function sniffImageType(bytes: Uint8Array): "image/png" | "image/jpeg" | "image/webp" | null {
	if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
	if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
	if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP")
		return "image/webp";
	return null;
}

type TRehostDeps = {
	fetch?: typeof fetch;
	resolve?: (hostname: string) => Promise<string[]>;
	signal?: AbortSignal;
};

const resolveAll = async (hostname: string) => (await lookup(hostname, { all: true })).map((entry) => entry.address);

/** Baixa uma imagem pública e devolve os bytes conferidos, ou `null` se algo não bate. */
export async function downloadResearchImage(url: string, deps: TRehostDeps = {}) {
	if (!isPublicResearchUrl(url)) return null;
	try {
		const addresses = await (deps.resolve ?? resolveAll)(new URL(url).hostname);
		if (!addresses.length || addresses.some(isPrivateAddress)) return null;
		const response = await (deps.fetch ?? fetch)(url, {
			redirect: "error",
			signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(deps.signal ? [deps.signal] : [])]),
			headers: { Accept: "image/png,image/jpeg,image/webp" },
		});
		if (!response.ok || !response.body) return null;
		const declared = Number(response.headers.get("content-length") ?? 0);
		if (declared > RESEARCH_IMAGE_MAX_BYTES) return null;
		const reader = response.body.getReader();
		const chunks: Uint8Array[] = [];
		let size = 0;
		try {
			while (true) {
				const part = await reader.read();
				if (part.done) break;
				size += part.value.byteLength;
				if (size > RESEARCH_IMAGE_MAX_BYTES) return null;
				chunks.push(part.value);
			}
		} finally {
			await reader.cancel().catch(() => undefined);
		}
		const bytes = new Uint8Array(Buffer.concat(chunks));
		const mimeType = sniffImageType(bytes);
		return mimeType && size > 0 ? { bytes, mimeType } : null;
	} catch {
		return null;
	}
}

/**
 * Copia uma imagem da pesquisa para o storage da organização e devolve a URL absoluta (o driver
 * local devolve caminho relativo). `null` quando a imagem não pôde ser copiada: quem chama segue
 * sem imagem, nunca com a URL original que vai expirar.
 */
export async function rehostResearchImage({
	url,
	organizacaoId,
	storage,
	origin,
	...deps
}: TRehostDeps & { url: string; organizacaoId: string; storage: FileStorage; origin: string }) {
	const image = await downloadResearchImage(url, deps);
	if (!image) return null;
	try {
		const stored = await storage.save({ organizacaoId, bytes: image.bytes, mimeType: image.mimeType });
		return new URL(stored.url, origin).href;
	} catch {
		return null;
	}
}
