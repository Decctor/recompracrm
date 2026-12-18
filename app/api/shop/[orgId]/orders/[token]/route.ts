import { buildPaymentChargePublicUrl } from "@/lib/payment-charges/tokens";
import { appApiHandler } from "@/lib/app-api";
import { loadSaleOrderFieldAnswers } from "@/lib/custom-fields/sale-values";
import { normalizeShopSettingsConfiguration } from "@/lib/shop/config";
import { buildShopOrderWhatsappMessage, buildWhatsappMessageUrl } from "@/lib/shop/order-whatsapp-message";
import type { TAppliedCoupon } from "@/schemas/coupons";
import type { TShopRewardSnapshot } from "@/schemas/shop";
import { db } from "@/services/drizzle";
import { shopOrderRequests, shopSettings } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";
import z from "zod";

const GetPublicShopOrderInputSchema = z.object({
	orgId: z.string({ required_error: "Organização não informada.", invalid_type_error: "Tipo não válido para organização." }).min(1),
	token: z
		.string({ required_error: "Token do pedido não informado.", invalid_type_error: "Tipo não válido para token do pedido." })
		.uuid("Token do pedido inválido."),
});
export type TGetPublicShopOrderInput = z.infer<typeof GetPublicShopOrderInputSchema>;

type TShopDraftMetadata = {
	shop?: {
		criadoEm?: string;
		subtotalItens?: number;
		cashbackResgateSolicitado?: number;
		cupom?: TAppliedCoupon | null;
		recompensas?: TShopRewardSnapshot[] | null;
		// Formato anterior a múltiplas recompensas (pedidos antigos).
		recompensa?: TShopRewardSnapshot | null;
		pagamento?: {
			metodo?: string;
			descricao?: string;
			observacoes?: string | null;
		};
		entrega?: { modalidade?: "RETIRADA" | "ENTREGA"; taxa?: number };
	};
};

type TShopItemMetadata = {
	nome?: string;
	codigo?: string;
	imagemUrl?: string | null;
	valorUnitarioBase?: number;
};

function hashPublicAccessToken(token: string) {
	return createHash("sha256").update(token).digest("hex");
}

function getPathParams(pathname: string) {
	const segments = pathname.split("/");
	return { orgId: segments[3], token: segments[5] };
}

function maskCep(value: string | null) {
	if (!value) return null;
	const digits = value.replace(/\D/g, "");
	return digits.length >= 5 ? digits.slice(0, 3) + "**-***" : "***";
}

function maskDeliveryAddress(
	location: {
		localizacaoCep: string | null;
		localizacaoEstado: string | null;
		localizacaoCidade: string | null;
		localizacaoBairro: string | null;
		localizacaoLogradouro: string | null;
	} | null,
) {
	if (!location) return null;
	return {
		logradouro: location.localizacaoLogradouro,
		numero: "**",
		bairro: location.localizacaoBairro,
		cidade: location.localizacaoCidade,
		estado: location.localizacaoEstado,
		cep: maskCep(location.localizacaoCep),
	};
}

