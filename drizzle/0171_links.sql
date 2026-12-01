-- Primitivo de links (lib/links/README.md): código curto que /redirects?link= resolve em URL.
-- Aplicar com scripts/apply-sql-migration.ts (uma transação). Tabela nova e vazia: as FKs pegam
-- locks curtos em ampmais_organizations/ampmais_users só até o COMMIT. Idempotente.
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "ampmais_links" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "codigo" varchar(16) NOT NULL,
    "tipo" varchar(60) NOT NULL,
    "destino" jsonb NOT NULL,
    "chave_reuso" varchar(255),
    "contexto" jsonb,
    "data_expiracao" timestamp,
    "data_revogacao" timestamp,
    "acessos" integer DEFAULT 0 NOT NULL,
    "data_ultimo_acesso" timestamp,
    "autor_id" varchar(255) REFERENCES "ampmais_users"("id") ON DELETE set null,
    "data_insercao" timestamp DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "idx_links_codigo" ON "ampmais_links" USING btree ("codigo");
-- Só links vivos disputam a chave de reuso: revogar libera o lugar para um código novo.
CREATE UNIQUE INDEX IF NOT EXISTS "idx_links_org_tipo_chave_ativo" ON "ampmais_links" USING btree ("organizacao_id", "tipo", "chave_reuso")
    WHERE "ampmais_links"."chave_reuso" is not null and "ampmais_links"."data_revogacao" is null;
CREATE INDEX IF NOT EXISTS "idx_links_organizacao" ON "ampmais_links" USING btree ("organizacao_id");
