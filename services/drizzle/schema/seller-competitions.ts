import type {
	TSellerCompetitionCriterion,
	TSellerCompetitionPrize,
	TSellerCompetitionRankingDelivery,
	TSellerCompetitionRulesSnapshot,
} from "@/schemas/seller-competitions";
import type { TSellerCompetitionMetricEnum } from "@/schemas/enums";
import { relations, sql } from "drizzle-orm";
import { check, doublePrecision, index, integer, jsonb, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import { newTable } from "./common";
import {
	sellerCompetitionIdentityDisplayEnum,
	sellerCompetitionNotificationStatusEnum,
	sellerCompetitionParticipantScopeEnum,
	sellerCompetitionRecurrenceEnum,
	sellerCompetitionValueDisplayEnum,
} from "./enums";
import { accountingEntries } from "./financial";
import { organizations } from "./organizations";
import { sellers } from "./sellers";
import { users } from "./users";

// -----------------------------------------------------------------------------
// COMPETIÇÕES DE VENDEDORES — docs/seller-competitions-design.md
// -----------------------------------------------------------------------------
// Uma competição é uma regra de pontuação sobre fatos que já existem (vendas, clientes, metas).
// O ranking ao vivo NÃO é guardado: sai das vendas a cada leitura. Só o resultado apurado é
// guardado, porque o que foi anunciado e pago não pode mudar quando uma venda é cancelada depois.
//
// Uma competição vigente por organização: a migração 0180 adiciona uma restrição de exclusão
// (organização, intervalo) sobre as publicadas e não canceladas — o Drizzle não expressa EXCLUDE.

export const sellerCompetitions = newTable(
	"seller_competitions",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		titulo: text("titulo").notNull(),
		descricao: text("descricao"),
		recorrencia: sellerCompetitionRecurrenceEnum("recorrencia").notNull(),
		// [dataInicio, dataFim): meia-noite no fuso da operação nas duas pontas. dataFim null = sem fim (só recorrentes).
		dataInicio: timestamp("data_inicio").notNull(),
		dataFim: timestamp("data_fim"),
		criterios: jsonb("criterios").$type<TSellerCompetitionCriterion[]>().notNull(),
		premiacoes: jsonb("premiacoes").$type<TSellerCompetitionPrize[]>().notNull(),
		escopoParticipantes: sellerCompetitionParticipantScopeEnum("escopo_participantes").notNull(),
		exibicaoIdentidade: sellerCompetitionIdentityDisplayEnum("exibicao_identidade").notNull(),
		exibicaoValores: sellerCompetitionValueDisplayEnum("exibicao_valores").notNull(),
		envioRanking: jsonb("envio_ranking").$type<TSellerCompetitionRankingDelivery>().notNull(),
		// Decisões humanas; "em andamento" e "aguardando apuração" saem das datas.
		dataPublicacao: timestamp("data_publicacao"),
		dataCancelamento: timestamp("data_cancelamento"),
		autorId: varchar("autor_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
	},
	(table) => ({
		organizacaoIdx: index("idx_seller_competitions_organizacao").on(table.organizacaoId, table.dataInicio),
		intervalo: check("chk_seller_competitions_intervalo", sql`${table.dataFim} IS NULL OR ${table.dataFim} > ${table.dataInicio}`),
	}),
);
export const sellerCompetitionsRelations = relations(sellerCompetitions, ({ one, many }) => ({
	organizacao: one(organizations, { fields: [sellerCompetitions.organizacaoId], references: [organizations.id] }),
	autor: one(users, { fields: [sellerCompetitions.autorId], references: [users.id] }),
	participantes: many(sellerCompetitionParticipants),
	periodos: many(sellerCompetitionPeriods),
}));
export type TSellerCompetitionEntity = typeof sellerCompetitions.$inferSelect;
export type TNewSellerCompetitionEntity = typeof sellerCompetitions.$inferInsert;

/** Só existe quando `escopoParticipantes = SELECIONADOS`. */
export const sellerCompetitionParticipants = newTable(
	"seller_competition_participants",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		competicaoId: varchar("competicao_id", { length: 255 })
			.references(() => sellerCompetitions.id, { onDelete: "cascade" })
			.notNull(),
		vendedorId: varchar("vendedor_id", { length: 255 })
			.references(() => sellers.id, { onDelete: "cascade" })
			.notNull(),
	},
	(table) => ({
		competicaoVendedorUnique: uniqueIndex("uq_seller_competition_participants").on(table.competicaoId, table.vendedorId),
		vendedorIdx: index("idx_seller_competition_participants_vendedor").on(table.vendedorId),
	}),
);
export const sellerCompetitionParticipantsRelations = relations(sellerCompetitionParticipants, ({ one }) => ({
	competicao: one(sellerCompetitions, { fields: [sellerCompetitionParticipants.competicaoId], references: [sellerCompetitions.id] }),
	vendedor: one(sellers, { fields: [sellerCompetitionParticipants.vendedorId], references: [sellers.id] }),
}));
export type TSellerCompetitionParticipantEntity = typeof sellerCompetitionParticipants.$inferSelect;

