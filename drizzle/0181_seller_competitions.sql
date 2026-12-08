-- Competições de vendedores (docs/seller-competitions-design.md). Depende da 0180 (tipos).
-- Aplicar com scripts/apply-sql-migration.ts (uma transação) ANTES do deploy do código: a rotina
-- horária e as telas leem estas tabelas, e o PUT de vendedores grava `recebe_ranking_whatsapp`.
-- Tabelas novas e vazias: as FKs pegam locks curtos nas tabelas mãe só até o COMMIT. A coluna nova
-- em sellers tem default constante (só metadado desde o PG11). Idempotente.
SET LOCAL lock_timeout = '5s';

-- btree_gist: a restrição de exclusão combina igualdade (organização) com sobreposição (intervalo).
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE "ampmais_sellers"
    ADD COLUMN IF NOT EXISTS "recebe_ranking_whatsapp" boolean DEFAULT true NOT NULL;

CREATE TABLE IF NOT EXISTS "ampmais_seller_competitions" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "titulo" text NOT NULL,
    "descricao" text,
    "recorrencia" "seller_competition_recurrence" NOT NULL,
    "data_inicio" timestamp NOT NULL,
    "data_fim" timestamp,
    "criterios" jsonb NOT NULL,
    "premiacoes" jsonb NOT NULL,
    "escopo_participantes" "seller_competition_participant_scope" NOT NULL,
    "exibicao_identidade" "seller_competition_identity_display" NOT NULL,
    "exibicao_valores" "seller_competition_value_display" NOT NULL,
    "envio_ranking" jsonb NOT NULL,
    "data_publicacao" timestamp,
    "data_cancelamento" timestamp,
    "autor_id" varchar(255) REFERENCES "ampmais_users"("id") ON DELETE set null,
    "data_insercao" timestamp DEFAULT now() NOT NULL,
    CONSTRAINT "chk_seller_competitions_intervalo" CHECK ("data_fim" IS NULL OR "data_fim" > "data_inicio")
);
CREATE INDEX IF NOT EXISTS "idx_seller_competitions_organizacao" ON "ampmais_seller_competitions" USING btree ("organizacao_id", "data_inicio");

-- Uma competição vigente por organização: duas publicadas e não canceladas não têm períodos que se
-- sobrepõem. data_fim null = intervalo sem fim. Rascunhos e canceladas ficam fora do predicado.
DO $$ BEGIN
    ALTER TABLE "ampmais_seller_competitions"
        ADD CONSTRAINT "seller_competitions_uma_vigente"
        EXCLUDE USING gist (
            "organizacao_id" WITH =,
            tsrange("data_inicio", "data_fim", '[)') WITH &&
        )
        WHERE ("data_publicacao" IS NOT NULL AND "data_cancelamento" IS NULL);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "ampmais_seller_competition_participants" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "competicao_id" varchar(255) NOT NULL REFERENCES "ampmais_seller_competitions"("id") ON DELETE cascade,
    "vendedor_id" varchar(255) NOT NULL REFERENCES "ampmais_sellers"("id") ON DELETE cascade
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_seller_competition_participants" ON "ampmais_seller_competition_participants" USING btree ("competicao_id", "vendedor_id");
CREATE INDEX IF NOT EXISTS "idx_seller_competition_participants_vendedor" ON "ampmais_seller_competition_participants" USING btree ("vendedor_id");

CREATE TABLE IF NOT EXISTS "ampmais_seller_competition_periods" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "competicao_id" varchar(255) NOT NULL REFERENCES "ampmais_seller_competitions"("id") ON DELETE cascade,
    "inicio" timestamp NOT NULL,
    "fim" timestamp NOT NULL,
    "data_apuracao" timestamp,
    "apuracao_autor_id" varchar(255) REFERENCES "ampmais_users"("id") ON DELETE set null,
    "regras" jsonb,
    "data_insercao" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_seller_competition_periods_inicio" ON "ampmais_seller_competition_periods" USING btree ("competicao_id", "inicio");
CREATE INDEX IF NOT EXISTS "idx_seller_competition_periods_pendentes" ON "ampmais_seller_competition_periods" USING btree ("organizacao_id", "fim")
    WHERE "ampmais_seller_competition_periods"."data_apuracao" IS NULL;

CREATE TABLE IF NOT EXISTS "ampmais_seller_competition_results" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "periodo_id" varchar(255) NOT NULL REFERENCES "ampmais_seller_competition_periods"("id") ON DELETE cascade,
    "vendedor_id" varchar(255) NOT NULL REFERENCES "ampmais_sellers"("id") ON DELETE cascade,
    "pontuacao" double precision NOT NULL,
    "posicao" integer NOT NULL,
    "metricas" jsonb NOT NULL,
    "premiacao_descricao" text,
    "premiacao_valor" double precision,
    "lancamento_contabil_id" varchar(255) REFERENCES "ampmais_accounting_entries"("id") ON DELETE set null,
    "data_entrega_premio" timestamp,
    "entrega_autor_id" varchar(255) REFERENCES "ampmais_users"("id") ON DELETE set null
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_seller_competition_results_periodo_vendedor" ON "ampmais_seller_competition_results" USING btree ("periodo_id", "vendedor_id");
CREATE INDEX IF NOT EXISTS "idx_seller_competition_results_vendedor" ON "ampmais_seller_competition_results" USING btree ("vendedor_id");
CREATE INDEX IF NOT EXISTS "idx_seller_competition_results_lancamento" ON "ampmais_seller_competition_results" USING btree ("lancamento_contabil_id")
    WHERE "ampmais_seller_competition_results"."lancamento_contabil_id" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "ampmais_seller_competition_notifications" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "periodo_id" varchar(255) NOT NULL REFERENCES "ampmais_seller_competition_periods"("id") ON DELETE cascade,
    "vendedor_id" varchar(255) NOT NULL REFERENCES "ampmais_sellers"("id") ON DELETE cascade,
    "referencia" text NOT NULL,
    "telefone" text,
    "whatsapp_message_id" text,
    "status" "seller_competition_notification_status" NOT NULL,
    "erro" text,
    "data_envio" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "uq_seller_competition_notifications" ON "ampmais_seller_competition_notifications" USING btree ("periodo_id", "vendedor_id", "referencia");
CREATE INDEX IF NOT EXISTS "idx_seller_competition_notifications_vendedor" ON "ampmais_seller_competition_notifications" USING btree ("vendedor_id");
