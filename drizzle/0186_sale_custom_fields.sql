-- Campos personalizados de VENDA (perguntas do pedido): a entidade VENDA no enum e a tabela das
-- respostas, com o retrato do que foi perguntado e respondido (lib/custom-fields/sale-values.ts).
-- Aplicar com scripts/apply-sql-migration.ts ANTES do deploy do código: o checkout da loja e o
-- ticket de preparo leem a tabela. Tabela nova + valor de enum novo: sem reescrita de tabela
-- existente. Idempotente.
SET LOCAL lock_timeout = '5s';

-- ADD VALUE roda dentro de transação desde o PG 12; o valor novo só não pode ser USADO na mesma
-- transação, e nada abaixo o usa.
ALTER TYPE "custom_field_entity" ADD VALUE IF NOT EXISTS 'VENDA';

CREATE TABLE IF NOT EXISTS "ampmais_sale_custom_field_values" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "venda_id" varchar(255) NOT NULL REFERENCES "ampmais_sales"("id") ON DELETE cascade,
    "campo_id" varchar(255) REFERENCES "ampmais_custom_fields"("id") ON DELETE set null,
    "valor" jsonb NOT NULL,
    "campo_titulo" text NOT NULL,
    "valor_titulo" text NOT NULL,
    "ordem" integer DEFAULT 0 NOT NULL,
    "data_insercao" timestamp DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "idx_sale_custom_field_values_venda_campo"
    ON "ampmais_sale_custom_field_values" USING btree ("venda_id", "campo_id");

CREATE INDEX IF NOT EXISTS "idx_sale_custom_field_values_organizacao_campo"
    ON "ampmais_sale_custom_field_values" USING btree ("organizacao_id", "campo_id");

-- RLS em toda tabela ampmais_ (CLAUDE.md, Supabase Realtime): anon não lê nada.
ALTER TABLE "ampmais_sale_custom_field_values" ENABLE ROW LEVEL SECURITY;
