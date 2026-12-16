-- Link de assinatura por organização (lib/subscriptions/checkout-links.ts): a URL nossa, persistente,
-- que gera o checkout do Stripe na hora do clique.
-- Aplicar com scripts/apply-sql-migration.ts ANTES do deploy do código: o admin (ACESSO E COBRANÇA)
-- lê esta tabela ao abrir o modal. Tabela nova, sem lock em tabela existente além da FK. Idempotente.
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS "ampmais_subscription_checkout_links" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "token_publico" varchar(64) NOT NULL,
    "token_publico_hash" varchar(64) NOT NULL,
    "plano_base" text NOT NULL,
    "ciclo" text NOT NULL,
    "adicionais" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "stripe_conta" "stripe_account",
    "stripe_checkout_session_id" text,
    "data_ultimo_checkout" timestamp,
    "data_expiracao" timestamp,
    "data_cancelamento" timestamp,
    "autor_id" varchar(255) REFERENCES "ampmais_users"("id") ON DELETE set null,
    "data_insercao" timestamp DEFAULT now() NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS "idx_subscription_checkout_links_token_hash"
    ON "ampmais_subscription_checkout_links" USING btree ("token_publico_hash");

CREATE INDEX IF NOT EXISTS "idx_subscription_checkout_links_organizacao"
    ON "ampmais_subscription_checkout_links" USING btree ("organizacao_id");

CREATE UNIQUE INDEX IF NOT EXISTS "idx_subscription_checkout_links_organizacao_ativo"
    ON "ampmais_subscription_checkout_links" USING btree ("organizacao_id")
    WHERE data_cancelamento IS NULL;

-- Mesmo lockdown das demais tabelas ampmais_ (rls_phase1_lockdown_anon): o app lê pelo servidor.
ALTER TABLE "ampmais_subscription_checkout_links" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "ampmais_subscription_checkout_links" FROM anon, authenticated;
