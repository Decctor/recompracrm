-- Competições de vendedores (docs/seller-competitions-design.md): tipos e a origem contábil PREMIACAO.
-- Arquivo separado da 0181 porque ALTER TYPE ... ADD VALUE precisa estar confirmado antes de qualquer
-- uso do valor. Aplicar com scripts/apply-sql-migration.ts ANTES da 0181 e do deploy. Idempotente.
SET LOCAL lock_timeout = '5s';

ALTER TYPE "accounting_entry_origin_type" ADD VALUE IF NOT EXISTS 'PREMIACAO';

DO $$ BEGIN
    CREATE TYPE "public"."seller_competition_recurrence" AS ENUM ('NENHUMA', 'SEMANAL', 'MENSAL');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "public"."seller_competition_participant_scope" AS ENUM ('TODOS_ATIVOS', 'SELECIONADOS');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "public"."seller_competition_identity_display" AS ENUM ('NOMINAL', 'ANONIMA');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "public"."seller_competition_value_display" AS ENUM ('VALORES', 'SO_PONTOS');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "public"."seller_competition_notification_status" AS ENUM ('ENVIADA', 'FALHOU', 'PULADA');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
