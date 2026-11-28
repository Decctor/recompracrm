// Interleaved 2 of 5 for bank boletos. The SVG follows visual-kits' path/quiet-zone pattern;
// Code128/EAN cannot encode a boleto barcode with the required bank symbology.
const PATTERNS = ["nnwwn", "wnnnw", "nwnnw", "wwnnn", "nnwnw", "wnwnn", "nwwnn", "nnnww", "wnnwn", "nwnwn"];
export function boletoBarcodePath(code: string) {
	if (!/^\d{44}$/.test(code)) return null;
	const widths: number[] = [1, 1, 1, 1];
	for (let i = 0; i < code.length; i += 2) {
		const bars = PATTERNS[Number(code[i])];
		const spaces = PATTERNS[Number(code[i + 1])];
		for (let j = 0; j < 5; j++) widths.push(bars[j] === "w" ? 3 : 1, spaces[j] === "w" ? 3 : 1);
	}
	widths.push(3, 1, 1);
	let x = 10;
	let path = "";
	for (const [index, width] of widths.entries()) {
		if (index % 2 === 0) path += `M${x} 0h${width}v50h-${width}z`;
		x += width;
	}
	return { path, width: x + 10 };
}
