import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { and, eq } from "drizzle-orm";
import * as schema from "@/services/drizzle/schema";
import * as enums from "@/services/drizzle/schema/enums";
import type { DBTransaction } from "@/services/drizzle";
import { applyCashbackRedemptionFIFO } from "./redemption";
import { planRedemptionReversal, readRedemptionReversal, reverseStandaloneRedemption } from "./reverse-redemption";
import { reverseSaleCashback } from "./reverse-sale-cashback";

// Real PostgreSQL semantics in memory. No application .env or production database is loaded.
const pg = new PGlite();
const database = drizzle(pg, { schema });
const tx = database as unknown as DBTransaction;

const DAY = 24 * 60 * 60 * 1000;
const AUTHOR = { id: "user", nome: "Gerente" };

async function seed(table: PgTable, overrides: Record<string, unknown>) {
	const values = { ...overrides };
	for (const [name, column] of Object.entries(table)) {
		if (!column || typeof column !== "object" || !("notNull" in column) || !column.notNull || column.hasDefault || name in values) continue;
		values[name] =
			column.enumValues?.[0] ??
			(column.dataType === "number"
				? 0
				: column.dataType === "boolean"
					? false
					: column.dataType === "date"
						? new Date()
						: column.dataType === "json"
							? {}
							: "fixture");
	}
	const [row] = await database.insert(table).values(values).returning();
	return row as Record<string, unknown>;
}

async function seedAccumulation({
	id,
	valor,
	expiresInDays,
	vendaId = null,
}: {
	id: string;
	valor: number;
	expiresInDays: number;
	vendaId?: string | null;
}) {
	await seed(schema.cashbackProgramTransactions, {
		id,
		organizacaoId: "org",
		clienteId: "client",
		programaId: "program",
		vendaId,
		tipo: "ACÚMULO",
		status: "ATIVO",
		valor,
		valorRestante: valor,
		saldoValorAnterior: 0,
		saldoValorPosterior: valor,
		expiracaoData: new Date(Date.now() + expiresInDays * DAY),
	});
}

async function setBalance(saldoValorDisponivel: number, saldoValorResgatadoTotal = 0) {
	await database
		.update(schema.cashbackProgramBalances)
		.set({ saldoValorDisponivel, saldoValorAcumuladoTotal: saldoValorDisponivel, saldoValorResgatadoTotal })
		.where(eq(schema.cashbackProgramBalances.clienteId, "client"));
}

/** Resgate sem venda, gravado como o resgate rápido grava (FIFO + consumoFifo). */
async function redeem(value: number, overrides: Record<string, unknown> = {}) {
	const result = await applyCashbackRedemptionFIFO({ tx, orgId: "org", clientId: "client", programId: "program", redemptionValue: value });
	const row = await seed(schema.cashbackProgramTransactions, {
		organizacaoId: "org",
		clienteId: "client",
		programaId: "program",
		vendaId: null,
		tipo: "RESGATE",
		status: "ATIVO",
		valor: -value,
		valorRestante: 0,
		saldoValorAnterior: result.previousBalance,
		saldoValorPosterior: result.newBalance,
		metadados: { consumoFifo: result.consumedFromAccumulations },
		...overrides,
	});
	return row.id as string;
}

async function balance() {
	const row = await database.query.cashbackProgramBalances.findFirst({ where: eq(schema.cashbackProgramBalances.clienteId, "client") });
	return { disponivel: row?.saldoValorDisponivel ?? 0, resgatado: row?.saldoValorResgatadoTotal ?? 0 };
}

async function transaction(id: string) {
	const row = await database.query.cashbackProgramTransactions.findFirst({ where: eq(schema.cashbackProgramTransactions.id, id) });
	assert.ok(row);
	return row;
}

function reverse(transactionId: string, now?: Date) {
	return reverseStandaloneRedemption({ tx, organizationId: "org", transactionId, reason: "Cliente errado", author: AUTHOR, now });
}

