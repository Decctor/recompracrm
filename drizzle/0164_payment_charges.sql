-- Fundação de cobranças remotas. NÃO usar runner que envolve o arquivo em uma transação
-- (scripts/apply-sql-migration.ts embrulha tudo num BEGIN e NÃO serve aqui).
-- Executar com autocommit, um statement por vez: valores novos de enum precisam estar commitados
-- antes do uso e o CREATE INDEX CONCURRENTLY do fim não roda dentro de transação.
-- Fora dos crons da madrugada (23:00–03:00 BRT). As FKs das tabelas novas pegam um lock curto em
-- ampmais_sales/ampmais_financial_transactions; o lock_timeout faz o statement falhar em vez de
-- enfileirar escritas atrás de uma transação longa (incidente da 0146). Se falhar, rodar de novo.
SET lock_timeout = '5s';

ALTER TYPE "integration_type" ADD VALUE IF NOT EXISTS 'PAGARME';
ALTER TYPE "integration_type" ADD VALUE IF NOT EXISTS 'BRADESCO_COBRANCA';
ALTER TYPE "sale_attendance_status" ADD VALUE IF NOT EXISTS 'AGUARDANDO_PAGAMENTO';

DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_charge_status') THEN
        CREATE TYPE "payment_charge_status" AS ENUM ('ABERTA', 'PAGA', 'CONSUMIDA', 'ESTORNADA', 'EXPIRADA', 'CANCELADA', 'INCERTA');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'payment_charge_order_status') THEN
        CREATE TYPE "payment_charge_order_status" AS ENUM ('PENDENTE_REGISTRO', 'REGISTRADO', 'PAGO', 'EXPIRADO', 'CANCELADO', 'FALHOU', 'ESTORNO_SOLICITADO', 'ESTORNADO');
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "ampmais_payment_charges" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "venda_id" varchar(255) NOT NULL REFERENCES "ampmais_sales"("id") ON DELETE cascade,
    "transacao_financeira_id" varchar(255) REFERENCES "ampmais_financial_transactions"("id") ON DELETE set null,
    "integracao_id" varchar(255) NOT NULL REFERENCES "ampmais_integrations"("id") ON DELETE restrict,
    "origem" varchar(20) NOT NULL,
    "valor" numeric(14, 2) NOT NULL,
    "moeda" varchar(3) DEFAULT 'BRL' NOT NULL,
    "metodos_aceitos" "payment_method"[] NOT NULL,
    "parcelas_maximas" integer,
    "status" "payment_charge_status" DEFAULT 'ABERTA' NOT NULL,
    "token_publico_hash" varchar(64) NOT NULL,
    "data_expiracao" timestamp,
    "data_vencimento" timestamp,
    "pagador" jsonb,
    "metodo_pago" "payment_method",
    "parcelas_pagas" integer,
    "valor_pago" numeric(14, 2),
    "data_pagamento" timestamp,
    "valor_taxas_provedor" numeric(14, 2),
    "data_disponibilidade" timestamp,
    "valor_taxa_plataforma" numeric(14, 2),
    "divisao" jsonb,
    "chave_idempotencia" varchar(255),
    "versao" integer DEFAULT 1 NOT NULL,
    "autor_id" varchar(255) REFERENCES "ampmais_users"("id") ON DELETE set null,
    "data_consumo" timestamp,
    "data_encerramento" timestamp,
    "data_insercao" timestamp DEFAULT now() NOT NULL,
    "data_atualizacao" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_payment_charges_transacao_viva" ON "ampmais_payment_charges" ("transacao_financeira_id") WHERE "status" IN ('ABERTA', 'PAGA', 'INCERTA');
CREATE UNIQUE INDEX IF NOT EXISTS "idx_payment_charges_token" ON "ampmais_payment_charges" ("token_publico_hash");
CREATE UNIQUE INDEX IF NOT EXISTS "idx_payment_charges_idempotencia" ON "ampmais_payment_charges" ("organizacao_id", "chave_idempotencia") WHERE "chave_idempotencia" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "idx_payment_charges_organizacao_venda_status" ON "ampmais_payment_charges" ("organizacao_id", "venda_id", "status");
CREATE INDEX IF NOT EXISTS "idx_payment_charges_expiracao" ON "ampmais_payment_charges" ("status", "data_expiracao") WHERE "data_expiracao" IS NOT NULL;

