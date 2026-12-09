import { index, integer, jsonb, numeric, text, timestamp } from "drizzle-orm/pg-core";
import type { TLookupData } from "@/schemas/lookups";
import { newTable } from "./common";
import { lookupStatusEnum, lookupTypeEnum } from "./enums";

/**
 * Dados públicos de terceiros, já tratados, compartilhados entre organizações: o cadastro de um
 * CNPJ, o cardápio de um lugar no Google, a fala de um reel. A chave é a assinatura do pedido
 * (`<tipo>:<identidade>`); `dados` é uma união discriminada por `tipo` (`schemas/lookups.ts`).
 * Nunca a resposta crua de um provedor (traz avaliadores, sócios) e nunca dado de tenant.
 */
export const lookups = newTable(
	"lookups",
	{
		/** `RECEITA_CNPJ:47960950000121`, `MAPS_CARDAPIO:ChIJ…`. */
		chave: text("chave").primaryKey(),
		tipo: lookupTypeEnum("tipo").notNull(),
		/** Versão do formato/leitura daquele tipo: subir a versão no registro invalida as linhas antigas. */
		versao: integer("versao").notNull(),
		status: lookupStatusEnum("status").notNull(),
		/** `null` quando NAO_ENCONTRADO. */
		dados: jsonb("dados").$type<TLookupData>(),
		/** Provedor e endpoint que produziram o dado. */
		fonte: text("fonte").notNull(),
		custoUsd: numeric("custo_usd", { precision: 12, scale: 6 }),
		obtidoEm: timestamp("obtido_em").notNull(),
		/** Validade fixada na gravação, por tipo e situação. */
		expiraEm: timestamp("expira_em").notNull(),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
		dataAtualizacao: timestamp("data_atualizacao").defaultNow().notNull(),
	},
	(t) => [index("lookups_tipo_expira_em_idx").on(t.tipo, t.expiraEm)],
);
export type TLookupEntity = typeof lookups.$inferSelect;
export type TNewLookupEntity = typeof lookups.$inferInsert;
