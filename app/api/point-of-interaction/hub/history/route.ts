import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { resolvePoiHubAccess } from "@/lib/point-of-interaction/hub-access";
import { buildPoiHubHistory, type TPoiHubPerson } from "@/lib/point-of-interaction/hub-history";
import type { TPoiTransactionRequestSummary } from "@/lib/point-of-interaction/transaction-requests";
import { POI_TRANSACTION_REJECTION_REASON_LABELS, PoiHubEventKindEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { cashbackProgramTransactions, clients, couponRedemptions, poiTransactionRequests, sales } from "@/services/drizzle/schema";
import dayjs from "dayjs";
import { and, eq, gte, inArray, isNull, isNotNull, like, lte, ne, or } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/** O histórico agrupa em memória: o período tem teto para a leitura não crescer sem limite. */
const MAX_PERIOD_DAYS = 31;
/** Teto de vendas lidas no período. Um balcão movimentado faz centenas por dia, não milhares. */
const MAX_SALES = 3000;
/**
 * Vendas registradas pelo ponto de interação (painel, kiosk ou mobile) recebem `idExterno`
 * "POI-…" em `processPointOfInteractionTransaction`. É o único marcador de origem que existe.
 */
const POI_SALE_EXTERNAL_ID_PATTERN = "POI-%";
const POI_CLIENT_ACQUISITION_CHANNEL = "PONTO DE INTERAÇÃO";

const GetPoiHubHistoryInputSchema = z.object({
	periodAfter: z
		.string({ invalid_type_error: "Tipo inválido para início do período." })
		.optional()
		.nullable()
		.transform((v) => (v ? new Date(v) : dayjs().subtract(1, "day").startOf("day").toDate())),
	periodBefore: z
		.string({ invalid_type_error: "Tipo inválido para fim do período." })
		.optional()
		.nullable()
		.transform((v) => (v ? new Date(v) : dayjs().endOf("day").toDate())),
	kinds: z
		.string({ invalid_type_error: "Tipo inválido para tipos de evento." })
		.optional()
		.nullable()
		.transform((v) => (v ? v.split(",").filter(Boolean) : []))
		.pipe(z.array(PoiHubEventKindEnum)),
	operatorIds: z
		.string({ invalid_type_error: "Tipo inválido para operadores." })
		.optional()
		.nullable()
		.transform((v) => (v ? v.split(",").filter(Boolean) : [])),
});
export type TGetPoiHubHistoryInput = z.infer<typeof GetPoiHubHistoryInputSchema>;

function person(entity: { id: string; nome: string } | null | undefined): TPoiHubPerson | null {
	return entity ? { id: entity.id, nome: entity.nome } : null;
}

/** Quantidade de uma linha de recompensa: gravada em `metadados.recompensa.quantidade`; 1 nas antigas. */
function readPrizeQuantity(metadados: unknown) {
	const quantity = (metadados as { recompensa?: { quantidade?: unknown } } | null)?.recompensa?.quantidade;
	return typeof quantity === "number" && quantity > 0 ? quantity : 1;
}

async function getPoiHubHistory({ input, organizacaoId }: { input: TGetPoiHubHistoryInput; organizacaoId: string }) {
	const { periodAfter, periodBefore } = input;
	if (periodAfter > periodBefore) throw new createHttpError.BadRequest("O início do período deve ser anterior ao fim.");
	if (dayjs(periodBefore).diff(periodAfter, "day", true) > MAX_PERIOD_DAYS)
		throw new createHttpError.BadRequest(`O histórico do ponto de interação cobre no máximo ${MAX_PERIOD_DAYS} dias.`);

	const poiSales = await db.query.sales.findMany({
		where: and(
			eq(sales.organizacaoId, organizacaoId),
			like(sales.idExterno, POI_SALE_EXTERNAL_ID_PATTERN),
			ne(sales.statusVenda, "CANCELADA"),
			gte(sales.dataVenda, periodAfter),
			lte(sales.dataVenda, periodBefore),
		),
		columns: { id: true, dataVenda: true, valorTotal: true, descontosTotal: true },
		with: {
			cliente: { columns: { id: true, nome: true } },
			operadorVendedor: { columns: { id: true, nome: true } },
		},
		limit: MAX_SALES,
	});
	const saleIds = poiSales.map((sale) => sale.id);

	const cashbackColumns = {
		id: true,
		vendaId: true,
		tipo: true,
		valor: true,
		dataInsercao: true,
		metadados: true,
		resgateRecompensaDescricao: true,
	} as const;
	const cashbackRelations = {
		cliente: { columns: { id: true, nome: true } },
		operadorVendedor: { columns: { id: true, nome: true } },
		resgateRecompensa: { columns: { titulo: true } },
	} as const;

	const [saleTransactions, freeFormTransactions, saleCoupons, rejectedRequests, signups] = await Promise.all([
		saleIds.length > 0
			? db.query.cashbackProgramTransactions.findMany({
					where: and(
						eq(cashbackProgramTransactions.organizacaoId, organizacaoId),
						inArray(cashbackProgramTransactions.vendaId, saleIds),
						inArray(cashbackProgramTransactions.tipo, ["ACÚMULO", "RESGATE"]),
					),
					columns: cashbackColumns,
					with: cashbackRelations,
				})
			: Promise.resolve([]),
		// Recompensa avulsa: o único resgate do ponto de interação que não gera venda.
		db.query.cashbackProgramTransactions.findMany({
			where: and(
				eq(cashbackProgramTransactions.organizacaoId, organizacaoId),
				eq(cashbackProgramTransactions.tipo, "RESGATE"),
				isNull(cashbackProgramTransactions.vendaId),
				isNull(cashbackProgramTransactions.resgateRecompensaId),
				isNotNull(cashbackProgramTransactions.resgateRecompensaDescricao),
				// Estornada no programa: some como a venda cancelada some do histórico.
				ne(cashbackProgramTransactions.status, "EXPIRADO"),
				gte(cashbackProgramTransactions.dataInsercao, periodAfter),
				lte(cashbackProgramTransactions.dataInsercao, periodBefore),
			),
			columns: cashbackColumns,
			with: cashbackRelations,
		}),
		saleIds.length > 0
			? db.query.couponRedemptions.findMany({
					where: and(eq(couponRedemptions.organizacaoId, organizacaoId), inArray(couponRedemptions.vendaId, saleIds)),
					columns: { id: true, vendaId: true, cupomCodigo: true, valorDesconto: true },
				})
			: Promise.resolve([]),
		db.query.poiTransactionRequests.findMany({
			where: and(
				eq(poiTransactionRequests.organizacaoId, organizacaoId),
				eq(poiTransactionRequests.status, "REJEITADO"),
				or(
					and(gte(poiTransactionRequests.dataRejeicao, periodAfter), lte(poiTransactionRequests.dataRejeicao, periodBefore)),
					and(
						isNull(poiTransactionRequests.dataRejeicao),
						gte(poiTransactionRequests.dataInsercao, periodAfter),
						lte(poiTransactionRequests.dataInsercao, periodBefore),
					),
				),
			),
			columns: { id: true, dataInsercao: true, dataRejeicao: true, resumoSolicitacao: true },
			with: {
				cliente: { columns: { id: true, nome: true } },
				operadorAprovadorVendedor: { columns: { id: true, nome: true } },
			},
		}),
		db.query.clients.findMany({
			where: and(
				eq(clients.organizacaoId, organizacaoId),
				eq(clients.canalAquisicao, POI_CLIENT_ACQUISITION_CHANNEL),
				gte(clients.dataInsercao, periodAfter),
				lte(clients.dataInsercao, periodBefore),
			),
			columns: { id: true, nome: true, dataInsercao: true },
		}),
	]);

	const toCashbackSource = (transaction: (typeof saleTransactions)[number]) => ({
		id: transaction.id,
		vendaId: transaction.vendaId,
		tipo: transaction.tipo,
		valor: transaction.valor,
		data: transaction.dataInsercao,
		cliente: person(transaction.cliente),
		operador: person(transaction.operadorVendedor),
		recompensa: transaction.resgateRecompensa
			? { titulo: transaction.resgateRecompensa.titulo, quantidade: readPrizeQuantity(transaction.metadados) }
			: null,
		recompensaAvulsaDescricao: transaction.resgateRecompensaDescricao,
	});

	const dias = buildPoiHubHistory({
		sales: poiSales.map((sale) => ({
			id: sale.id,
			data: sale.dataVenda ?? new Date(0),
			valorTotal: sale.valorTotal,
			descontosTotal: sale.descontosTotal ?? 0,
			cliente: person(sale.cliente),
			operador: person(sale.operadorVendedor),
		})),
		cashbackTransactions: [...saleTransactions, ...freeFormTransactions].map(toCashbackSource),
		couponRedemptions: saleCoupons,
		rejectedRequests: rejectedRequests.map((request) => {
			// `resumoSolicitacao` é jsonb sem tipo no Drizzle; o formato persistido é o do builder.
			const resumo = request.resumoSolicitacao as Partial<TPoiTransactionRequestSummary> | null;
			const motivo = resumo?.rejeicao?.motivo ? POI_TRANSACTION_REJECTION_REASON_LABELS[resumo.rejeicao.motivo] : null;
			const clientName = request.cliente?.nome ?? resumo?.cliente?.nome ?? null;
			return {
				id: request.id,
				data: request.dataRejeicao ?? request.dataInsercao,
				cliente: request.cliente ? person(request.cliente) : clientName ? { id: `solicitacao:${request.id}`, nome: clientName } : null,
				operador: person(request.operadorAprovadorVendedor),
				valorBruto: resumo?.venda?.valorBruto ?? null,
				motivo: resumo?.rejeicao?.observacao?.trim() ? `${motivo ?? "Rejeitada"} · ${resumo.rejeicao.observacao.trim()}` : motivo,
			};
		}),
		// O filtro da consulta já exige `dataInsercao` no período; o `??` só satisfaz o tipo da coluna.
		signups: signups.map((client) => ({ data: client.dataInsercao ?? periodAfter, cliente: { id: client.id, nome: client.nome } })),
		filters: { tipos: input.kinds, operadorIds: input.operatorIds },
	});

	return {
		data: { dias, truncado: poiSales.length >= MAX_SALES },
		message: "Histórico do ponto de interação carregado com sucesso.",
	};
}
export type TGetPoiHubHistoryOutput = Awaited<ReturnType<typeof getPoiHubHistory>>;

async function getPoiHubHistoryRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	const access = resolvePoiHubAccess({ organization: session.membership.organizacao, permissions: session.membership.permissoes });
	if (!access.historico) throw new createHttpError.Forbidden("Você não possui permissão para visualizar o histórico do ponto de interação.");

	const searchParams = request.nextUrl.searchParams;
	const input = GetPoiHubHistoryInputSchema.parse({
		periodAfter: searchParams.get("periodAfter"),
		periodBefore: searchParams.get("periodBefore"),
		kinds: searchParams.get("kinds"),
		operatorIds: searchParams.get("operatorIds"),
	});
	const result = await getPoiHubHistory({ input, organizacaoId: session.membership.organizacao.id });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getPoiHubHistoryRoute });
