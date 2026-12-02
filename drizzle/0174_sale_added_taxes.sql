-- ICMS-ST cobrado junto com a venda (NF-e com ST na revenda) e regra tributária por destinação.
--   * ampmais_fiscal_tax_group_rules.destinacao: regra que só vale no consumo final ou na revenda
--     (ex.: indústria do Simples com 102 no consumo e 202/5401 com ST na revenda — Farteza).
--   * ampmais_sales.impostos_acrescidos / impostos_acrescidos_total: impostos cobrados por fora do
--     preço (lib/sales/amount-due.ts). Fora de valor_total, que segue sendo o valor comercial.
-- Aplicar com scripts/apply-sql-migration.ts (uma transação), ANTES do deploy do código: vendas são
-- lidas com a linha inteira em vários caminhos e quebram se as colunas não existirem.
-- ADD COLUMN sem default ou com default constante é só metadado (PG 11+): o ACCESS EXCLUSIVE em
-- ampmais_sales dura só a transação, sem reescrever a tabela. Idempotente.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "ampmais_fiscal_tax_group_rules"
    ADD COLUMN IF NOT EXISTS "destinacao" "fiscal_sale_destination";

ALTER TABLE "ampmais_sales"
    ADD COLUMN IF NOT EXISTS "impostos_acrescidos" jsonb,
    ADD COLUMN IF NOT EXISTS "impostos_acrescidos_total" double precision DEFAULT 0 NOT NULL;
