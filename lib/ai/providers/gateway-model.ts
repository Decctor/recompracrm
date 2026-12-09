import { gateway, type LanguageModel } from "ai";

/**
 * Modelo pelo AI Gateway, ou `null` quando o Gateway não está disponível neste ambiente: ele
 * autentica pela chave (`AI_GATEWAY_API_KEY`) ou, na Vercel, pelo OIDC do deploy.
 */
export function gatewayAvailable() {
	return !!process.env.AI_GATEWAY_API_KEY || !!process.env.VERCEL;
}

export function gatewayModelIfAvailable(modelId: string): Exclude<LanguageModel, string> | null {
	if (!gatewayAvailable()) return null;
	return gateway(modelId);
}
