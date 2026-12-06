import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { getClientCashbackExpiringSoon } from "@/lib/cashback/expiring-soon";
import { getClientContext } from "@/lib/clients/context";
import { getListableCouponsForClient } from "@/lib/coupons/availability";
import { resolvePoiHubAccess } from "@/lib/point-of-interaction/hub-access";
import { mergePoiHubClientMovements, resolvePoiHubPrizeReach } from "@/lib/point-of-interaction/hub-client";
import { db } from "@/services/drizzle";
import { cashbackProgramPrizes, cashbackProgramTransactions, cashbackPrograms, clients } from "@/services/drizzle/schema";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const MOVEMENTS_LIMIT = 4;
/** Linhas lidas para montar as movimentações: acúmulo e resgate de uma venda são duas linhas. */
const MOVEMENT_ROWS_LIMIT = 24;
const PRIZES_LIMIT = 3;

const GetPoiHubClientInputSchema = z.object({
	clientId: z.string({
		required_error: "ID do cliente não informado.",
		invalid_type_error: "Tipo inválido para ID do cliente.",
	}),
});
export type TGetPoiHubClientInput = z.infer<typeof GetPoiHubClientInputSchema>;

/** Quantidade de uma linha de recompensa: gravada em `metadados.recompensa.quantidade`; 1 nas antigas. */
function readPrizeQuantity(metadados: unknown) {
	const quantity = (metadados as { recompensa?: { quantidade?: unknown } } | null)?.recompensa?.quantidade;
	return typeof quantity === "number" && quantity > 0 ? quantity : 1;
}

/**
 * O cliente como o balcão precisa vê-lo antes de registrar: saldo (e quanto vence), cupons que
 * valem no ponto de interação, recompensas ao alcance e as últimas movimentações de saldo.
 *
 * O perfil, o saldo e o histórico de compras vêm de `getClientContext`, a mesma composição do
 * painel do cliente. Os cupons NÃO: o contexto lista os do PDV, e aqui valem os do ponto de interação.
 */
async function getPoiHubClient({ input, organizacaoId }: { input: TGetPoiHubClientInput; organizacaoId: string }) {
	const [context, document, expiring, program, availableCoupons, movementRows] = await Promise.all([
		getClientContext({ input: { clientId: input.clientId }, organizacaoId }),
		db.query.clients.findFirst({
			where: and(eq(clients.id, input.clientId), eq(clients.organizacaoId, organizacaoId)),
			columns: { cpfCnpj: true },
		}),
		getClientCashbackExpiringSoon({ organizationId: organizacaoId, clientId: input.clientId }),
		db.query.cashbackPrograms.findFirst({
			where: eq(cashbackPrograms.organizacaoId, organizacaoId),
			columns: { id: true, terminologia: true, modalidadeRecompensasPermitida: true },
			with: {
				recompensas: {
					where: and(eq(cashbackProgramPrizes.ativo, true), isNull(cashbackProgramPrizes.dataArquivamento)),
					columns: { id: true, titulo: true, valor: true, imagemCapaUrl: true },
					orderBy: asc(cashbackProgramPrizes.valor),
				},
			},
		}),
		getListableCouponsForClient({ organizacaoId, clienteId: input.clientId, surface: "PONTO_INTERACAO" }).then((result) => result.coupons),
		db.query.cashbackProgramTransactions.findMany({
			where: and(
				eq(cashbackProgramTransactions.organizacaoId, organizacaoId),
				eq(cashbackProgramTransactions.clienteId, input.clientId),
				inArray(cashbackProgramTransactions.tipo, ["ACÚMULO", "RESGATE"]),
			),
			columns: { id: true, vendaId: true, tipo: true, valor: true, dataInsercao: true, metadados: true, resgateRecompensaDescricao: true },
			with: {
				venda: { columns: { valorTotal: true } },
				resgateRecompensa: { columns: { titulo: true } },
			},
			orderBy: desc(cashbackProgramTransactions.dataInsercao),
			limit: MOVEMENT_ROWS_LIMIT,
		}),
	]);

	const saldoDisponivel = context.data.cashback.saldoDisponivel;
	const prizes = program?.modalidadeRecompensasPermitida ? (program.recompensas ?? []) : [];

	return {
		data: {
			cliente: { ...context.data.cliente, cpfCnpj: document?.cpfCnpj ?? null },
			historico: context.data.historico,
			terminologia: program?.terminologia ?? "DINHEIRO",
			cashback: {
				saldoDisponivel,
				totalAcumulado: context.data.cashback.totalAcumulado,
				totalResgatado: context.data.cashback.totalResgatado,
				expirando: expiring,
			},
			cupons: availableCoupons.map((coupon) => ({
				id: coupon.id,
				titulo: coupon.titulo,
				codigo: coupon.codigo,
				beneficioTipo: coupon.beneficioTipo,
				beneficioValor: coupon.beneficioValor,
				condicoesTexto: coupon.condicoesTexto,
				vigenciaFim: coupon.atribuicaoVigente?.expiracaoData ?? coupon.vigenciaFim,
			})),
			recompensas: resolvePoiHubPrizeReach(prizes, saldoDisponivel, PRIZES_LIMIT),
			movimentacoes: mergePoiHubClientMovements(
				movementRows.map((row) => ({
					id: row.id,
					vendaId: row.vendaId,
					tipo: row.tipo,
					valor: row.valor,
					data: row.dataInsercao,
					vendaValorTotal: row.venda?.valorTotal ?? null,
					recompensa: row.resgateRecompensa ? { titulo: row.resgateRecompensa.titulo, quantidade: readPrizeQuantity(row.metadados) } : null,
					recompensaAvulsaDescricao: row.resgateRecompensaDescricao,
				})),
				MOVEMENTS_LIMIT,
			),
		},
		message: "Cliente carregado com sucesso.",
	};
}
export type TGetPoiHubClientOutput = Awaited<ReturnType<typeof getPoiHubClient>>;

async function getPoiHubClientRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	const access = resolvePoiHubAccess({ organization: session.membership.organizacao, permissions: session.membership.permissoes });
	if (!access.consultarClientes) throw new createHttpError.Forbidden("Você não possui permissão para consultar clientes.");

	const input = GetPoiHubClientInputSchema.parse({ clientId: request.nextUrl.searchParams.get("clientId") });
	const result = await getPoiHubClient({ input, organizacaoId: session.membership.organizacao.id });
	return NextResponse.json(result);
}

export const GET = appApiHandler({ GET: getPoiHubClientRoute });
