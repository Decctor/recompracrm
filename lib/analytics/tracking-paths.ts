// Superfícies do app e operacionais: fora do Control (pageviews, identify, view_*) e fora
// da captura de aquisição, que só faz sentido nas páginas públicas.
const TRACKING_DISABLED_PREFIXES = [
	"/dashboard",
	"/admin-dashboard",
	"/partner-dashboard",
	"/shop",
	"/testing",
	"/point-of-interaction",
	"/point-of-interaction-display",
	"/point-of-interaction-playbook",
];

export function shouldTrackPath(pathname: string) {
	return !TRACKING_DISABLED_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * Navegador de quem já entrou no app (a equipe, clientes). Marcado em qualquer página
 * com sessão e lido por `captureClientEvent`: eventos de aquisição (`lead`) desse
 * navegador não vão ao Control, onde contariam como lead e alimentariam a otimização
 * de anúncios. O PostHog segue recebendo tudo.
 */
export const KNOWN_USER_STORAGE_KEY = "recompra_usuario_conhecido";
