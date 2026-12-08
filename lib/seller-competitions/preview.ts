import type { TSellerCompetitionCriterion, TSellerCompetitionPrize } from "@/schemas/seller-competitions";
import { resolveMetricValues, type TSellerRawAggregates } from "./metrics";
import { computeScore, rankSellers, resolvePrizeAward } from "./scoring";
import type { TStandingRow } from "./visibility";

/**
 * Um time de exemplo para as prévias do cadastro: a tela do vendedor e a imagem do WhatsApp com as
 * regras que o gestor está escrevendo. Passa pela mesma conta da apuração (métricas, pontos,
 * posições, prêmios), então a prévia mostra o que a competição faria — não um desenho fixo.
 */

export const SAMPLE_VIEWER_ID = "exemplo-voce";

const SAMPLE_TEAM: { vendedorId: string; nome: string; aggregates: TSellerRawAggregates }[] = [
	{
		vendedorId: "exemplo-1",
		nome: "Ana Lima",
		aggregates: { valorVendido: 18_400, quantidadeVendas: 92, quantidadeVendasAcimaMinimo: 80, vendasIdentificadas: 74, novosClientes: 11, metaValor: 16_000 },
	},
	{
		vendedorId: "exemplo-2",
		nome: "Bruno Costa",
		aggregates: { valorVendido: 15_100, quantidadeVendas: 71, quantidadeVendasAcimaMinimo: 66, vendasIdentificadas: 60, novosClientes: 14, metaValor: 15_000 },
	},
	{
		vendedorId: SAMPLE_VIEWER_ID,
		nome: "Carla Dias",
		aggregates: { valorVendido: 12_900, quantidadeVendas: 64, quantidadeVendasAcimaMinimo: 55, vendasIdentificadas: 49, novosClientes: 8, metaValor: 14_000 },
	},
	{
		vendedorId: "exemplo-4",
		nome: "Diego Rocha",
		aggregates: { valorVendido: 9_800, quantidadeVendas: 58, quantidadeVendasAcimaMinimo: 41, vendasIdentificadas: 30, novosClientes: 5, metaValor: 12_000 },
	},
	{
		vendedorId: "exemplo-5",
		nome: "Elisa Prado",
		aggregates: { valorVendido: 6_300, quantidadeVendas: 33, quantidadeVendasAcimaMinimo: 28, vendasIdentificadas: 25, novosClientes: 3, metaValor: 10_000 },
	},
];

export function buildSampleStandingRows({ criteria, prizes }: { criteria: TSellerCompetitionCriterion[]; prizes: TSellerCompetitionPrize[] }): TStandingRow[] {
	const ranked = rankSellers(
		SAMPLE_TEAM.map((seller) => {
			const metricas = resolveMetricValues({ criteria, aggregates: seller.aggregates });
			return { vendedorId: seller.vendedorId, nome: seller.nome, avatarUrl: null, pontuacao: computeScore({ criteria, values: metricas }), metricas };
		}),
	);
	return ranked.map((row) => {
		const award = resolvePrizeAward({ posicao: row.posicao, pontuacao: row.pontuacao, prizes });
		return { ...row, premiacaoDescricao: award?.descricao ?? null, premiacaoValor: award?.valor ?? null };
	});
}
