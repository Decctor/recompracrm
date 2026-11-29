import "@/utils/scripts/load-next-env";

import { connection, db } from "@/services/drizzle";
import { financialTransactions, sales, salesSessionReconciliations, salesSessions } from "@/services/drizzle/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * Vincula ao caixa o dinheiro recebido na entrega que ficou fora dele.
 *
 * Até a correção em `processSaleAttendanceStatusChange` / `settleManagedSaleOfflinePayments`, a
 * baixa do pagamento de um pedido de entrega ou retirada (loja digital, iFood, PDV) efetivava a
 * transação sem `sessaoVendaId`: o dinheiro que o entregador devolvia aparecia no Histórico e no
 * faturamento, mas não no "esperado na gaveta", e o fechamento acusava uma sobra que não existia.
 *
 * Alvo: ENTRADA em DINHEIRO de venda CONFIRMADA, sem caixa, efetivada depois de criada (> 60 s —
 * nasceu pendente e foi baixada na entrega), sem cobrança remota nem maquininha. O caixa é o que
 * estava aberto no momento da efetivação; com dois abertos, o da mesma conta financeira; se ainda
 * houver ambiguidade, a transação fica de fora e é listada.
 *
 * Só dinheiro: é o único método que a gaveta conta (os demais não têm valor informado), então é
 * o único que muda a diferença do fechamento. Cartão e Pix recebidos na entrega passam a entrar
 * no caixa daqui para frente, como no PDV.
 *
 * Caixa fechado/conferido: soma o valor vinculado ao esperado de DINHEIRO (delta, preservando o
 * que já estava congelado), recalcula a diferença contra o valor informado e anota a correção em
 * `observacoesFechamento`. A venda entra na lista do caixa quando ainda não tem caixa e a política
 * permite (VENDEDOR_UNICO só aceita vendas do vendedor do caixa).
 *
 * DRY-RUN por padrão; grava um snapshot do "antes" em ../recompracrm-tmpworks para reversão.
 *   npx tsx ./scripts/backfill-delivery-cash-receipts-sessions.ts [--org=<id>] [--sessions=<id>,<id>] [--commit]
 */

function arg(name: string) {
	const found = process.argv.find((value) => value.startsWith(`--${name}=`));
	return found ? found.slice(name.length + 3) : undefined;
}
const commit = process.argv.includes("--commit");
const orgFilter = arg("org");
// Lista de caixas (id ou prefixo) a corrigir. Sem ela, todos os elegíveis.
const sessionFilter =
	arg("sessions")
		?.split(",")
		.map((value) => value.trim())
		.filter(Boolean) ?? null;

type TCandidate = {
	transacao_id: string;
	organizacao_id: string;
	org_nome: string;
	valor: number;
	conta_financeira_id: string | null;
	data_efetivacao: Date;
	venda_id: string;
	venda_sessao_id: string | null;
	vendedor_id: string | null;
	canal: string | null;
	entrega_modalidade: string | null;
	cliente_nome: string | null;
	sessoes: { id: string; contaFinanceiraId: string | null; status: string; politica: string; vendedorPadraoId: string | null }[];
};

const cents = (value: number) => Math.round(value * 100);
const money = (value: number) => (value / 100).toFixed(2);

