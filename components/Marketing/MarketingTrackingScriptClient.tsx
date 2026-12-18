"use client";

import { KNOWN_USER_STORAGE_KEY, shouldTrackPath } from "@/lib/analytics/tracking-paths";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

type MarketingTrackingUser = {
	id: string;
	nome: string;
	email: string;
	telefone: string;
	organizacaoId?: string | null;
	organizacaoNome?: string | null;
};

type MarketingTrackingScriptClientProps = {
	sdkUrl?: string;
	writeKey?: string;
	pixelId?: string;
	user?: MarketingTrackingUser | null;
};

export function MarketingTrackingScriptClient({ sdkUrl, writeKey, pixelId, user }: MarketingTrackingScriptClientProps) {
	const pathname = usePathname();
	const userId = user?.id ?? null;

	useEffect(() => {
		if (!userId) return;
		try {
			window.localStorage.setItem(KNOWN_USER_STORAGE_KEY, "1");
		} catch {
			// Armazenamento bloqueado: o navegador só deixa de ser marcado.
		}
	}, [userId]);

	if (!sdkUrl || !writeKey || !shouldTrackPath(pathname)) return null;

	const bootstrap = user
		? `
window.ctrl = window.ctrl || { q: [] };
window.ctrl.q = window.ctrl.q || [];
window.ctrl.q.push(["identify", ${JSON.stringify(user.email)}, ${JSON.stringify({
				id: user.id,
				nome: user.nome,
				email: user.email,
				phone: user.telefone,
				telefone: user.telefone,
				organizacaoId: user.organizacaoId,
				organizacaoNome: user.organizacaoNome,
			})}]);
`
		: "";

	return (
		<>
			{bootstrap ? (
				<Script id="control-sdk-identify-bootstrap" strategy="afterInteractive">
					{bootstrap}
				</Script>
			) : null}
			<Script id="control-sdk" src={sdkUrl} data-write-key={writeKey} data-pixel-id={pixelId} strategy="afterInteractive" />
		</>
	);
}
