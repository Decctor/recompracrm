-- Apply with scripts/apply-sql-migration.ts. Not applied during implementation.
SET LOCAL lock_timeout = '5s';

ALTER TYPE "integration_type" ADD VALUE IF NOT EXISTS 'ASAAS';

ALTER TABLE "ampmais_payment_charge_orders"
  ADD COLUMN IF NOT EXISTS "registro_enviado_em" timestamp,
  ADD COLUMN IF NOT EXISTS "estorno_enviado_em" timestamp;
