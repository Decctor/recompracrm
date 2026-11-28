-- apply-sql-migration: no-transaction
-- Cobranças remotas, parte 3 de 3. CREATE INDEX CONCURRENTLY não roda em transação: o marcador acima
-- faz o apply-sql-migration.ts executar cada statement em autocommit. Sem lock_timeout: o
-- CONCURRENTLY espera as transações antigas terminarem SEM bloquear escritas.
-- Se falhar no meio, deixa um índice INVALID: DROP INDEX CONCURRENTLY "idx_financial_transactions_cobranca"
-- e rodar de novo. Conferir pg_index.indisvalid = true.
CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS "idx_financial_transactions_cobranca" ON "ampmais_financial_transactions" ("cobranca_id") WHERE "cobranca_id" IS NOT NULL;
