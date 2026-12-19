"use client";

import {
	ACQUISITION_COOKIE_MAX_AGE_SECONDS,
	ACQUISITION_COOKIE_NAME,
	captureAcquisitionTouch,
	parseAcquisitionTouch,
	resolveStoredAcquisitionTouch,
	serializeAcquisitionTouch,
} from "@/lib/acquisition/first-touch";
import { shouldTrackPath } from "@/lib/analytics/tracking-paths";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

function readCookie(name: string) {
	const prefix = `${name}=`;
	const entry = document.cookie.split("; ").find((part) => part.startsWith(prefix));
	return entry ? entry.slice(prefix.length) : null;
}

/**
 * Grava o primeiro toque (UTM, click IDs, referenciador, página de entrada) num cookie
 * first-party, lido na criação da organização (`POST /api/organizations`). Só nas páginas
 * públicas; regras em `lib/acquisition/first-touch.ts`.
 */
export function AcquisitionCapture() {
	const pathname = usePathname();

	useEffect(() => {
		if (!shouldTrackPath(pathname)) return;
		try {
			const current = captureAcquisitionTouch({ url: window.location.href, referrer: document.referrer || null, now: new Date() });
			const next = resolveStoredAcquisitionTouch({ stored: parseAcquisitionTouch(readCookie(ACQUISITION_COOKIE_NAME)), current });
			if (!next) return;
			const secure = window.location.protocol === "https:" ? "; Secure" : "";
			document.cookie = `${ACQUISITION_COOKIE_NAME}=${serializeAcquisitionTouch(next)}; Path=/; Max-Age=${ACQUISITION_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
		} catch (error) {
			console.error("[WARN] [ACQUISITION] Failed to capture first touch:", error);
		}
	}, [pathname]);

	return null;
}
