import type { TCustomFieldOption, TCustomFieldValue } from "@/schemas/custom-fields";
import { relations, sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { clients } from "./clients";
import { newTable } from "./common";
import { customFieldEntityEnum, customFieldTypeEnum } from "./enums";
import { organizations } from "./organizations";
import { sales } from "./sales";

/**
 * Definição de um campo extra que a organização coleta. A definição é genérica por `entidade`
 * (CLIENTE, VENDA); o valor é concreto por entidade (`clientCustomFieldValues`,
 * `saleCustomFieldValues`), porque um `entidadeId` genérico não teria FK real e deixaria valores
 * órfãos ao apagar o dono.
 *
 * Onde o campo é perguntado (e se é obrigatório ali) não mora aqui: é a COLOCAÇÃO, guardada por
 * cada superfície (cadastro do POI em `poiConfiguracao.cadastro`, checkout da loja em
 * `shop_settings.configuracoes.camposPedido`). O mesmo campo pode ser obrigatório num lugar e
 * opcional no outro.
 *
 * `chaveNativa` distingue os dois tipos de campo:
 * — não nula: campo do catálogo de fábrica (`lib/custom-fields/native-catalog.ts`), que a
 *   plataforma entende semanticamente (segmentação pronta, write-through para colunas reais);
 * — nula: campo criado pela organização, que a plataforma armazena mas não interpreta.
 */
export const customFields = newTable(
	"custom_fields",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		entidade: customFieldEntityEnum("entidade").notNull().default("CLIENTE"),
		chaveNativa: text("chave_nativa"),
		titulo: text("titulo").notNull(),
		descricao: text("descricao"),
		tipo: customFieldTypeEnum("tipo").notNull(),
		opcoes: jsonb("opcoes").$type<TCustomFieldOption[]>(),
		ativo: boolean("ativo").notNull().default(true),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
		dataAtualizacao: timestamp("data_atualizacao").$defaultFn(() => new Date()),
	},
	(table) => [
		index("idx_custom_fields_organizacao_entidade").on(table.organizacaoId, table.entidade),
		// Um campo nativo existe no máximo uma vez por organização. Parcial porque `chave_nativa`
		// é nula nos campos próprios da organização, e no Postgres NULL nunca conflita — deixar
		// explícito evita a falsa impressão de que campos próprios estão sob a mesma restrição.
		uniqueIndex("idx_custom_fields_organizacao_chave_nativa")
			.on(table.organizacaoId, table.chaveNativa)
			.where(sql`${table.chaveNativa} is not null`),
	],
);
export const customFieldRelations = relations(customFields, ({ one, many }) => ({
	organizacao: one(organizations, {
		fields: [customFields.organizacaoId],
		references: [organizations.id],
	}),
	valoresCliente: many(clientCustomFieldValues),
	valoresVenda: many(saleCustomFieldValues),
}));
export type TCustomFieldEntity = typeof customFields.$inferSelect;
export type TNewCustomFieldEntity = typeof customFields.$inferInsert;

/**
 * Valor de um campo personalizado para um cliente. O formato de `valor` é ditado pelo `tipo` da
 * definição — a validação cruzada mora em `saveClientCustomFieldValues`, único ponto de escrita.
 *
 * Campos nativos com write-through (data de nascimento, e-mail) NÃO geram linha aqui: eles são
 * gravados na coluna real de `clients`, para que a fonte da verdade continue única.
 */
