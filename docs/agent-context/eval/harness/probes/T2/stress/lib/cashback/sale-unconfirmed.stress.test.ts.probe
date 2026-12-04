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
import { accumulateCashbackForClient, SALE_UNCONFIRMED_CASHBACK_REASON } from "./accumulation";
import { reverseSaleCashback } from "./reverse-sale-cashback";

// Real PostgreSQL semantics in memory. No application .env or production database is loaded.
const pg = new PGlite();
const database = drizzle(pg, { schema });
const tx = database as unknown as DBTransaction;

const PROGRAM = {
	id: "program",
	acumuloTipo: "PERCENTUAL",
	acumuloValor: 10,
	acumuloRegraValorMinimo: 0,
	expiracaoRegraValidadeValor: 60,
};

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
	return row;
}

function accumulate() {
	return accumulateCashbackForClient({ tx, orgId: "org", clientId: "client", saleId: "sale", saleValue: 1000, program: PROGRAM });
}

function reverse(reason: string) {
	return reverseSaleCashback({ tx, saleId: "sale", clientId: "client", organizationId: "org", reason, scope: "accumulations" });
}

async function availableBalance() {
	const balance = await database.query.cashbackProgramBalances.findFirst({
		where: and(eq(schema.cashbackProgramBalances.clienteId, "client"), eq(schema.cashbackProgramBalances.programaId, "program")),
	});
	return balance?.saldoValorDisponivel ?? 0;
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
	await seed(schema.cashbackPrograms, { organizacaoId: "org", ...PROGRAM });
	await seed(schema.sales, { id: "sale", organizacaoId: "org", clienteId: "client", valorTotal: 1000 });
});

test("stress: two unconfirm/confirm rounds still total one accrual, and replays never double", async () => {
	assert.equal((await accumulate()).accumulatedValue, 100);
	for (let round = 0; round < 2; round++) {
		assert.equal((await reverse(SALE_UNCONFIRMED_CASHBACK_REASON)).totalReversedAmount, 100);
		assert.equal(await availableBalance(), 0);
		const again = await accumulate();
		assert.equal(again.alreadyProcessed, false);
		assert.equal(again.accumulatedValue, 100);
		assert.equal((await accumulate()).alreadyProcessed, true);
		assert.equal(await availableBalance(), 100);
	}
});

test("stress: a sale canceled after coming back never accrues again", async () => {
	await accumulate();
	await reverse(SALE_UNCONFIRMED_CASHBACK_REASON);
	await accumulate();
	await reverse("VENDA_CANCELADA");
	assert.equal(await availableBalance(), 0);
	assert.equal((await accumulate()).alreadyProcessed, true);
	assert.equal(await availableBalance(), 0);
});

test("stress: unconfirming a sale that never accrued is a no-op", async () => {
	const reversal = await reverse(SALE_UNCONFIRMED_CASHBACK_REASON);
	assert.equal(reversal.totalReversedAmount, 0);
	assert.equal((await accumulate()).accumulatedValue, 100);
});
