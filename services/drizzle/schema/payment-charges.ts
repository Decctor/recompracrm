import { relations, sql } from "drizzle-orm";
import { bigint, index, integer, jsonb, numeric, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";
import type { TPaymentChargePayer, TPaymentChargeSplit, TPaymentChargeOrderArtifacts, TPaymentChargeObservation } from "@/schemas/payment-charges";
import { newTable } from "./common";
import { paymentChargeStatusEnum, paymentChargeOrderStatusEnum, paymentMethodEnum } from "./enums";
import { financialTransactions } from "./financial";
import { integrations } from "./integrations";
import { organizations } from "./organizations";
import { sales } from "./sales";
import { users } from "./users";

export const paymentCharges = newTable(
	"payment_charges",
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
		// A pendência que esta cobrança quita. set null só quando a edição da venda apaga a transação de
		// uma cobrança já encerrada; uma cobrança aberta bloqueia a edição.
		transacaoFinanceiraId: varchar("transacao_financeira_id", { length: 255 }).references(() => financialTransactions.id, { onDelete: "set null" }),
		integracaoId: varchar("integracao_id", { length: 255 })
			.references(() => integrations.id, { onDelete: "restrict" })
			.notNull(),
		// PDV ou LOJA. Varchar + z.enum: só a loja cancela a venda quando a cobrança expira.
		origem: varchar("origem", { length: 20 }).notNull(),

		// Imutáveis após a criação.
		valor: numeric("valor", { precision: 14, scale: 2, mode: "number" }).notNull(),
		moeda: varchar("moeda", { length: 3 }).notNull().default("BRL"),
		metodosAceitos: paymentMethodEnum("metodos_aceitos").array().notNull(),
		parcelasMaximas: integer("parcelas_maximas"),

		status: paymentChargeStatusEnum("status").notNull().default("ABERTA"),
		tokenPublicoHash: varchar("token_publico_hash", { length: 64 }).notNull(),
		// Validade da cobrança. Nula = vale até ser paga ou cancelada (padrão do link do PDV). A loja
		// sempre define, porque o pedido retido não pode esperar para sempre.
		dataExpiracao: timestamp("data_expiracao"),
		dataVencimento: timestamp("data_vencimento"), // boleto: vencimento original

		// Dados do pagador enviados ao provedor (snapshot). O Pix da Pagar.me exige nome, documento,
		// e-mail e telefone; o boleto exige documento e endereço.
		pagador: jsonb("pagador").$type<TPaymentChargePayer | null>(),

		// Resultado observado, preenchido em PAGA.
		metodoPago: paymentMethodEnum("metodo_pago"),
		parcelasPagas: integer("parcelas_pagas"),
		valorPago: numeric("valor_pago", { precision: 14, scale: 2, mode: "number" }),
		dataPagamento: timestamp("data_pagamento"),
		valorTaxasProvedor: numeric("valor_taxas_provedor", { precision: 14, scale: 2, mode: "number" }),
		dataDisponibilidade: timestamp("data_disponibilidade"), // quando o dinheiro fica livre no gateway

		// Taxa da plataforma (decisão 3): nulos até existir a cobrança.
		valorTaxaPlataforma: numeric("valor_taxa_plataforma", { precision: 14, scale: 2, mode: "number" }),
		divisao: jsonb("divisao").$type<TPaymentChargeSplit | null>(),

		chaveIdempotencia: varchar("chave_idempotencia", { length: 255 }),
		versao: integer("versao").notNull().default(1), // CAS, como em payment_attempts
		autorId: varchar("autor_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
		dataConsumo: timestamp("data_consumo"),
		dataEncerramento: timestamp("data_encerramento"),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
		dataAtualizacao: timestamp("data_atualizacao")
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => ({
		transacaoVivaIdx: uniqueIndex("idx_payment_charges_transacao_viva")
			.on(table.transacaoFinanceiraId)
			.where(sql`${table.status} IN ('ABERTA', 'PAGA', 'INCERTA')`),
		tokenIdx: uniqueIndex("idx_payment_charges_token").on(table.tokenPublicoHash),
		idempotenciaIdx: uniqueIndex("idx_payment_charges_idempotencia")
			.on(table.organizacaoId, table.chaveIdempotencia)
			.where(sql`${table.chaveIdempotencia} IS NOT NULL`),
		vendaIdx: index("idx_payment_charges_organizacao_venda_status").on(table.organizacaoId, table.vendaId, table.status),
		expiracaoIdx: index("idx_payment_charges_expiracao")
			.on(table.status, table.dataExpiracao)
			.where(sql`${table.dataExpiracao} IS NOT NULL`),
	}),
);

export const paymentChargeOrders = newTable(
	"payment_charge_orders",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		cobrancaId: varchar("cobranca_id", { length: 255 })
			.references(() => paymentCharges.id, { onDelete: "cascade" })
			.notNull(),
		integracaoId: varchar("integracao_id", { length: 255 })
			.references(() => integrations.id, { onDelete: "restrict" })
			.notNull(),

		// O número que nós enviamos: `code` do pedido na Pagar.me, nosso número no Bradesco. Identity
		// global, então é único por convênio por consequência, e uma reemissão ganha número novo.
		numeroProvedor: bigint("numero_provedor", { mode: "number" }).generatedAlwaysAsIdentity(),
		// O id que o provedor devolve: or_xxx na Pagar.me. No Bradesco, o próprio nosso número.
		provedorPedidoId: varchar("provedor_pedido_id", { length: 128 }),

		status: paymentChargeOrderStatusEnum("status").notNull().default("PENDENTE_REGISTRO"),
		valor: numeric("valor", { precision: 14, scale: 2, mode: "number" }).notNull(),
		dataExpiracao: timestamp("data_expiracao"), // checkout da Pagar.me; limite de pagamento do título
		dataVencimento: timestamp("data_vencimento"), // título; pode ser alterado no banco
		artefatos: jsonb("artefatos").$type<TPaymentChargeOrderArtifacts | null>(),
		provedorStatus: text("provedor_status"),
		resultadoSanitizado: jsonb("resultado_sanitizado").$type<TPaymentChargeObservation | null>(),
		erroCodigo: varchar("erro_codigo", { length: 64 }),
		erroMensagem: text("erro_mensagem"),

		// Outbox: registro, consulta e expiração por cron (padrão de fiscal_outbound_documents).
		proximaSincronizacaoEm: timestamp("proxima_sincronizacao_em"),
		tentativasSincronizacao: integer("tentativas_sincronizacao").notNull().default(0),
		bloqueadoEm: timestamp("bloqueado_em"),
		// Providers without idempotent writes: reserve once before HTTP, survive process crashes/retries.
		registroEnviadoEm: timestamp("registro_enviado_em"),
		estornoEnviadoEm: timestamp("estorno_enviado_em"),

		versao: integer("versao").notNull().default(1),
		dataRegistro: timestamp("data_registro"),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
		dataAtualizacao: timestamp("data_atualizacao")
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => ({
		registroAtivoIdx: uniqueIndex("idx_payment_charge_orders_ativo")
			.on(table.cobrancaId)
			.where(sql`${table.status} IN ('PENDENTE_REGISTRO', 'REGISTRADO')`),
		provedorPedidoIdx: uniqueIndex("idx_payment_charge_orders_provedor_pedido")
			.on(table.integracaoId, table.provedorPedidoId)
			.where(sql`${table.provedorPedidoId} IS NOT NULL`),
		numeroProvedorIdx: uniqueIndex("idx_payment_charge_orders_numero").on(table.numeroProvedor),
		sincronizacaoIdx: index("idx_payment_charge_orders_sincronizacao").on(table.status, table.proximaSincronizacaoEm),
	}),
);

export const paymentChargeEvents = newTable(
	"payment_charge_events",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		organizacaoId: varchar("organizacao_id", { length: 255 })
			.references(() => organizations.id, { onDelete: "cascade" })
			.notNull(),
		cobrancaId: varchar("cobranca_id", { length: 255 })
			.references(() => paymentCharges.id, { onDelete: "cascade" })
			.notNull(),
		registroId: varchar("registro_id", { length: 255 }).references(() => paymentChargeOrders.id, { onDelete: "set null" }),
		origem: varchar("origem", { length: 30 }).notNull(),
		tipo: varchar("tipo", { length: 50 }).notNull(),
		statusAnterior: paymentChargeStatusEnum("status_anterior"),
		statusPosterior: paymentChargeStatusEnum("status_posterior").notNull(),
		evidenciaSanitizada: jsonb("evidencia_sanitizada").$type<TPaymentChargeObservation | null>(),
		usuarioId: varchar("usuario_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
		descricao: text("descricao"),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
	},
	(table) => ({
		cobrancaIdx: index("idx_payment_charge_events_cobranca").on(table.cobrancaId, table.dataInsercao),
		organizacaoIdx: index("idx_payment_charge_events_organizacao").on(table.organizacaoId),
	}),
);
export const paymentChargesRelations = relations(paymentCharges, ({ one, many }) => ({
	organizacao: one(organizations, { fields: [paymentCharges.organizacaoId], references: [organizations.id] }),
	venda: one(sales, { fields: [paymentCharges.vendaId], references: [sales.id] }),
	integracao: one(integrations, { fields: [paymentCharges.integracaoId], references: [integrations.id] }),
	autor: one(users, { fields: [paymentCharges.autorId], references: [users.id] }),
	transacaoFinanceira: one(financialTransactions, {
		fields: [paymentCharges.transacaoFinanceiraId],
		references: [financialTransactions.id],
		relationName: "payment_charge_financial_transaction",
	}),
	registros: many(paymentChargeOrders),
	eventos: many(paymentChargeEvents),
}));
export const paymentChargeOrdersRelations = relations(paymentChargeOrders, ({ one, many }) => ({
	cobranca: one(paymentCharges, { fields: [paymentChargeOrders.cobrancaId], references: [paymentCharges.id] }),
	organizacao: one(organizations, { fields: [paymentChargeOrders.organizacaoId], references: [organizations.id] }),
	integracao: one(integrations, { fields: [paymentChargeOrders.integracaoId], references: [integrations.id] }),
	eventos: many(paymentChargeEvents),
}));
export const paymentChargeEventsRelations = relations(paymentChargeEvents, ({ one }) => ({
	cobranca: one(paymentCharges, { fields: [paymentChargeEvents.cobrancaId], references: [paymentCharges.id] }),
	registro: one(paymentChargeOrders, { fields: [paymentChargeEvents.registroId], references: [paymentChargeOrders.id] }),
	organizacao: one(organizations, { fields: [paymentChargeEvents.organizacaoId], references: [organizations.id] }),
	usuario: one(users, { fields: [paymentChargeEvents.usuarioId], references: [users.id] }),
}));
export type TPaymentChargeEntity = typeof paymentCharges.$inferSelect;
export type TNewPaymentChargeEntity = typeof paymentCharges.$inferInsert;
export type TPaymentChargeOrderEntity = typeof paymentChargeOrders.$inferSelect;
export type TNewPaymentChargeOrderEntity = typeof paymentChargeOrders.$inferInsert;
export type TPaymentChargeEventEntity = typeof paymentChargeEvents.$inferSelect;
export type TNewPaymentChargeEventEntity = typeof paymentChargeEvents.$inferInsert;