/** Um período da competição (a semana, o mês, ou o intervalo único). Gerado pela recorrência. */
export const sellerCompetitionPeriods = newTable(
	"seller_competition_periods",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		competicaoId: varchar("competicao_id", { length: 255 })
			.references(() => sellerCompetitions.id, { onDelete: "cascade" })
			.notNull(),
		inicio: timestamp("inicio").notNull(),
		fim: timestamp("fim").notNull(),
		dataApuracao: timestamp("data_apuracao"),
		// null = apurado pela rotina automática.
		apuracaoAutorId: varchar("apuracao_autor_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
		regras: jsonb("regras").$type<TSellerCompetitionRulesSnapshot>(),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
	},
	(table) => ({
		competicaoInicioUnique: uniqueIndex("uq_seller_competition_periods_inicio").on(table.competicaoId, table.inicio),
		pendentesIdx: index("idx_seller_competition_periods_pendentes")
			.on(table.organizacaoId, table.fim)
			.where(sql`${table.dataApuracao} IS NULL`),
	}),
);
export const sellerCompetitionPeriodsRelations = relations(sellerCompetitionPeriods, ({ one, many }) => ({
	competicao: one(sellerCompetitions, { fields: [sellerCompetitionPeriods.competicaoId], references: [sellerCompetitions.id] }),
	resultados: many(sellerCompetitionResults),
}));
export type TSellerCompetitionPeriodEntity = typeof sellerCompetitionPeriods.$inferSelect;

/** Resultado congelado na apuração. É fato histórico: o que foi anunciado e premiado. */
export const sellerCompetitionResults = newTable(
	"seller_competition_results",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		periodoId: varchar("periodo_id", { length: 255 })
			.references(() => sellerCompetitionPeriods.id, { onDelete: "cascade" })
			.notNull(),
		vendedorId: varchar("vendedor_id", { length: 255 })
			.references(() => sellers.id, { onDelete: "cascade" })
			.notNull(),
		pontuacao: doublePrecision("pontuacao").notNull(),
		posicao: integer("posicao").notNull(),
		metricas: jsonb("metricas").$type<Partial<Record<TSellerCompetitionMetricEnum, number | null>>>().notNull(),
		premiacaoDescricao: text("premiacao_descricao"),
		premiacaoValor: doublePrecision("premiacao_valor"),
		// Prêmio em dinheiro com ERP: entregue = a transação do lançamento efetivada.
		lancamentoContabilId: varchar("lancamento_contabil_id", { length: 255 }).references(() => accountingEntries.id, { onDelete: "set null" }),
		// Sem lançamento: o gestor marca a entrega.
		dataEntregaPremio: timestamp("data_entrega_premio"),
		entregaAutorId: varchar("entrega_autor_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
	},
	(table) => ({
		periodoVendedorUnique: uniqueIndex("uq_seller_competition_results_periodo_vendedor").on(table.periodoId, table.vendedorId),
		vendedorIdx: index("idx_seller_competition_results_vendedor").on(table.vendedorId),
		lancamentoIdx: index("idx_seller_competition_results_lancamento")
			.on(table.lancamentoContabilId)
			.where(sql`${table.lancamentoContabilId} IS NOT NULL`),
	}),
);
export const sellerCompetitionResultsRelations = relations(sellerCompetitionResults, ({ one }) => ({
	periodo: one(sellerCompetitionPeriods, { fields: [sellerCompetitionResults.periodoId], references: [sellerCompetitionPeriods.id] }),
	vendedor: one(sellers, { fields: [sellerCompetitionResults.vendedorId], references: [sellers.id] }),
	lancamentoContabil: one(accountingEntries, { fields: [sellerCompetitionResults.lancamentoContabilId], references: [accountingEntries.id] }),
}));
export type TSellerCompetitionResultEntity = typeof sellerCompetitionResults.$inferSelect;

/** Log dos envios pelo WhatsApp da plataforma. A chave única deixa a rotina reexecutar sem duplicar. */
export const sellerCompetitionNotifications = newTable(
	"seller_competition_notifications",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		periodoId: varchar("periodo_id", { length: 255 })
			.references(() => sellerCompetitionPeriods.id, { onDelete: "cascade" })
			.notNull(),
		vendedorId: varchar("vendedor_id", { length: 255 })
			.references(() => sellers.id, { onDelete: "cascade" })
			.notNull(),
		// "RESULTADO" ou "PARCIAL:<YYYY-MM-DD>" (dia local do envio).
		referencia: text("referencia").notNull(),
		telefone: text("telefone"),
		whatsappMessageId: text("whatsapp_message_id"),
		status: sellerCompetitionNotificationStatusEnum("status").notNull(),
		erro: text("erro"),
		dataEnvio: timestamp("data_envio").defaultNow().notNull(),
	},
	(table) => ({
		envioUnique: uniqueIndex("uq_seller_competition_notifications").on(table.periodoId, table.vendedorId, table.referencia),
		vendedorIdx: index("idx_seller_competition_notifications_vendedor").on(table.vendedorId),
	}),
);
export const sellerCompetitionNotificationsRelations = relations(sellerCompetitionNotifications, ({ one }) => ({
	periodo: one(sellerCompetitionPeriods, { fields: [sellerCompetitionNotifications.periodoId], references: [sellerCompetitionPeriods.id] }),
	vendedor: one(sellers, { fields: [sellerCompetitionNotifications.vendedorId], references: [sellers.id] }),
}));
export type TSellerCompetitionNotificationEntity = typeof sellerCompetitionNotifications.$inferSelect;
