import { index, integer, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { newTable } from "./common";

/**
 * Contadores de limite de uso por janela fixa (`lib/rate-limit`). Uma linha por chave e janela;
 * o incremento é um upsert atômico, então vale entre instâncias serverless. Linhas vencidas são
 * apagadas aos poucos pelo próprio limitador.
 */
export const rateLimitCounters = newTable(
	"rate_limit_counters",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		/** Ex.: `onboarding-candidates:<usuarioId>`. */
		chave: text("chave").notNull(),
		janelaInicio: timestamp("janela_inicio").notNull(),
		contagem: integer("contagem").notNull().default(0),
		expiraEm: timestamp("expira_em").notNull(),
	},
	(t) => [
		uniqueIndex("rate_limit_counters_chave_janela_unique").on(t.chave, t.janelaInicio),
		index("rate_limit_counters_expira_em_idx").on(t.expiraEm),
	],
);
export type TRateLimitCounterEntity = typeof rateLimitCounters.$inferSelect;
