import { type TCatalogOrigin, describeCatalogOrigin } from "@/lib/products/catalog-sync-owner";
import { Lock } from "lucide-react";

/** O que a edição rápida mostra no lugar da ação quando a integração de catálogo regrava o campo. */
export function CatalogLockNotice({ origin }: { origin: TCatalogOrigin }) {
	return (
		<div className="flex items-start gap-2.5 p-1">
			<Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
			<p className="text-xs leading-relaxed text-muted-foreground">
				<span className="font-medium text-foreground">Gerenciado {describeCatalogOrigin(origin)}.</span> Altere por lá; a próxima sincronização traz a
				mudança.
			</p>
		</div>
	);
}
