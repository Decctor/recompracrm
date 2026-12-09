import { MonidError, type TJson, type TMonidTransport } from "./client";

/**
 * Cadastro da Receita Federal para um CNPJ (Strale). `null` quando a Receita não tem o número.
 * Caro: chame só por `lookupCnpj`, que guarda o resultado.
 */
export async function fetchReceitaCompany(transport: TMonidTransport, cnpj: string) {
	if (!/^\d{14}$/.test(cnpj)) throw new MonidError("RESPONSE");
	// CNPJ inexistente: a Strale responde 400 com "ReceitaWS returned HTTP 404" e não cobra (testado).
	const raw = await transport.executeRaw("api.strale.io", "/x402/brazilian-company-data", { queryParams: { cnpj } }, 1, {
		notFound: (provider) => provider.httpStatus === 404 || (provider.httpStatus === 400 && /HTTP 404/.test(JSON.stringify(provider.error ?? ""))),
	});
	if (raw === null) return null;
	if (!raw || typeof raw !== "object" || typeof (raw as TJson).company_name !== "string") throw new MonidError("RESPONSE");
	return raw as TJson;
}
