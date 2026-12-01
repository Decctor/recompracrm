import { db } from "@/services/drizzle";
import { cashbackProgramTransactions, cashbackPrograms } from "@/services/drizzle/schema";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import dayjs from "dayjs";

const EXPIRING_SOON_WINDOW_DAYS = 30;

/**
 * Quanto do saldo do cliente vence em breve, e quando vence o primeiro pedaço.
 *
 * Mesmo predicado do cron de aviso de expiração: acúmulos ativos com valor restante, com prazo
 * entre hoje e o fim da janela. A janela consultada é sempre de 30 dias; a janela INFORMADA é
 * limitada à validade do programa, porque nenhum acúmulo vence além de "agora + validade" e um
 * programa de 15 dias diria "nos próximos 30 dias" sobre um valor que é o saldo inteiro. Limitar
 * só o rótulo, e não a consulta, mantém as três leituras em paralelo.
 *
 * Lido pelo saldo do cliente no cashback e pelo card de cliente do hub do ponto de interação.
 */
export async function getClientCashbackExpiringSoon({ organizationId, clientId }: { organizationId: string; clientId: string }) {
	const today = new Date();
	const windowEndDate = dayjs(today).add(EXPIRING_SOON_WINDOW_DAYS, "day").endOf("day").toDate();

	const [program, [aggregate]] = await Promise.all([
		db.query.cashbackPrograms.findFirst({
			where: eq(cashbackPrograms.organizacaoId, organizationId),
			columns: { expiracaoRegraValidadeValor: true },
		}),
		db
			.select({
				valor: sql<number>`coalesce(sum(${cashbackProgramTransactions.valorRestante}), 0)`.mapWith(Number),
				proximaExpiracaoData: sql<Date | null>`min(${cashbackProgramTransactions.expiracaoData})`.mapWith((value) => (value ? new Date(value) : null)),
			})
			.from(cashbackProgramTransactions)
			.where(
				and(
					eq(cashbackProgramTransactions.organizacaoId, organizationId),
					eq(cashbackProgramTransactions.clienteId, clientId),
					eq(cashbackProgramTransactions.tipo, "ACÚMULO"),
					eq(cashbackProgramTransactions.status, "ATIVO"),
					gt(cashbackProgramTransactions.valorRestante, 0),
					gt(cashbackProgramTransactions.expiracaoData, today),
					lte(cashbackProgramTransactions.expiracaoData, windowEndDate),
				),
			),
	]);

	const validityDays = program?.expiracaoRegraValidadeValor ?? 0;
	const janelaDias = validityDays > 0 ? Math.min(EXPIRING_SOON_WINDOW_DAYS, Math.ceil(validityDays)) : EXPIRING_SOON_WINDOW_DAYS;

	return {
		valor: aggregate?.valor ?? 0,
		proximaExpiracaoData: aggregate?.proximaExpiracaoData ?? null,
		janelaDias,
	};
}
