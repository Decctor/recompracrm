import { getShopFeaturedCoupons } from "@/lib/coupons/shop-featured-data";
import { loadOrderFields } from "@/lib/custom-fields/sale-values";
import { sortGroupsByChannelOrder, sortProductsByChannelOrder } from "@/lib/products/sales-channels";
import { loadChannelState } from "@/lib/products/sales-channels-store";
import { getShopAvailability } from "@/lib/shop/availability";
import { getMostOrderedShopProductIds, getShopCatalogProducts, orderProductsByIds } from "@/lib/shop/catalog";
import { normalizeShopSettingsConfiguration } from "@/lib/shop/config";
import { db } from "@/services/drizzle";
import createHttpError from "http-errors";

export async function getShopCatalogData(orgId: string) {
	const organization = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, orgId),
		columns: {
			id: true,
			nome: true,
			slug: true,
			logoUrl: true,
			telefone: true,
			localizacaoCep: true,
			localizacaoEstado: true,
			localizacaoCidade: true,
			localizacaoBairro: true,
			localizacaoLogradouro: true,
			localizacaoNumero: true,
			localizacaoComplemento: true,
			corPrimaria: true,
			corPrimariaForeground: true,
			corSecundaria: true,
			corSecundariaForeground: true,
		},
	});
	if (!organization) throw new createHttpError.NotFound("Organização não encontrada.");

	const settings = await db.query.shopSettings.findFirst({
		where: (fields, { eq }) => eq(fields.organizacaoId, orgId),
	});
	if (!settings || !settings.ativo) throw new createHttpError.NotFound("Loja digital indisponível.");

	const configuracoes = normalizeShopSettingsConfiguration(settings.configuracoes);
	// A disconnected integration cannot remain advertised in public checkout.
	if (configuracoes.pagamento.online?.ativo) {
		const integration = await db.query.integrations.findFirst({
			where: (fields, { and, eq, inArray }) =>
				and(
					eq(fields.id, configuracoes.pagamento.online!.integracaoId ?? ""),
					eq(fields.organizacaoId, orgId),
					inArray(fields.tipo, ["PAGARME", "STRIPE_CONNECT", "ASAAS"]),
					eq(fields.ativo, true),
				),
			columns: { id: true },
		});
		if (!integration) configuracoes.pagamento.online.ativo = false;
	}
	const availability = getShopAvailability({ ativo: settings.ativo, configuracoes });
	// O estado do canal é lido aqui (e não só dentro do catálogo) porque a ordem dos grupos mora
	// nele: a mesma leitura serve para filtrar produtos e para ordenar a vitrine.
	const channelState = await loadChannelState({ orgId, canal: "SHOP" });
	const [cashbackProgram, catalogProducts, mostOrderedIds, orderFields] = await Promise.all([
		db.query.cashbackPrograms.findFirst({
			where: (fields, { and, eq }) => and(eq(fields.organizacaoId, orgId), eq(fields.ativo, true)),
			columns: {
				id: true,
				terminologia: true,
				modalidadeDescontosPermitida: true,
				modalidadeRecompensasPermitida: true,
				resgatePermitirViaLojaDigital: true,
				resgateLimiteTipo: true,
				resgateLimiteValor: true,
				resgateRegraValorMinimo: true,
			},
		}),
		getShopCatalogProducts({ orgId, configuracoes, channelState }),
		getMostOrderedShopProductIds({ orgId }),
		// Perguntas do pedido já resolvidas (definição + colocação): o checkout só renderiza.
		loadOrderFields({ organizacaoId: orgId, placements: configuracoes.camposPedido }),
	]);

	const groups = sortGroupsByChannelOrder(
		[...new Set(catalogProducts.map((product) => product.grupo).filter((group) => group && group.trim().length > 0))],
		channelState?.channel.ordemGrupos ?? [],
	);

	// Depois do catálogo porque o alcance de cada cupom depende do que a loja vende. A faixa é
	// acessória: uma falha aqui some com ela, nunca com a loja (a página trata erro do catálogo
	// inteiro como "loja indisponível").
	const featuredCoupons = await getShopFeaturedCoupons({ orgId, configuracoes, products: catalogProducts }).catch((error) => {
		console.error("[shop] cupons em destaque indisponíveis", error);
		return [];
	});

	const featuredProducts = orderProductsByIds(catalogProducts, configuracoes.produtos.destaqueIds);
	const mostOrderedProducts = orderProductsByIds(catalogProducts, mostOrderedIds);

	const blocks = configuracoes.aparencia.blocos
		.filter((block) => block.ativo)
		.toSorted((a, b) => a.ordem - b.ordem)
		.map((block) => ({
			...block,
			produtos: block.tipo === "EM_DESTAQUE" ? featuredProducts : block.tipo === "MAIS_PEDIDOS" ? mostOrderedProducts : [],
			grupos: block.tipo === "GRUPOS_PRODUTOS" ? groups : [],
		}));

	return {
		organization,
		shopSettings: {
			id: settings.id,
			organizacaoId: settings.organizacaoId,
			ativo: settings.ativo,
			modo: settings.modo,
			configuracoes,
		},
		cashbackProgram,
		disponibilidade: {
			...availability,
			proximaAbertura: availability.proximaAbertura?.toISOString() ?? null,
		},
		groups,
		products: sortProductsByChannelOrder(catalogProducts, channelState?.channel.ordemProdutos ?? []),
		blocks,
		featuredCoupons,
		orderFields,
	};
}
export type TShopCatalogData = Awaited<ReturnType<typeof getShopCatalogData>>;

export async function getShopAvailabilityData(orgId: string) {
	const settings = await db.query.shopSettings.findFirst({
		where: (fields, { eq }) => eq(fields.organizacaoId, orgId),
		columns: { ativo: true, configuracoes: true },
	});
	if (!settings || !settings.ativo) throw new createHttpError.NotFound("Loja digital indisponível.");

	const configuracoes = normalizeShopSettingsConfiguration(settings.configuracoes);
	const availability = getShopAvailability({ ativo: settings.ativo, configuracoes });

	return {
		...availability,
		proximaAbertura: availability.proximaAbertura?.toISOString() ?? null,
	};
}
export type TShopAvailabilityData = Awaited<ReturnType<typeof getShopAvailabilityData>>;
