import "dotenv/config";
import { readFileSync } from "node:fs";
import { connection } from "@/services/drizzle";

// Aplica um arquivo SQL numerado de drizzle/ diretamente no banco.
// Necessario porque `drizzle-kit push`/`generate` travam em prompts interativos de drift.
// Uso: npx tsx ./scripts/apply-sql-migration.ts drizzle/0045_tabs_service_points.sql
//
// Por padrao o arquivo inteiro roda numa transacao. Um arquivo que comeca com a linha
// `-- apply-sql-migration: no-transaction` roda cada statement em autocommit, separados por
// `--> statement-breakpoint` (o separador do drizzle). E o modo do CREATE INDEX CONCURRENTLY,
// que o PostgreSQL recusa dentro de transacao (e tambem num envio com varios statements).

const NO_TRANSACTION_MARKER = "-- apply-sql-migration: no-transaction";

async function main() {
	const filePath = process.argv[2];
	if (!filePath) {
		console.error("Uso: tsx scripts/apply-sql-migration.ts <caminho-do-sql>");
		process.exit(1);
	}

	const sqlContent = readFileSync(filePath, "utf-8");
	const noTransaction = sqlContent.trimStart().startsWith(NO_TRANSACTION_MARKER);
	console.log(`Aplicando ${filePath}${noTransaction ? " (sem transacao, statement por statement)" : ""}...`);

	if (noTransaction) {
		const statements = sqlContent
			.split("--> statement-breakpoint")
			.map((statement) => statement.trim())
			.filter(Boolean);
		for (const [index, statement] of statements.entries()) {
			console.log(`Statement ${index + 1}/${statements.length}...`);
			await connection.unsafe(statement);
		}
	} else {
		await connection.begin(async (tx) => {
			await tx.unsafe(sqlContent);
		});
	}

	console.log("Migracao aplicada com sucesso.");
	await connection.end();
}

main().catch(async (error) => {
	console.error("Falha ao aplicar migracao:", error);
	await connection.end();
	process.exit(1);
});
