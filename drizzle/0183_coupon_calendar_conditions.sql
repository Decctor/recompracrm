-- Dias de uso do cupom dentro da vigência (seg a qua, 3ª quinta-feira do mês...). null = todos os dias.
-- Aplicar com scripts/apply-sql-migration.ts ANTES do deploy do código: o cadastro de cupons, o motor
-- e a loja leem a linha inteira, e a leitura quebra se a coluna não existir.
-- ADD COLUMN sem default é só metadado no Postgres. Idempotente.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "ampmais_coupons"
    ADD COLUMN IF NOT EXISTS "condicao_calendario" jsonb;
