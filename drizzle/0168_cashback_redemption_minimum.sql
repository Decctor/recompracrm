-- Valor mínimo da compra para resgate de cashback como desconto (0 = sem mínimo).
-- ADD COLUMN com default constante é só metadado no Postgres 11+: não reescreve a tabela.
SET lock_timeout = '5s';
ALTER TABLE "ampmais_cashback_programs" ADD COLUMN IF NOT EXISTS "resgate_regra_valor_minimo" double precision DEFAULT 0 NOT NULL;
