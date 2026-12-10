import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { isFreeFormRewardAllowed } from "@/lib/point-of-interaction/free-form-reward";
import { resolvePoiHubAccess } from "@/lib/point-of-interaction/hub-access";
import { db } from "@/services/drizzle";
import { cashbackProgramPrizes, cashbackProgramTransactions, coupons, sales, sellers } from "@/services/drizzle/schema";
import dayjs from "dayjs";
import { and, asc, count, desc, eq, gte, isNotNull, isNull, like, lte, ne, or, sql } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

/** Mesmo marcador de origem do histórico: vendas do ponto de interação têm `idExterno` "POI-…". */
const POI_SALE_EXTERNAL_ID_PATTERN = "POI-%";
const COUPON_ENDING_WINDOW_DAYS = 7;

const GetPoiHubSummaryInputSchema = z.object({
	// "Hoje" vem do cliente (useDayKey + resolveTodayRange): a página fica aberta o dia inteiro.
	todayAfter: z
		.string({ invalid_type_error: "Tipo inválido para início do dia." })
		.optional()
		.nullable()
		.transform((v) => (v ? new Date(v) : dayjs().startOf("day").toDate())),
	todayBefore: z
		.string({ invalid_type_error: "Tipo inválido para fim do dia." })
		.optional()
		.nullable()
		.transform((v) => (v ? new Date(v) : dayjs().endOf("day").toDate())),
});
export type TGetPoiHubSummaryInput = z.infer<typeof GetPoiHubSummaryInputSchema>;

type TPoiHubSummaryAccess = ReturnType<typeof resolvePoiHubAccess>;

async function getCashbackSummary({ organizacaoId }: { organizacaoId: string }) {
	const program = await db.query.cashbackPrograms.findFirst({
		where: (fields, { eq }) => eq(fields.organizacaoId, organizacaoId),
		columns: {
			id: true,
			ativo: true,
			terminologia: true,
			acumuloTipo: true,
			acumuloValor: true,
			resgateRegraValorMinimo: true,
			modalidadeDescontosPermitida: true,
			modalidadeRecompensasPermitida: true,
			modalidadeRecompensaAvulsaPermitida: true,
			acumuloPermitirViaPontoIntegracao: true,
			resgatePermitirViaPontoIntegracao: true,
		},
	});
	if (!program) return null;
	const [prizes] = await db
		.select({ total: count() })
		.from(cashbackProgramPrizes)
		.where(
			and(eq(cashbackProgramPrizes.programaId, program.id), eq(cashbackProgramPrizes.ativo, true), isNull(cashbackProgramPrizes.dataArquivamento)),
		);
	return {
		ativo: program.ativo,
		terminologia: program.terminologia,
		acumuloTipo: program.acumuloTipo,
		acumuloValor: program.acumuloValor,
		resgateRegraValorMinimo: program.resgateRegraValorMinimo,
		recompensasAtivas: prizes?.total ?? 0,
		descontosPermitidos: program.modalidadeDescontosPermitida,
		recompensasPermitidas: program.modalidadeRecompensasPermitida,
		recompensaAvulsaPermitida: isFreeFormRewardAllowed(program),
		// O que o programa permite pelo ponto: as "Regras do ponto" mostram, o programa edita.
		acumuloViaPonto: program.acumuloPermitirViaPontoIntegracao,
		resgateViaPonto: program.resgatePermitirViaPontoIntegracao,
	};
}

async function getCouponsSummary({ organizacaoId }: { organizacaoId: string }) {
	const now = new Date();
	const endingLimit = dayjs(now).add(COUPON_ENDING_WINDOW_DAYS, "day").endOf("day").toDate();
	const [row] = await db
		.select({
			ativos: count(),
			terminando:
				sql<number>`count(*) filter (where ${coupons.vigenciaFim} is not null and ${coupons.vigenciaFim} <= ${endingLimit.toISOString()})`.mapWith(
					Number,
				),
		})
		.from(coupons)
		.where(
			and(
				eq(coupons.organizacaoId, organizacaoId),
				eq(coupons.ativo, true),
				or(isNull(coupons.vigenciaInicio), lte(coupons.vigenciaInicio, now)),
				or(isNull(coupons.vigenciaFim), gte(coupons.vigenciaFim, now)),
			),
		);
	return { ativos: row?.ativos ?? 0, terminandoEmSeteDias: row?.terminando ?? 0 };
}

