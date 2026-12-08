-- Cupom em destaque na página inicial da loja digital (faixa acima do cardápio).
-- Aplicar com scripts/apply-sql-migration.ts ANTES do deploy do código: o cadastro de cupons e a
-- página da loja leem a coluna, e a leitura da linha inteira quebra se ela não existir.
-- ADD COLUMN com default constante é só metadado no Postgres 11+. Idempotente.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "ampmais_coupons"
    ADD COLUMN IF NOT EXISTS "destaque_loja_digital" boolean DEFAULT false NOT NULL;
