import type { TLinkContext, TLinkDestination } from "@/schemas/links";
import { relations, sql } from "drizzle-orm";
import { index, integer, jsonb, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { newTable } from "./common";
import { organizations } from "./organizations";
import { users } from "./users";

/**
 * Links: um código curto que a rota /redirects?link= resolve em URL. O `destino` guarda o que é
 * preciso para montar a URL (ids, telefone) e a URL nasce no clique, pelo registro de
 * lib/links/registry.ts. Ver lib/links/README.md.
 *
 * `tipo` é varchar deliberadamente (mesma decisão de uploads.proposito): o tipo novo entra no Zod
 * e no registro, sem migração de enum.
 */
export const links = newTable(
	"links",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		// Nulo para links da plataforma (sem loja dona).
		organizacaoId: varchar("organizacao_id", { length: 255 }).references(() => organizations.id, { onDelete: "cascade" }),

		codigo: varchar("codigo", { length: 16 }).notNull(),
		tipo: varchar("tipo", { length: 60 }).notNull(),
		destino: jsonb("destino").$type<TLinkDestination>().notNull(),

		// Link estável: um por (organização, tipo, chave) enquanto não for revogado.
		chaveReuso: varchar("chave_reuso", { length: 255 }),
		contexto: jsonb("contexto").$type<TLinkContext>(),

		dataExpiracao: timestamp("data_expiracao"),
		dataRevogacao: timestamp("data_revogacao"),
		acessos: integer("acessos").notNull().default(0),
		dataUltimoAcesso: timestamp("data_ultimo_acesso"),

		autorId: varchar("autor_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("idx_links_codigo").on(table.codigo),
		// Só links vivos disputam a chave: revogar libera o lugar para um código novo.
		uniqueIndex("idx_links_org_tipo_chave_ativo")
			.on(table.organizacaoId, table.tipo, table.chaveReuso)
			.where(sql`${table.chaveReuso} is not null and ${table.dataRevogacao} is null`),
		index("idx_links_organizacao").on(table.organizacaoId),
	],
);

export const linksRelations = relations(links, ({ one }) => ({
	organizacao: one(organizations, {
		fields: [links.organizacaoId],
		references: [organizations.id],
	}),
	autor: one(users, {
		fields: [links.autorId],
		references: [users.id],
	}),
}));

export type TLinkEntity = typeof links.$inferSelect;
export type TNewLinkEntity = typeof links.$inferInsert;
