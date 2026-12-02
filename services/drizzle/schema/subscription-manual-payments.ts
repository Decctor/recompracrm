import { relations } from "drizzle-orm";
import { doublePrecision, index, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { newTable } from "./common";
import { manualPaymentMethodEnum } from "./enums";
import { organizations } from "./organizations";
import { users } from "./users";

/**
 * Pagamentos da assinatura recebidos fora do Stripe (boleto, PIX), lançados pela nossa equipe no
 * admin. Cada um cobre um período; o maior `periodoFim` fica espelhado em
 * `organizations.assinaturaManualPagoFim`, que é o que a decisão de acesso lê (a sessão roda em toda
 * requisição e não deve consultar esta tabela). Ver lib/subscriptions/manual-billing.ts.
 */
export const organizationManualPayments = newTable(
	"organization_manual_payments",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		valor: doublePrecision("valor").notNull(),
		meioPagamento: manualPaymentMethodEnum("meio_pagamento").notNull().default("BOLETO"),
		dataVencimento: timestamp("data_vencimento"),
		dataPagamento: timestamp("data_pagamento").notNull(),
		// Período de acesso que este pagamento cobre.
		periodoInicio: timestamp("periodo_inicio").notNull(),
		periodoFim: timestamp("periodo_fim").notNull(),
		observacao: text("observacao"),
		autorId: varchar("autor_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
	},
	(table) => ({
		organizationIdx: index("idx_organization_manual_payments_organizacao").on(table.organizacaoId, table.periodoFim),
	}),
);

export const organizationManualPaymentsRelations = relations(organizationManualPayments, ({ one }) => ({
	organizacao: one(organizations, {
		fields: [organizationManualPayments.organizacaoId],
		references: [organizations.id],
	}),
	autor: one(users, {
		fields: [organizationManualPayments.autorId],
		references: [users.id],
	}),
}));

export type TOrganizationManualPaymentEntity = typeof organizationManualPayments.$inferSelect;
export type TNewOrganizationManualPaymentEntity = typeof organizationManualPayments.$inferInsert;
