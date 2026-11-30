import { cn } from "@/lib/utils";
import { getPaymentProviderBrand } from "@/lib/payment-charges/provider-brands";
import { Landmark } from "lucide-react";
import Image from "next/image";

type PaymentProviderAvatarProps = {
	tipo: string | null | undefined;
	className?: string;
};

/**
 * Símbolo do provedor numa pastilha branca com borda. A pastilha é branca também no tema escuro:
 * as marcas são coloridas sobre branco, e é assim que elas devem aparecer.
 */
export function PaymentProviderAvatar({ tipo, className }: PaymentProviderAvatarProps) {
	const brand = getPaymentProviderBrand(tipo);
	return (
		<span
			className={cn(
				"relative inline-flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-white",
				className,
			)}
		>
			{brand ? (
				<Image src={brand.icon} alt="" fill unoptimized className={cn("object-contain", brand.iconFilled ? "" : "p-[15%]")} />
			) : (
				<Landmark className="size-3 text-muted-foreground" />
			)}
		</span>
	);
}
