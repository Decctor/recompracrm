import { relations, sql } from "drizzle-orm";
import { index, jsonb, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import type { TSubscriptionAddonEnum, TSubscriptionBasePlanEnum, TSubscriptionCycleEnum } from "@/schemas/enums";
import { newTable } from "./common";
import { stripeAccountEnum } from "./enums";
import { organizations } from "./organizations";
import { users } from "./users";

/**
 * Link de assinatura de uma organização: a URL nossa, persistente, que a equipe manda para a loja
 * no lugar do link do Stripe (que expira em 24 h). Cada clique gera, ou reaproveita, a sessão de
 * checkout daquele momento; antes disso a página confere se a loja já assina. Ver
 * lib/subscriptions/checkout-links.ts.
 *
 * O link guarda a seleção (plano-base, ciclo, adicionais), nunca um preço: o valor vem do config na
 * hora do clique, o mesmo que o checkout do app cobra.
 */
export const subscriptionCheckoutLinks = newTable(
	"subscription_checkout_links",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		// O bruto fica guardado para o admin copiar o link de novo sem reemitir (reemitir mata o link
		// que a loja já recebeu). A busca pública é sempre pelo hash — padrão de service-points.
		tokenPublico: varchar("token_publico", { length: 64 }).notNull(),
		tokenPublicoHash: varchar("token_publico_hash", { length: 64 }).notNull(),
		planoBase: text("plano_base").$type<TSubscriptionBasePlanEnum>().notNull(),
		ciclo: text("ciclo").$type<TSubscriptionCycleEnum>().notNull(),
		adicionais: jsonb("adicionais").$type<TSubscriptionAddonEnum[]>().notNull().default([]),
		// Última sessão gerada pelo link, reaproveitada enquanto estiver aberta.
		stripeConta: stripeAccountEnum("stripe_conta"),
		stripeCheckoutSessionId: text("stripe_checkout_session_id"),
		dataUltimoCheckout: timestamp("data_ultimo_checkout"),
		dataExpiracao: timestamp("data_expiracao"),
		dataCancelamento: timestamp("data_cancelamento"),
		autorId: varchar("autor_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
	},
	(table) => ({
		tokenPublicoHashIdx: uniqueIndex("idx_subscription_checkout_links_token_hash").on(table.tokenPublicoHash),
		organizationIdx: index("idx_subscription_checkout_links_organizacao").on(table.organizacaoId),
		// Um link vivo por organização: emitir outro cancela o anterior.
		organizationActiveIdx: uniqueIndex("idx_subscription_checkout_links_organizacao_ativo")
			.on(table.organizacaoId)
			.where(sql`data_cancelamento IS NULL`),
	}),
);

export const subscriptionCheckoutLinksRelations = relations(subscriptionCheckoutLinks, ({ one }) => ({
	organizacao: one(organizations, {
		fields: [subscriptionCheckoutLinks.organizacaoId],
		references: [organizations.id],
	}),
	autor: one(users, {
		fields: [subscriptionCheckoutLinks.autorId],
		references: [users.id],
	}),
}));

export type TSubscriptionCheckoutLinkEntity = typeof subscriptionCheckoutLinks.$inferSelect;
export type TNewSubscriptionCheckoutLinkEntity = typeof subscriptionCheckoutLinks.$inferInsert;
