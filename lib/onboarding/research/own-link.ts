/*
 * O que a pessoa digita quando a empresa não está no Google: o @ do Instagram ou o site.
 */

/** "@loja", "instagram.com/loja" ou "loja.com.br" → o que a pesquisa entende. */
export function parseOwnLink(value: string): { instagram: string } | { site: string } | null {
	const text = value.trim();
	if (!text) return null;
	const fromUrl = text.match(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\/([a-z\d._]{1,30})/i)?.[1];
	if (fromUrl) return { instagram: fromUrl.toLowerCase() };
	if (/instagram\.com/i.test(text)) return null;
	const handle = text.match(/^@([a-z\d._]{1,30})$/i)?.[1] ?? (/[./]/.test(text) ? null : text.match(/^([a-z\d_]{1,30})$/i)?.[1]);
	if (handle) return { instagram: handle.toLowerCase() };
	try {
		const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
		return /^[a-z\d.-]+\.[a-z]{2,}$/i.test(url.hostname) ? { site: url.toString().replace(/^http:/i, "https:") } : null;
	} catch {
		return null;
	}
}
