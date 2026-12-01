"use client";

import { GoogleTagManager } from "@next/third-parties/google";
import { usePathname } from "next/navigation";

// Superfícies públicas que mostram dado de cliente (nome, saldo, histórico) e carregam o id dele na
// URL. O GTM carrega o pixel da Meta e o Google Ads, que recebem a URL completa de cada página:
// sem esta exclusão, o perfil de um cliente da loja ia parar num terceiro a cada visita.
const GTM_DISABLED_PREFIXES = ["/point-of-interaction", "/redirects"];

function shouldLoadTagManager(pathname: string) {
	return !GTM_DISABLED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function GoogleTagManagerScript({ gtmId }: { gtmId: string }) {
	const pathname = usePathname();
	if (!shouldLoadTagManager(pathname)) return null;
	return <GoogleTagManager gtmId={gtmId} />;
}
