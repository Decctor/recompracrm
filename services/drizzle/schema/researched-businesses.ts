import { index, integer, jsonb, text, timestamp, varchar } from "drizzle-orm/pg-core";
import type { TResearchProgressEvent, TStoredResearchOutput } from "@/lib/onboarding/research/research-organization";
import type { TOrganizationResearchInput } from "@/schemas/organization-research";
import { newTable } from "./common";
import { businessResearchNicheOriginEnum, businessResearchStatusEnum } from "./enums";

/**
 * Pesquisa pública de uma empresa (Google Maps, Instagram, site), compartilhada entre organizações:
 * quem começa o onboarding pela mesma empresa reaproveita a linha. Não é dado de tenant: nenhuma
 * organização edita aqui, e o que a pessoa confirma vai para `organizations`. Sem avaliações nem
 * dados de avaliadores. Desenho: docs/onboarding/research-setup-agent.md.
 */
export const researchedBusinesses = newTable(
	"researched_businesses",
	{
		id: varchar("id", { length: 255 })
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		/** `google:<placeId>`, `instagram:<@>`, `site:<host>` ou `nome:<nome>|<cidade>|<país>` (normalizados). */
		chave: text("chave").notNull().unique(),
		googlePlaceId: text("google_place_id").unique(),
		instagram: text("instagram"),
		nome: text("nome").notNull(),
		cidade: text("cidade").notNull(),
		pais: text("pais").notNull(),
		/** Valor de `OrganizationNicheOptions` sugerido pela pesquisa; `null` quando nada decidiu. */
		nichoSugerido: text("nicho_sugerido"),
		nichoOrigem: businessResearchNicheOriginEnum("nicho_origem"),
		status: businessResearchStatusEnum("status").notNull().default("COLETANDO"),
		/** Entrada da execução mais recente. */
		entrada: jsonb("entrada").$type<TOrganizationResearchInput>().notNull(),
		/** Eventos de progresso da execução mais recente, na ordem. */
		etapas: jsonb("etapas").$type<TResearchProgressEvent[]>().notNull().default([]),
		/** Resultado sem modelo (Google Maps, Instagram, site), gravado assim que a coleta termina. */
		coleta: jsonb("coleta").$type<TStoredResearchOutput>(),
		coletadoEm: timestamp("coletado_em"),
		/** Resultado com a análise concluída (desligada na jornada CRM). */
		analise: jsonb("analise").$type<TStoredResearchOutput>(),
		analisadoEm: timestamp("analisado_em"),
		erro: text("erro"),
		uso: jsonb("uso").$type<TStoredResearchOutput["uso"]>(),
		/** Versão do pipeline que fez a última execução: uma versão nova pede outra volta. */
		versaoPipeline: integer("versao_pipeline").notNull().default(0),
		/** Concessão da execução em andamento: outra só começa depois que ela vence. */
		bloqueadoAte: timestamp("bloqueado_ate"),
		dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
		dataAtualizacao: timestamp("data_atualizacao").defaultNow().notNull(),
	},
	(t) => [index("researched_businesses_instagram_idx").on(t.instagram)],
);
export type TResearchedBusinessEntity = typeof researchedBusinesses.$inferSelect;
export type TNewResearchedBusinessEntity = typeof researchedBusinesses.$inferInsert;