CREATE TABLE IF NOT EXISTS "ampmais_payment_charge_orders" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "cobranca_id" varchar(255) NOT NULL REFERENCES "ampmais_payment_charges"("id") ON DELETE cascade,
    "integracao_id" varchar(255) NOT NULL REFERENCES "ampmais_integrations"("id") ON DELETE restrict,
    "numero_provedor" bigint GENERATED ALWAYS AS IDENTITY,
    "provedor_pedido_id" varchar(128),
    "status" "payment_charge_order_status" DEFAULT 'PENDENTE_REGISTRO' NOT NULL,
    "valor" numeric(14, 2) NOT NULL,
    "data_expiracao" timestamp,
    "data_vencimento" timestamp,
    "artefatos" jsonb,
    "provedor_status" text,
    "resultado_sanitizado" jsonb,
    "erro_codigo" varchar(64),
    "erro_mensagem" text,
    "proxima_sincronizacao_em" timestamp,
    "tentativas_sincronizacao" integer DEFAULT 0 NOT NULL,
    "bloqueado_em" timestamp,
    "versao" integer DEFAULT 1 NOT NULL,
    "data_registro" timestamp,
    "data_insercao" timestamp DEFAULT now() NOT NULL,
    "data_atualizacao" timestamp DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "idx_payment_charge_orders_ativo" ON "ampmais_payment_charge_orders" ("cobranca_id") WHERE "status" IN ('PENDENTE_REGISTRO', 'REGISTRADO');
CREATE UNIQUE INDEX IF NOT EXISTS "idx_payment_charge_orders_provedor_pedido" ON "ampmais_payment_charge_orders" ("integracao_id", "provedor_pedido_id") WHERE "provedor_pedido_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "idx_payment_charge_orders_numero" ON "ampmais_payment_charge_orders" ("numero_provedor");
CREATE INDEX IF NOT EXISTS "idx_payment_charge_orders_sincronizacao" ON "ampmais_payment_charge_orders" ("status", "proxima_sincronizacao_em");

CREATE TABLE IF NOT EXISTS "ampmais_payment_charge_events" (
    "id" varchar(255) PRIMARY KEY NOT NULL,
    "organizacao_id" varchar(255) NOT NULL REFERENCES "ampmais_organizations"("id") ON DELETE cascade,
    "cobranca_id" varchar(255) NOT NULL REFERENCES "ampmais_payment_charges"("id") ON DELETE cascade,
    "registro_id" varchar(255) REFERENCES "ampmais_payment_charge_orders"("id") ON DELETE set null,
    "origem" varchar(30) NOT NULL,
    "tipo" varchar(50) NOT NULL,
    "status_anterior" "payment_charge_status",
    "status_posterior" "payment_charge_status" NOT NULL,
    "evidencia_sanitizada" jsonb,
    "usuario_id" varchar(255) REFERENCES "ampmais_users"("id") ON DELETE set null,
    "descricao" text,
    "data_insercao" timestamp DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "idx_payment_charge_events_cobranca" ON "ampmais_payment_charge_events" ("cobranca_id", "data_insercao");
CREATE INDEX IF NOT EXISTS "idx_payment_charge_events_organizacao" ON "ampmais_payment_charge_events" ("organizacao_id");

-- Coluna anulável e sem default: só catálogo, sem rewrite. O ACCESS EXCLUSIVE é instantâneo.
ALTER TABLE "ampmais_financial_transactions" ADD COLUMN IF NOT EXISTS "cobranca_id" varchar(255);

-- NOT VALID: as constraints valem para linhas novas sem varrer a tabela sob ACCESS EXCLUSIVE.
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_financial_transactions_cobranca') THEN
        ALTER TABLE "ampmais_financial_transactions" ADD CONSTRAINT "fk_financial_transactions_cobranca"
            FOREIGN KEY ("cobranca_id") REFERENCES "ampmais_payment_charges"("id") ON DELETE set null NOT VALID;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_financial_transactions_executor_exclusivo') THEN
        ALTER TABLE "ampmais_financial_transactions" ADD CONSTRAINT "chk_financial_transactions_executor_exclusivo"
            CHECK ("tentativa_pagamento_id" IS NULL OR "cobranca_id" IS NULL) NOT VALID;
    END IF;
END $$;

-- VALIDATE varre a tabela com SHARE UPDATE EXCLUSIVE: leituras e escritas seguem. A coluna é toda
-- nula, então a varredura só confirma. Idempotente: validar de novo é no-op.
ALTER TABLE "ampmais_financial_transactions" VALIDATE CONSTRAINT "fk_financial_transactions_cobranca";
ALTER TABLE "ampmais_financial_transactions" VALIDATE CONSTRAINT "chk_financial_transactions_executor_exclusivo";

-- Fora de transação. Se falhar no meio, deixa um índice INVALID: DROP INDEX CONCURRENTLY
-- "idx_financial_transactions_cobranca" e rodar de novo. Conferir pg_index.indisvalid = true.
-- Sem lock_timeout aqui: o CONCURRENTLY espera as transações antigas terminarem SEM bloquear
-- escritas, e o timeout de 5s o derrubaria à toa.
RESET lock_timeout;
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "idx_financial_transactions_cobranca" ON "ampmais_financial_transactions" ("cobranca_id") WHERE "cobranca_id" IS NOT NULL;
