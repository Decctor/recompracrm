/**
 * Categorias da página de integrações, na ordem em que aparecem. Integração nova entra numa
 * categoria existente; categoria nova (ex.: marketing, comunicação) é uma linha aqui e uma seção
 * renderizada em `integrations-page.tsx`. A categoria some quando não tem nenhum card para a
 * organização — nunca aparece vazia.
 */
export const INTEGRATION_CATEGORIES = [
	{
		id: "VENDAS_DADOS",
		titulo: "Vendas e dados",
		descricao: "Sistemas de gestão, lojas virtuais e marketplaces que trazem vendas, clientes e produtos para o RecompraCRM.",
	},
	{
		id: "PAGAMENTOS",
		titulo: "Pagamentos e cobranças",
		descricao: "Contas que recebem por link, Pix, cartão e boleto, com o dinheiro caindo direto na conta da sua empresa.",
	},
] as const;

export type TIntegrationCategoryId = (typeof INTEGRATION_CATEGORIES)[number]["id"];
