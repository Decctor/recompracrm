-- apply-sql-migration: no-transaction
-- Índices da 0176: períodos por data_movimentacao e agrupamento por grupo_id no extrato.
-- CONCURRENTLY para não travar as baixas de venda. Aplicar depois da 0176. Idempotente.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_product_stock_transactions_org_data_movimentacao"
    ON "ampmais_product_stock_transactions" ("organizacao_id", "data_movimentacao");
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_product_stock_transactions_grupo_id"
    ON "ampmais_product_stock_transactions" ("grupo_id");