export const clientCustomFieldValues = newTable(
	"client_custom_field_values",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		clienteId: varchar("cliente_id", { length: 255 })
			.references(() => clients.id, { onDelete: "cascade" })
			.notNull(),
		campoId: varchar("campo_id", { length: 255 })
			.references(() => customFields.id, { onDelete: "cascade" })
			.notNull(),
		valor: jsonb("valor").$type<TCustomFieldValue>().notNull(),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
		dataAtualizacao: timestamp("data_atualizacao").$defaultFn(() => new Date()),
	},
	(table) => [
		// Chave natural: um cliente tem no máximo um valor por campo. É o alvo do upsert.
		uniqueIndex("idx_client_custom_field_values_cliente_campo").on(table.clienteId, table.campoId),
		// Segmentação: "clientes da organização cujo campo X vale Y" varre por (org, campo).
		index("idx_client_custom_field_values_organizacao_campo").on(table.organizacaoId, table.campoId),
	],
);
export const clientCustomFieldValueRelations = relations(clientCustomFieldValues, ({ one }) => ({
	organizacao: one(organizations, {
		fields: [clientCustomFieldValues.organizacaoId],
		references: [organizations.id],
	}),
	cliente: one(clients, {
		fields: [clientCustomFieldValues.clienteId],
		references: [clients.id],
	}),
	campo: one(customFields, {
		fields: [clientCustomFieldValues.campoId],
		references: [customFields.id],
	}),
}));
export type TClientCustomFieldValueEntity = typeof clientCustomFieldValues.$inferSelect;
export type TNewClientCustomFieldValueEntity = typeof clientCustomFieldValues.$inferInsert;

/**
 * Resposta de um campo personalizado de VENDA: o que o cliente respondeu sobre aquele pedido
 * ("precisa de descartáveis?"). Diferente do valor do cliente, que é estado atual, a resposta do
 * pedido é FATO HISTÓRICO — por isso guarda o retrato do que foi perguntado e respondido
 * (`campoTitulo`, `valorTitulo`), e o pedido de junho continua mostrando o que valia em junho
 * mesmo que a loja renomeie as opções depois. Mesmo raciocínio de `sale_item_modifiers.nome`.
 *
 * Nunca mexe em valor: uma resposta que custa dinheiro ou consome estoque é produto/adicional.
 * Escrita única por `saveSaleCustomFieldValues` (lib/custom-fields/sale-values.ts).
 */
export const saleCustomFieldValues = newTable(
	"sale_custom_field_values",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		vendaId: varchar("venda_id", { length: 255 })
			.references(() => sales.id, { onDelete: "cascade" })
			.notNull(),
		// SET NULL: a definição some, a resposta histórica fica (o retrato basta para exibi-la).
		campoId: varchar("campo_id", { length: 255 }).references(() => customFields.id, { onDelete: "set null" }),
		valor: jsonb("valor").$type<TCustomFieldValue>().notNull(),
		campoTitulo: text("campo_titulo").notNull(),
		valorTitulo: text("valor_titulo").notNull(),
		// Posição da pergunta no checkout quando o pedido foi feito: a resposta é exibida nessa
		// ordem mesmo que a loja reordene as perguntas depois.
		ordem: integer("ordem").notNull().default(0),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
	},
	(table) => [
		// Um pedido responde cada campo no máximo uma vez. Com o campo apagado (campo_id nulo) as
		// linhas não colidem — no Postgres NULL nunca conflita num índice único.
		uniqueIndex("idx_sale_custom_field_values_venda_campo").on(table.vendaId, table.campoId),
		// Análise: "pedidos da organização em que o campo X valeu Y".
		index("idx_sale_custom_field_values_organizacao_campo").on(table.organizacaoId, table.campoId),
	],
);
export const saleCustomFieldValueRelations = relations(saleCustomFieldValues, ({ one }) => ({
	organizacao: one(organizations, {
		fields: [saleCustomFieldValues.organizacaoId],
		references: [organizations.id],
	}),
	venda: one(sales, {
		fields: [saleCustomFieldValues.vendaId],
		references: [sales.id],
	}),
	campo: one(customFields, {
		fields: [saleCustomFieldValues.campoId],
		references: [customFields.id],
	}),
}));
export type TSaleCustomFieldValueEntity = typeof saleCustomFieldValues.$inferSelect;
export type TNewSaleCustomFieldValueEntity = typeof saleCustomFieldValues.$inferInsert;
