"use client";

import FeaturedCouponCard from "@/components/Coupons/FeaturedCouponCard";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import { uploadFile } from "@/lib/files-storage";
import { buildFeaturedCouponPreview } from "@/lib/coupons/shop-featured";
import { resizeImageFile } from "@/lib/images/resize-image-file";
import type { TUseInternalCouponState } from "@/state-hooks/use-internal-coupon-state";
import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];
/** Abaixo disso a foto estica no card de 3:1 de um celular de tela densa e fica borrada. */
const MIN_RECOMMENDED_WIDTH = 800;

type CouponShopCoverImageProps = {
	coupon: TUseInternalCouponState["state"]["coupon"];
	couponTargets: TUseInternalCouponState["state"]["couponTargets"];
	updateCoupon: TUseInternalCouponState["updateCoupon"];
};

/**
 * Imagem de capa do cupom na faixa de destaque da loja digital, com a prévia do card como a vitrine
 * vai mostrá-lo. A foto é reduzida no navegador e enviada assim que escolhida: o campo guarda só a
 * URL, então o cadastro, o construtor e a seção de edição salvam do mesmo jeito que qualquer campo.
 */
export default function CouponShopCoverImage({ coupon, couponTargets, updateCoupon }: CouponShopCoverImageProps) {
	const inputId = useId();
	const [isUploading, setIsUploading] = useState(false);
	const hasImage = !!coupon.imagemCapaUrl;
	const preview = buildFeaturedCouponPreview({ coupon, targets: couponTargets });

	async function handleFile(file: File | null) {
		if (!file) return;
		if (!ACCEPTED_TYPES.includes(file.type)) {
			toast.error("Envie uma imagem PNG, JPG ou WebP.");
			return;
		}
		setIsUploading(true);
		try {
			const resized = await resizeImageFile(file, { maxWidth: 1200 });
			const { url } = await uploadFile({ file: resized.file, fileName: `cupom ${coupon.codigo || coupon.titulo || "capa"}`, prefix: "syncrono" });
			updateCoupon({ imagemCapaUrl: url });
			if (resized.width < MIN_RECOMMENDED_WIDTH) toast.warning("A imagem é pequena e pode ficar borrada na loja. O ideal é 1200×400.");
		} catch (error) {
			toast.error(getErrorMessage(error));
		} finally {
			setIsUploading(false);
		}
	}

	return (
		<div className="flex w-full flex-col gap-2 pt-1">
			<div className="flex flex-col gap-0.5">
				<p className="text-xs font-semibold uppercase tracking-tight">Imagem de capa (opcional)</p>
				<p className="text-xs text-muted-foreground">
					Uma foto do produto ou do ambiente, sem texto: o título e a oferta aparecem por cima. Ideal 1200×400. Sem imagem, a faixa usa a cor do
					benefício.
				</p>
			</div>
			<div className="flex w-full flex-col gap-2 sm:max-w-md">
				<FeaturedCouponCard coupon={preview} layout="cover" className="w-full" />
				<div className="flex flex-wrap items-center gap-2">
					<Button variant="outline" size="xs" asChild disabled={isUploading}>
						<label htmlFor={inputId} className={isUploading ? "pointer-events-none opacity-60" : "cursor-pointer"}>
							{isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageUp className="h-3.5 w-3.5" />}
							{isUploading ? "ENVIANDO..." : hasImage ? "TROCAR IMAGEM" : "ENVIAR IMAGEM"}
						</label>
					</Button>
					{hasImage && !isUploading ? (
						<Button type="button" variant="ghost" size="xs" className="hover:text-destructive" onClick={() => updateCoupon({ imagemCapaUrl: null })}>
							<Trash2 className="h-3.5 w-3.5" />
							REMOVER
						</Button>
					) : null}
					<input
						id={inputId}
						type="file"
						accept=".png,.jpg,.jpeg,.webp"
						className="sr-only"
						tabIndex={-1}
						disabled={isUploading}
						onChange={(event) => {
							const file = event.target.files?.[0] ?? null;
							// Permite escolher o mesmo arquivo de novo depois de remover a imagem.
							event.target.value = "";
							void handleFile(file);
						}}
					/>
				</div>
			</div>
		</div>
	);
}
