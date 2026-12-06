-- apply-sql-migration: no-transaction
-- Índices parciais em FKs esparsas que não tinham índice.
--
-- Ao apagar uma linha da tabela mãe, o Postgres procura as filhas pela coluna da FK. Sem índice,
-- é uma varredura da tabela filha inteira (de todas as organizações) por linha apagada: apagar uma
-- variante lia 1,1 milhão de itens de venda; apagar um endereço de cliente, 548 mil vendas. Na
-- exclusão de uma organização grande, isso somava ~1 bilhão de linhas lidas.
--
-- Parciais (WHERE col IS NOT NULL) porque as colunas são quase sempre nulas (0–26% preenchidas
-- em 2026-12-05): a linha que não preenche a coluna não toca o índice, então inserts e updates de
-- sales/sale_items não pagam por ele, e o índice fica pequeno. A busca da FK (`col = $1`) usa o
-- índice parcial, porque `=` implica IS NOT NULL.
--
-- CONCURRENTLY para não travar escrita. Rodar fora do pico. Idempotente. Se um statement cair no
-- meio, o índice fica INVALID (e continua custando escrita): confira com
--   select indexrelid::regclass from pg_index where not indisvalid;
-- e rode `DROP INDEX CONCURRENTLY <nome>;` antes de aplicar de novo.

-- sale_items: 1,1 mi linhas, 0,2% com variante.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_sale_items_produto_variante_id"
    ON "ampmais_sale_items" ("produto_variante_id") WHERE "produto_variante_id" IS NOT NULL;
--> statement-breakpoint

-- sales: 548 mil linhas.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_sales_entrega_localizacao_id"
    ON "ampmais_sales" ("entrega_localizacao_id") WHERE "entrega_localizacao_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_sales_atribuicao_campanha_principal_id"
    ON "ampmais_sales" ("atribuicao_campanha_principal_id") WHERE "atribuicao_campanha_principal_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_sales_operador_vendedor_id"
    ON "ampmais_sales" ("operador_vendedor_id") WHERE "operador_vendedor_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_sales_parceiro_id"
    ON "ampmais_sales" ("parceiro_id") WHERE "parceiro_id" IS NOT NULL;
--> statement-breakpoint

-- product_client_references: 700 mil linhas reconstruídas pelo cron, 0,1% com variante.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_product_client_references_produto_variante_id"
    ON "ampmais_product_client_references" ("produto_variante_id") WHERE "produto_variante_id" IS NOT NULL;
--> statement-breakpoint

-- chat_messages: 255 mil linhas.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_chat_messages_whatsapp_template_id"
    ON "ampmais_chat_messages" ("whatsapp_template_id") WHERE "whatsapp_template_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_chat_messages_servico_id"
    ON "ampmais_chat_messages" ("servico_id") WHERE "servico_id" IS NOT NULL;
--> statement-breakpoint

-- cashback_program_transactions: 148 mil linhas.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_cashback_program_transactions_campanha_id"
    ON "ampmais_cashback_program_transactions" ("campanha_id") WHERE "campanha_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_cashback_program_transactions_operador_vendedor_id"
    ON "ampmais_cashback_program_transactions" ("operador_vendedor_id") WHERE "operador_vendedor_id" IS NOT NULL;
--> statement-breakpoint

-- Tabelas menores.
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_sale_item_modifiers_produto_variante_id"
    ON "ampmais_sale_item_modifiers" ("produto_variante_id") WHERE "produto_variante_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_interactions_vendedor_id"
    ON "ampmais_interactions" ("vendedor_id") WHERE "vendedor_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_products_fornecedor_principal_id"
    ON "ampmais_products" ("fornecedor_principal_id") WHERE "fornecedor_principal_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_access_events_credencial_id"
    ON "ampmais_access_events" ("credencial_id") WHERE "credencial_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_print_jobs_estacao_preparo_id"
    ON "ampmais_print_jobs" ("estacao_preparo_id") WHERE "estacao_preparo_id" IS NOT NULL;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_fiscal_outbound_documents_compra_id"
    ON "ampmais_fiscal_outbound_documents" ("compra_id") WHERE "compra_id" IS NOT NULL;