/**
 * Operadores e o que cada um registrou hoje no ponto de interação: as vendas (diretas ou aprovadas
 * a partir de uma solicitação, ambas gravam o operador) e as recompensas avulsas, que não têm venda.
 */
async function getSellersSummary({ organizacaoId, todayAfter, todayBefore }: { organizacaoId: string; todayAfter: Date; todayBefore: Date }) {
	const [sellerRows, saleCounts, freeFormCounts] = await Promise.all([
		db.query.sellers.findMany({
			where: eq(sellers.organizacaoId, organizacaoId),
			columns: { id: true, nome: true, identificador: true, avatarUrl: true, ativo: true },
			orderBy: [desc(sellers.ativo), asc(sellers.nome)],
		}),
		db
			.select({ operadorId: sales.operadorVendedorId, total: count() })
			.from(sales)
			.where(
				and(
					eq(sales.organizacaoId, organizacaoId),
					like(sales.idExterno, POI_SALE_EXTERNAL_ID_PATTERN),
					ne(sales.statusVenda, "CANCELADA"),
					isNotNull(sales.operadorVendedorId),
					gte(sales.dataVenda, todayAfter),
					lte(sales.dataVenda, todayBefore),
				),
			)
			.groupBy(sales.operadorVendedorId),
		db
			.select({ operadorId: cashbackProgramTransactions.operadorVendedorId, total: count() })
			.from(cashbackProgramTransactions)
			.where(
				and(
					eq(cashbackProgramTransactions.organizacaoId, organizacaoId),
					eq(cashbackProgramTransactions.tipo, "RESGATE"),
					isNull(cashbackProgramTransactions.vendaId),
					isNotNull(cashbackProgramTransactions.resgateRecompensaDescricao),
					// Estornada no programa: some como a venda cancelada some do histórico.
					ne(cashbackProgramTransactions.status, "EXPIRADO"),
					isNotNull(cashbackProgramTransactions.operadorVendedorId),
					gte(cashbackProgramTransactions.dataInsercao, todayAfter),
					lte(cashbackProgramTransactions.dataInsercao, todayBefore),
				),
			)
			.groupBy(cashbackProgramTransactions.operadorVendedorId),
	]);

	const todayByOperator = new Map<string, number>();
	for (const row of [...saleCounts, ...freeFormCounts]) {
		if (!row.operadorId) continue;
		todayByOperator.set(row.operadorId, (todayByOperator.get(row.operadorId) ?? 0) + row.total);
	}

	return {
		ativos: sellerRows.filter((seller) => seller.ativo).length,
		inativos: sellerRows.filter((seller) => !seller.ativo).length,
		lista: sellerRows.map((seller) => ({ ...seller, transacoesHoje: todayByOperator.get(seller.id) ?? 0 })),
	};
}

async function getPoiHubSummary({
	input,
	organizacaoId,
	access,
}: {
	input: TGetPoiHubSummaryInput;
	organizacaoId: string;
	access: TPoiHubSummaryAccess;
}) {
	// Só calcula o que a página vai mostrar: um bloco sem permissão nem chega a consultar.
	const [cashback, cupons, vendedores] = await Promise.all([
		access.cashback ? getCashbackSummary({ organizacaoId }) : Promise.resolve(null),
		access.cupons ? getCouponsSummary({ organizacaoId }) : Promise.resolve(null),
		access.vendedores ? getSellersSummary({ organizacaoId, todayAfter: input.todayAfter, todayBefore: input.todayBefore }) : Promise.resolve(null),
	]);
	return {
		data: { cashback, cupons, vendedores },
		message: "Resumo do ponto de interação carregado com sucesso.",
	};
}
export type TGetPoiHubSummaryOutput = Awaited<ReturnType<typeof getPoiHubSummary>>;

async function getPoiHubSummaryRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");

	const access = resolvePoiHubAccess({ organization: session.membership.organizacao, permissions: session.membership.permissoes });
	const searchParams = request.nextUrl.searchParams;
	const input = GetPoiHubSummaryInputSchema.parse({
		todayAfter: searchParams.get("todayAfter"),
		todayBefore: searchParams.get("todayBefore"),
	});
	const result = await getPoiHubSummary({ input, organizacaoId: session.membership.organizacao.id, access });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getPoiHubSummaryRoute });