before(async () => {
	const statements = await generateMigration(generateDrizzleJson({}), generateDrizzleJson({ ...schema, ...enums }));
	for (const statement of statements) {
		if (statement.includes("trgm_ops") || statement.includes("unaccent_immutable")) continue;
		await pg.exec(statement);
	}
});

beforeEach(async () => {
	const tables = (Object.values(schema) as unknown[]).filter(
		(value): value is PgTable => !!value && typeof value === "object" && Symbol.for("drizzle:Name") in value,
	);
	await pg.exec(`TRUNCATE ${[...new Set(tables.map((table) => `"${getTableConfig(table).name}"`))].join(", ")} CASCADE`);
	await seed(schema.users, { id: "user", email: "cashback@example.invalid" });
	await seed(schema.organizations, { id: "org", autorId: "user" });
	await seed(schema.clients, { id: "client", organizacaoId: "org", nome: "Cliente" });
	await seed(schema.cashbackPrograms, { id: "program", organizacaoId: "org" });
	await seed(schema.cashbackProgramBalances, { organizacaoId: "org", clienteId: "client", programaId: "program" });
});

test("o plano devolve só o que ainda valeria", () => {
	const now = new Date("2026-12-10T12:00:00Z");
	const plan = planRedemptionReversal({
		redemptionValue: -100,
		consumption: [
			{ accumulationTransactionId: "valido", consumedValue: 30 },
			{ accumulationTransactionId: "vencido", consumedValue: 20 },
			{ accumulationTransactionId: "estornado", consumedValue: 10 },
		],
		sources: [
			{ id: "valido", status: "CONSUMIDO", expiracaoData: new Date("2027-01-01T00:00:00Z"), metadados: null },
			{ id: "vencido", status: "ATIVO", expiracaoData: new Date("2026-12-01T00:00:00Z"), metadados: null },
			{ id: "estornado", status: "EXPIRADO", expiracaoData: new Date("2027-01-01T00:00:00Z"), metadados: { motivoExpiracao: "VENDA_CANCELADA" } },
		],
		now,
	});
	// 40 sem acúmulo de origem (saldo importado) voltam ao saldo.
	assert.equal(plan.unbackedValue, 40);
	assert.deepEqual(plan.restorations, [{ accumulationTransactionId: "valido", value: 30 }]);
	assert.equal(plan.restoredValue, 70);
	assert.equal(plan.notRestoredValue, 30);
	assert.deepEqual(
		plan.notRestored.map((item) => item.motivo),
		["VENCIDO", "ACUMULO_ESTORNADO"],
	);
});

test("o plano nunca devolve mais do que o resgate tirou", () => {
	const plan = planRedemptionReversal({
		redemptionValue: -50,
		consumption: [{ accumulationTransactionId: "a", consumedValue: 80 }],
		sources: [{ id: "a", status: "ATIVO", expiracaoData: null, metadados: null }],
		now: new Date(),
	});
	assert.equal(plan.restoredValue, 50);
	assert.equal(plan.unbackedValue, 0);
});

test("estorno de resgate rápido devolve o saldo ao acúmulo de origem", async () => {
	await seedAccumulation({ id: "acc", valor: 100, expiresInDays: 30 });
	await setBalance(100);
	const redemptionId = await redeem(100);
	assert.equal((await transaction("acc")).status, "CONSUMIDO");
	assert.deepEqual(await balance(), { disponivel: 0, resgatado: 100 });

	const result = await reverse(redemptionId);
	assert.equal(result.restoredValue, 100);
	assert.equal(result.notRestoredValue, 0);
	assert.deepEqual(await balance(), { disponivel: 100, resgatado: 0 });

	const accumulation = await transaction("acc");
	assert.equal(accumulation.status, "ATIVO");
	assert.equal(accumulation.valorRestante, 100);

	const redemption = await transaction(redemptionId);
	assert.equal(redemption.status, "EXPIRADO");
	assert.equal(readRedemptionReversal(redemption.metadados)?.justificativa, "Cliente errado");
	assert.equal(readRedemptionReversal(redemption.metadados)?.autorNome, "Gerente");

	const cancellation = await transaction(result.reversalTransactionId);
	assert.equal(cancellation.tipo, "CANCELAMENTO");
	assert.equal(cancellation.valor, 100);
	assert.equal(cancellation.saldoValorAnterior, 0);
	assert.equal(cancellation.saldoValorPosterior, 100);
	assert.equal((cancellation.metadados as { transacaoOrigemId?: string }).transacaoOrigemId, redemptionId);

	// O saldo devolvido é resgatável de novo, pelo mesmo FIFO.
	await redeem(60);
	assert.equal((await transaction("acc")).valorRestante, 40);
});

