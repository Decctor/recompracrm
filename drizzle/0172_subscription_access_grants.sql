-- Concessões de acesso (isenção, cortesia) e cobrança fora do Stripe (lib/subscriptions/manual-billing.ts).
-- Aplicar com scripts/apply-sql-migration.ts (uma transação), ANTES do deploy do código: a sessão lê a
-- linha inteira de ampmais_organizations em toda requisição e quebra se as colunas não existirem.
-- ADD COLUMN com default constante é só metadado (PG 11+): o ACCESS EXCLUSIVE em ampmais_organizations
-- dura o tempo da transação, sem reescrever a tabela. Idempotente.
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
    CREATE TYPE "public"."subscription_billing_mode" AS ENUM('STRIPE', 'MANUAL');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "public"."manual_payment_method" AS ENUM('BOLETO', 'PIX', 'TRANSFERENCIA', 'OUTRO');
EXCEPTION WHEN duplicate_object THEN null;
END $$;

ALTER TABLE "ampmais_organizations"
    ADD COLUMN IF NOT EXISTS "assinatura_cobranca" "subscription_billing_mode" DEFAULT 'STRIPE' NOT NULL,
    ADD COLUMN IF NOT EXISTS "assinatura_manual_pago_fim" timestamp,
    ADD COLUMN IF NOT EXISTS "assinatura_isenta" boolean DEFAULT false NOT NULL,
    ADD COLUMN IF NOT EXISTS "assinatura_cortesia_fim" timestamp,
    ADD COLUMN IF NOT EXISTS "assinatura_concessao_motivo" text,
    ADD COLUMN IF NOT EXISTS "assinatura_concessao_autor_id" varchar(255) REFERENCES "ampmais_users"("id") ON DELETE set null,
    ADD COLUMN IF NOT EXISTS "assinatura_concessao_data" timestamp;

CREATE TABLE IF NOT EXISTS "ampmais_organization_manual_payments" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "valor" double precision NOT NULL,
    "meio_pagamento" "manual_payment_method" DEFAULT 'BOLETO' NOT NULL,
    "data_vencimento" timestamp,
    "data_pagamento" timestamp NOT NULL,
    "periodo_inicio" timestamp NOT NULL,
    "periodo_fim" timestamp NOT NULL,
    "observacao" text,
    "autor_id" varchar(255) REFERENCES "ampmais_users"("id") ON DELETE set null,
    "data_insercao" timestamp DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_organization_manual_payments_organizacao"
    ON "ampmais_organization_manual_payments" USING btree ("organizacao_id", "periodo_fim");
