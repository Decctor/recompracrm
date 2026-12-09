-- Pesquisa da empresa no onboarding (docs/onboarding/research-setup-agent.md): o cache compartilhado
-- da pesquisa pública (researched_businesses), os dados públicos já tratados (lookups: cadastro do
-- CNPJ, cardápio do Google...) e os contadores de limite de uso das rotas pagas (rate_limit_counters).
-- Só tabelas e tipos novos: nada existente é alterado. Aplicar com scripts/apply-sql-migration.ts
-- ANTES do deploy do código (as rotas /api/onboarding/research e /cnpj escrevem nelas). Idempotente.
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
    CREATE TYPE "public"."business_research_status" AS ENUM ('COLETANDO', 'COLETADO', 'ANALISANDO', 'ANALISADO', 'FALHOU');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE "public"."business_research_niche_origin" AS ENUM ('CATEGORIA', 'MODELO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE "public"."lookup_type" AS ENUM (
        'RECEITA_CNPJ', 'MAPS_LUGAR', 'MAPS_CARDAPIO', 'GOOGLE_PERGUNTAS', 'PAGINA_LINKS',
        'INSTAGRAM_TRANSCRICAO', 'INSTAGRAM_DESTAQUE_LEITURA', 'MAPS_FOTOS_LEITURA'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE "public"."lookup_status" AS ENUM ('ENCONTRADO', 'NAO_ENCONTRADO');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "ampmais_researched_businesses" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "chave" text NOT NULL,
    "google_place_id" text,
    "instagram" text,
    "nome" text NOT NULL,
    "cidade" text NOT NULL,
    "pais" text NOT NULL,
    "nicho_sugerido" text,
    "nicho_origem" "business_research_niche_origin",
    "status" "business_research_status" DEFAULT 'COLETANDO' NOT NULL,
    "entrada" jsonb NOT NULL,
    "etapas" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "coleta" jsonb,
    "coletado_em" timestamp,
    "analise" jsonb,
    "analisado_em" timestamp,
    "erro" text,
    "uso" jsonb,
    "versao_pipeline" integer DEFAULT 0 NOT NULL,
    "bloqueado_ate" timestamp,
    "data_insercao" timestamp DEFAULT now() NOT NULL,
    "data_atualizacao" timestamp DEFAULT now() NOT NULL,
    CONSTRAINT "ampmais_researched_businesses_chave_unique" UNIQUE("chave"),
    CONSTRAINT "ampmais_researched_businesses_google_place_id_unique" UNIQUE("google_place_id")
);
CREATE INDEX IF NOT EXISTS "researched_businesses_instagram_idx" ON "ampmais_researched_businesses" USING btree ("instagram");

CREATE TABLE IF NOT EXISTS "ampmais_lookups" (
    "chave" text PRIMARY KEY NOT NULL,
    "tipo" "lookup_type" NOT NULL,
    "versao" integer NOT NULL,
    "status" "lookup_status" NOT NULL,
    "dados" jsonb,
    "fonte" text NOT NULL,
    "custo_usd" numeric(12, 6),
    "obtido_em" timestamp NOT NULL,
    "expira_em" timestamp NOT NULL,
    "data_insercao" timestamp DEFAULT now() NOT NULL,
    "data_atualizacao" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "lookups_tipo_expira_em_idx" ON "ampmais_lookups" USING btree ("tipo", "expira_em");

CREATE TABLE IF NOT EXISTS "ampmais_rate_limit_counters" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "chave" text NOT NULL,
    "janela_inicio" timestamp NOT NULL,
    "contagem" integer DEFAULT 0 NOT NULL,
    "expira_em" timestamp NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "rate_limit_counters_chave_janela_unique" ON "ampmais_rate_limit_counters" USING btree ("chave", "janela_inicio");
CREATE INDEX IF NOT EXISTS "rate_limit_counters_expira_em_idx" ON "ampmais_rate_limit_counters" USING btree ("expira_em");
