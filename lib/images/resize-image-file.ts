/**
 * Reduz uma imagem escolhida no navegador antes do upload: no máximo `maxWidth` de largura, em WebP
 * (ou JPEG, onde o navegador não codifica WebP — o Safari devolve PNG para `image/webp`).
 *
 * Serve para imagens que vão ao cliente final no celular, como a capa do cupom na vitrine: a foto
 * de 4000px da câmera não deve ser o que a loja carrega. Só roda no navegador.
 */
export async function resizeImageFile(file: File, { maxWidth = 1200, quality = 0.85 }: { maxWidth?: number; quality?: number } = {}) {
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, maxWidth / bitmap.width);
	const width = Math.round(bitmap.width * scale);
	const height = Math.round(bitmap.height * scale);

	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const context = canvas.getContext("2d");
	if (!context) {
		bitmap.close();
		return { file, width: bitmap.width, height: bitmap.height };
	}
	context.drawImage(bitmap, 0, 0, width, height);
	bitmap.close();

	const encode = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
	let blob = await encode("image/webp");
	if (!blob || blob.type !== "image/webp") blob = await encode("image/jpeg");
	if (!blob) return { file, width, height };

	const extension = blob.type === "image/webp" ? "webp" : "jpg";
	const baseName = file.name.replace(/\.[^.]+$/, "") || "imagem";
	return { file: new File([blob], `${baseName}.${extension}`, { type: blob.type }), width, height };
}