async function getPublicShopOrder({ input }: { input: TGetPublicShopOrderInput }) {
	const requestRecord = await db.query.shopOrderRequests.findFirst({
		where: and(
			eq(shopOrderRequests.organizacaoId, input.orgId),
			eq(shopOrderRequests.publicAccessTokenHash, hashPublicAccessToken(input.token)),
			eq(shopOrderRequests.status, "CONCLUIDO"),
		),
		with: {
			organizacao: {
				columns: {
					nome: true,
					logoUrl: true,
					telefone: true,
					corPrimaria: true,
					corPrimariaForeground: true,
					corSecundaria: true,
					corSecundariaForeground: true,
				},
			},
			venda: {
				columns: {
					id: true,
					valorTotal: true,
					descontosTotal: true,
					acrescimosTotal: true,
					entregaModalidade: true,
					observacoes: true,
					rascunhoMetadados: true,
					dataVenda: true,
					statusVenda: true,
					statusAtendimento: true,
					canal: true,
				},
				with: {
					cobrancas: {
						columns: { id: true, origem: true, status: true, dataExpiracao: true, metodoPago: true },
						orderBy: (fields, { desc }) => desc(fields.dataInsercao),
					},
					cliente: { columns: { nome: true, telefone: true } },
					entregaLocalizacao: {
						columns: {
							localizacaoCep: true,
							localizacaoEstado: true,
							localizacaoCidade: true,
							localizacaoBairro: true,
							localizacaoLogradouro: true,
							localizacaoNumero: true,
							localizacaoComplemento: true,
						},
					},
					itens: {
						columns: {
							id: true,
							quantidade: true,
							valorVendaUnitario: true,
							valorVendaTotalBruto: true,
							valorTotalDesconto: true,
							valorVendaTotalLiquido: true,
							observacoes: true,
							metadados: true,
						},
						with: {
							produto: { columns: { nome: true, imagemCapaUrl: true } },
							produtoVariante: { columns: { nome: true, imagemCapaUrl: true } },
							adicionais: {
								columns: {
									id: true,
									nome: true,
									quantidade: true,
									valorUnitario: true,
									valorTotal: true,
								},
								with: {
									opcao: {
										columns: {},
										with: { produtoAddOn: { columns: { nome: true } } },
									},
								},
							},
						},
					},
					transacoesCashback: {
						columns: {
							id: true,
							tipo: true,
							valor: true,
							status: true,
						},
					},
				},
			},
		},
	});

	if (!requestRecord?.venda || requestRecord.venda.canal !== "SHOP") {
		throw new createHttpError.NotFound("Pedido não encontrado.");
	}

	const sale = requestRecord.venda;
	const charge = sale.cobrancas.find((charge) => charge.origem === "LOJA");
	const metadata = sale.rascunhoMetadados as TShopDraftMetadata | null;
	const shopMetadata = metadata?.shop;
	const settings = await db.query.shopSettings.findFirst({
		where: eq(shopSettings.organizacaoId, input.orgId),
		columns: { configuracoes: true },
	});
	const configuration = normalizeShopSettingsConfiguration(settings?.configuracoes);
	const orderFieldAnswers = await loadSaleOrderFieldAnswers({ organizacaoId: input.orgId, vendaId: sale.id });
	const cashbackAccumulated = sale.transacoesCashback
		.filter((transaction) => transaction.tipo === "ACÚMULO" && transaction.status !== "EXPIRADO")
		.reduce((sum, transaction) => sum + transaction.valor, 0);

	const order = {
		orderNumber: sale.id.slice(0, 8).toUpperCase(),
		createdAt: shopMetadata?.criadoEm ?? sale.dataVenda?.toISOString() ?? null,
		checkedAt: new Date().toISOString(),
		status: sale.statusVenda,
		statusAtendimento: sale.statusAtendimento,
		deliveryMode: sale.entregaModalidade,
		items: sale.itens.map((item) => {
			const itemMetadata = item.metadados as TShopItemMetadata | null;
			return {
				id: item.id,
				name: itemMetadata?.nome ?? item.produtoVariante?.nome ?? item.produto?.nome ?? "Produto",
				imageUrl: itemMetadata?.imagemUrl ?? item.produtoVariante?.imagemCapaUrl ?? item.produto?.imagemCapaUrl ?? null,
				quantity: item.quantidade,
				unitPrice: item.valorVendaUnitario,
				grossTotal: item.valorVendaTotalBruto,
				discount: item.valorTotalDesconto,
				total: item.valorVendaTotalLiquido,
				modifiers: item.adicionais.map((modifier) => ({
					id: modifier.id,
					name: modifier.nome,
					quantity: modifier.quantidade,
					unitPrice: modifier.valorUnitario,
					total: modifier.valorTotal,
				})),
			};
		}),
		subtotal: shopMetadata?.subtotalItens ?? sale.itens.reduce((sum, item) => sum + item.valorVendaTotalBruto, 0),
		discount: sale.descontosTotal ?? 0,
		coupon: shopMetadata?.cupom
			? {
					code: shopMetadata.cupom.codigo ?? null,
					title: shopMetadata.cupom.titulo ?? null,
					discount: shopMetadata.cupom.valorDesconto,
					// Cupom de frete grátis: não abate dos itens, isenta a taxa de entrega.
					freeShipping: (shopMetadata.cupom.taxaEntregaIsenta ?? 0) > 0,
				}
			: null,
		rewards: (shopMetadata?.recompensas ?? (shopMetadata?.recompensa ? [shopMetadata.recompensa] : [])).map((reward) => ({
			title: reward.titulo,
			points: reward.valor,
			commercialValue: reward.valorVenda,
			quantity: reward.quantidade ?? 1,
			imageUrl: reward.imagemCapaUrl,
		})),
		additions: sale.acrescimosTotal ?? 0,
		total: sale.valorTotal,
		payment: {
			status: charge?.status ?? null,
			expiresAt: charge?.dataExpiracao?.toISOString() ?? null,
			url:
				charge?.status === "ABERTA" && (!charge.dataExpiracao || charge.dataExpiracao > new Date()) && sale.statusVenda === "CONFIRMADA"
					? buildPaymentChargePublicUrl(charge.id)
					: null,
			method: charge?.metodoPago ?? (charge ? null : (shopMetadata?.pagamento?.metodo ?? null)),
			description: shopMetadata?.pagamento?.descricao ?? null,
		},
		deliveryAddress: maskDeliveryAddress(sale.entregaLocalizacao),
		notes: sale.observacoes,
		answers: orderFieldAnswers.map((answer) => ({ question: answer.campoTitulo, answer: answer.valorTitulo })),
		cashback: {
			redeemed: shopMetadata?.cashbackResgateSolicitado ?? 0,
			accumulated: cashbackAccumulated,
		},
	};

	// A página pública mascara o endereço; a mensagem não, porque é a loja quem a recebe e precisa
	// do endereço para entregar. Só quem tem o token (o próprio cliente) chega a esta resposta.
	const rewardsDiscount = order.rewards.reduce((sum, reward) => sum + reward.commercialValue * reward.quantity, 0);
	const location = sale.entregaLocalizacao;
	const whatsappMessage = buildShopOrderWhatsappMessage({
		organizationName: requestRecord.organizacao.nome,
		orderNumber: order.orderNumber,
		client: sale.cliente ? { nome: sale.cliente.nome, telefone: sale.cliente.telefone } : null,
		deliveryMode: sale.entregaModalidade,
		address: location
			? {
					logradouro: location.localizacaoLogradouro,
					numero: location.localizacaoNumero,
					complemento: location.localizacaoComplemento,
					bairro: location.localizacaoBairro,
					cidade: location.localizacaoCidade,
					estado: location.localizacaoEstado,
					cep: location.localizacaoCep,
				}
			: null,
		paymentMethod: order.payment.method,
		items: sale.itens.map((item) => {
			const itemMetadata = item.metadados as TShopItemMetadata | null;
			const modifiersTotal = item.adicionais.reduce((sum, modifier) => sum + modifier.valorTotal, 0);
			return {
				nome: itemMetadata?.nome ?? item.produtoVariante?.nome ?? item.produto?.nome ?? "Produto",
				quantidade: item.quantidade,
				valorUnitarioBase: itemMetadata?.valorUnitarioBase ?? item.valorVendaUnitario - modifiersTotal,
				valorTotalBruto: item.valorVendaTotalBruto,
				observacoes: item.observacoes,
				adicionais: item.adicionais.map((modifier) => ({
					nome: modifier.nome,
					grupo: modifier.opcao?.produtoAddOn?.nome ?? null,
					quantidade: modifier.quantidade,
					valorUnitario: modifier.valorUnitario,
					valorTotal: modifier.valorTotal,
				})),
			};
		}),
		subtotal: order.subtotal,
		coupon: order.coupon ? { code: order.coupon.code, discount: order.coupon.discount } : null,
		cashbackRedeemed: order.cashback.redeemed,
		rewards: order.rewards.map((reward) => ({
			title: reward.title,
			value: reward.commercialValue * reward.quantity,
		})),
		otherDiscount: Math.max(0, order.discount - (order.coupon?.discount ?? 0) - order.cashback.redeemed - rewardsDiscount),
		deliveryFee: shopMetadata?.entrega?.taxa ?? order.additions,
		estimatedMinutes: sale.entregaModalidade === "ENTREGA" ? configuration.atendimento.entrega.prazoMinutos : configuration.operacao.preparoMinutos,
		total: order.total,
		notes: order.notes,
		answers: order.answers,
	});

	return {
		data: {
			order,
			organization: requestRecord.organizacao,
			whatsappUrl:
				sale.statusAtendimento === "AGUARDANDO_PAGAMENTO" ? null : buildWhatsappMessageUrl(requestRecord.organizacao.telefone, whatsappMessage),
		},
		message: "Pedido carregado com sucesso.",
	};
}
export type TGetPublicShopOrderOutput = Awaited<ReturnType<typeof getPublicShopOrder>>;

async function getPublicShopOrderRoute(request: NextRequest) {
	const input = GetPublicShopOrderInputSchema.parse(getPathParams(request.nextUrl.pathname));
	const result = await getPublicShopOrder({ input });
	return NextResponse.json(result, {
		headers: {
			"Cache-Control": "private, no-store",
		},
	});
}

export const GET = appApiHandler({ GET: getPublicShopOrderRoute });