async function main() {
	console.log(`Modo: ${commit ? "COMMIT" : "DRY-RUN"}${orgFilter ? ` | Organização: ${orgFilter}` : " | Todas as organizações"}\n`);

	const candidates = (
		await connection`
		select ft.id as transacao_id, ft.organizacao_id, o.nome as org_nome, ft.valor, ft.conta_financeira_id, ft.data_efetivacao,
			s.id as venda_id, s.sessao_venda_id as venda_sessao_id, s.vendedor_id, s.canal, s.entrega_modalidade, c.nome as cliente_nome,
			coalesce((
				select json_agg(json_build_object('id', ss.id, 'contaFinanceiraId', ss.conta_financeira_id, 'status', ss.status,
					'politica', ss.politica, 'vendedorPadraoId', ss.vendedor_padrao_id) order by ss.data_abertura)
				from ampmais_sales_sessions ss
				where ss.organizacao_id = ft.organizacao_id and ss.status <> 'CANCELADA'
					and ss.data_abertura <= ft.data_efetivacao and (ss.data_fechamento is null or ss.data_fechamento >= ft.data_efetivacao)
			), '[]'::json) as sessoes
		from ampmais_financial_transactions ft
		join ampmais_accounting_entries ae on ae.id = ft.lancamento_contabil_id
		join ampmais_sales s on s.id = ae.venda_id
		join ampmais_organizations o on o.id = ft.organizacao_id
		left join ampmais_clients c on c.id = s.cliente_id
		where ft.tipo = 'ENTRADA' and ft.metodo = 'DINHEIRO' and ft.sessao_venda_id is null and ft.data_efetivacao is not null
			and ft.data_cancelamento is null and coalesce(ft.provedor_status, '') not in ('CANCELADO', 'ESTORNADO')
			and ft.cobranca_id is null and ft.tentativa_pagamento_id is null
			and s.status_venda = 'CONFIRMADA'
			and ft.data_efetivacao > ft.data_insercao + interval '60 seconds'
			${orgFilter ? connection`and ft.organizacao_id = ${orgFilter}` : connection``}
		order by ft.data_efetivacao
	`
	).map((row) => ({ ...row, valor: Number(row.valor), data_efetivacao: new Date(row.data_efetivacao) })) as unknown as TCandidate[];

	const bySession = new Map<string, { session: TCandidate["sessoes"][number]; items: TCandidate[] }>();
	const skipped: { candidate: TCandidate; reason: string }[] = [];
	for (const candidate of candidates) {
		let pick = candidate.sessoes.length === 1 ? candidate.sessoes[0] : null;
		if (!pick && candidate.sessoes.length > 1) {
			const sameAccount = candidate.sessoes.filter(
				(session) => session.contaFinanceiraId && session.contaFinanceiraId === candidate.conta_financeira_id,
			);
			pick = sameAccount.length === 1 ? sameAccount[0] : null;
		}
		if (!pick) {
			skipped.push({
				candidate,
				reason: candidate.sessoes.length === 0 ? "nenhum caixa aberto no momento" : `${candidate.sessoes.length} caixas abertos`,
			});
			continue;
		}
		const group = bySession.get(pick.id) ?? { session: pick, items: [] };
		group.items.push(candidate);
		bySession.set(pick.id, group);
	}

	console.log(`Recebimentos encontrados: ${candidates.length} | a vincular: ${candidates.length - skipped.length} | fora: ${skipped.length}\n`);
	for (const { candidate, reason } of skipped) {
		console.log(
			`  FORA  ${candidate.org_nome} | ${candidate.data_efetivacao.toISOString()} | venda ${candidate.venda_id.slice(0, 8)} | R$ ${candidate.valor.toFixed(2)} | ${reason}`,
		);
	}

	const snapshot: unknown[] = [];
	const plans: (() => Promise<void>)[] = [];
	for (const { session, items } of bySession.values()) {
		if (sessionFilter && !sessionFilter.some((prefix) => session.id.startsWith(prefix))) continue;
		const [current] = await db.select().from(salesSessions).where(eq(salesSessions.id, session.id));
		const reconciliations = await db.select().from(salesSessionReconciliations).where(eq(salesSessionReconciliations.sessaoVendaId, session.id));
		const addedCents = items.reduce((sum, item) => sum + cents(item.valor), 0);
		const cashRow = reconciliations.find((row) => row.metodo === "DINHEIRO");
		const isClosed = current.status !== "ABERTA";
		const newCashExpectedCents = cashRow ? cents(cashRow.valorEsperado) + addedCents : null;
		const newCashDiffCents =
			cashRow && cashRow.valorInformado !== null && newCashExpectedCents !== null ? cents(cashRow.valorInformado) - newCashExpectedCents : null;
		const newTotalExpectedCents = cents(current.totalEsperado ?? 0) + addedCents;
		const cashIsCounted = !!cashRow && cashRow.valorInformado !== null;
		const newTotalDiffCents = cents(current.diferencaTotal ?? 0) - (cashIsCounted ? addedCents : 0);

		console.log(
			`\n${items[0].org_nome} | caixa ${session.id.slice(0, 8)} (${current.status}, aberto ${current.dataAbertura.toISOString()}) | +R$ ${money(addedCents)} em ${items.length} recebimento(s)`,
		);
		for (const item of items) {
			const sellerFits = session.politica !== "VENDEDOR_UNICO" || (!!session.vendedorPadraoId && session.vendedorPadraoId === item.vendedor_id);
			const saleJoins = !item.venda_sessao_id && sellerFits;
			console.log(
				`    ${item.data_efetivacao.toISOString()} | ${item.canal}/${item.entrega_modalidade} | venda ${item.venda_id.slice(0, 8)} | ${item.cliente_nome ?? "—"} | R$ ${item.valor.toFixed(2)}${saleJoins ? "" : " | venda fica fora da lista do caixa"}`,
			);
		}
		if (isClosed) {
			if (!cashRow) console.log("    ! caixa fechado sem conferência de DINHEIRO — esperado não será ajustado");
			else
				console.log(
					`    esperado DINHEIRO ${cashRow.valorEsperado.toFixed(2)} → ${money(newCashExpectedCents!)} | diferença ${cashRow.diferenca?.toFixed(2) ?? "—"} → ${newCashDiffCents === null ? "—" : money(newCashDiffCents)} | total esperado ${current.totalEsperado?.toFixed(2)} → ${money(newTotalExpectedCents)} | diferença total ${current.diferencaTotal?.toFixed(2)} → ${money(newTotalDiffCents)}`,
				);
		}

		snapshot.push({
			sessao: current,
			conferencias: reconciliations,
			transacoes: items.map((item) => item.transacao_id),
			vendas: items.filter((item) => !item.venda_sessao_id).map((item) => item.venda_id),
		});

		plans.push(async () => {
			await db.transaction(async (tx) => {
				const [locked] = await tx.select().from(salesSessions).where(eq(salesSessions.id, session.id)).for("update");
				if (cents(locked.totalEsperado ?? 0) !== cents(current.totalEsperado ?? 0) || locked.status !== current.status) {
					throw new Error(`Caixa ${session.id} mudou durante o backfill.`);
				}
				const attached = await tx
					.update(financialTransactions)
					.set({ sessaoVendaId: session.id })
					.where(
						and(
							inArray(
								financialTransactions.id,
								items.map((item) => item.transacao_id),
							),
							isNull(financialTransactions.sessaoVendaId),
						),
					)
					.returning({ id: financialTransactions.id });
				if (attached.length !== items.length) throw new Error(`Caixa ${session.id}: ${attached.length}/${items.length} transações vinculadas.`);

				for (const item of items) {
					const sellerFits = session.politica !== "VENDEDOR_UNICO" || (!!session.vendedorPadraoId && session.vendedorPadraoId === item.vendedor_id);
					if (item.venda_sessao_id || !sellerFits) continue;
					await tx
						.update(sales)
						.set({ sessaoVendaId: session.id })
						.where(and(eq(sales.id, item.venda_id), isNull(sales.sessaoVendaId)));
				}

				if (!isClosed || !cashRow) return;
				await tx
					.update(salesSessionReconciliations)
					.set({ valorEsperado: newCashExpectedCents! / 100, diferenca: newCashDiffCents === null ? null : newCashDiffCents / 100 })
					.where(eq(salesSessionReconciliations.id, cashRow.id));
				const note = `Correção de caixa ${new Date().toISOString()}: R$ ${money(addedCents)} em dinheiro recebido na entrega (${items.length} venda(s)) vinculado a este caixa; esperado ${locked.totalEsperado?.toFixed(2)} → ${money(newTotalExpectedCents)}; diferença ${locked.diferencaTotal?.toFixed(2)} → ${money(newTotalDiffCents)}.`;
				await tx
					.update(salesSessions)
					.set({
						totalEsperado: newTotalExpectedCents / 100,
						diferencaTotal: newTotalDiffCents / 100,
						observacoesFechamento: [locked.observacoesFechamento, note].filter(Boolean).join("\n"),
					})
					.where(eq(salesSessions.id, session.id));
			});
		});
	}

	if (commit && snapshot.length > 0) {
		const dir = path.resolve(process.cwd(), "..", "recompracrm-tmpworks", "backfills");
		mkdirSync(dir, { recursive: true });
		const file = path.join(dir, `delivery-cash-receipts-sessions-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
		writeFileSync(file, JSON.stringify(snapshot, null, 2));
		console.log(`\nSnapshot do antes: ${file}`);
		// O "antes" já está no disco: só agora escreve no banco.
		for (const plan of plans) await plan();
	}
	console.log(`\n${commit ? "Aplicado" : "Nada gravado (DRY-RUN)"}: ${snapshot.length} caixa(s).`);
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(() => connection.end());