test("a parte que já teria vencido não volta", async () => {
	await seedAccumulation({ id: "curto", valor: 30, expiresInDays: 2 });
	await seedAccumulation({ id: "longo", valor: 70, expiresInDays: 60 });
	await setBalance(100);
	const redemptionId = await redeem(100);

	// Cinco dias depois o acúmulo curto já teria expirado.
	const result = await reverse(redemptionId, new Date(Date.now() + 5 * DAY));
	assert.equal(result.restoredValue, 70);
	assert.equal(result.notRestoredValue, 30);
	assert.equal((await balance()).disponivel, 70);
	assert.equal((await transaction("curto")).valorRestante, 0);
	assert.equal((await transaction("longo")).valorRestante, 70);
});

test("a parte vinda de uma venda cancelada depois do resgate não volta", async () => {
	await seed(schema.sales, { id: "sale", organizacaoId: "org", clienteId: "client", valorTotal: 1000 });
	await seedAccumulation({ id: "acc-venda", valor: 100, expiresInDays: 30, vendaId: "sale" });
	await setBalance(100);
	const redemptionId = await redeem(60);
	await reverseSaleCashback({ tx, saleId: "sale", clientId: "client", organizationId: "org", reason: "VENDA_CANCELADA" });
	assert.equal((await balance()).disponivel, 0);

	const result = await reverse(redemptionId);
	assert.equal(result.restoredValue, 0);
	assert.equal(result.notRestoredValue, 60);
	assert.equal((await balance()).disponivel, 0);
	assert.equal((await transaction(redemptionId)).status, "EXPIRADO");
});

test("saldo importado sem acúmulo volta ao saldo", async () => {
	await setBalance(50);
	const redemptionId = await redeem(50);
	const result = await reverse(redemptionId);
	assert.equal(result.restoredValue, 50);
	assert.equal((await balance()).disponivel, 50);
});

test("recusa resgate com venda, estorno repetido e outros tipos", async () => {
	await seed(schema.sales, { id: "sale", organizacaoId: "org", clienteId: "client", valorTotal: 1000 });
	await seedAccumulation({ id: "acc", valor: 100, expiresInDays: 30 });
	await setBalance(100);

	const withSale = await redeem(10, { vendaId: "sale" });
	await assert.rejects(reverse(withSale), /cancele a venda/);

	const standalone = await redeem(10);
	await reverse(standalone);
	await assert.rejects(reverse(standalone), /já foi estornado/);

	await assert.rejects(reverse("acc"), /Só resgates/);

	await seed(schema.organizations, { id: "other-org", slug: "other-org", autorId: "user" });
	await assert.rejects(
		reverseStandaloneRedemption({ tx, organizationId: "other-org", transactionId: withSale, reason: "x", author: AUTHOR }),
		/não encontrada/,
	);
	// Só o estorno válido mexeu no saldo: 100 - 10 - 10 + 10.
	const current = await database.query.cashbackProgramBalances.findFirst({
		where: and(eq(schema.cashbackProgramBalances.clienteId, "client"), eq(schema.cashbackProgramBalances.programaId, "program")),
	});
	assert.equal(current?.saldoValorDisponivel, 90);
});
