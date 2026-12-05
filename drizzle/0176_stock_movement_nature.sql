-- Natureza, data e grupo das movimentações de estoque (fluxo "Nova movimentação").
--   * natureza: o evento que explica a variação do saldo (VENDA, USO_CONSUMO, PERDA, COMPRA...). O
--     `tipo` continua existindo e é derivado dela; AJUSTE fica sem natureza.
--   * perda_motivo: submotivo da natureza PERDA (vencimento, avaria, temperatura, extravio, outro).
--   * grupo_id: itens lançados juntos numa mesma movimentação manual.
--   * data_movimentacao: quando o evento aconteceu (lançamento retroativo). Relatórios passam a ler
--     esta data; a ordem do livro-razão segue data_insercao.
-- Backfill: natureza inferida do tipo e dos vínculos (mesma regra de lib/stock/movement-natures.ts)
-- e data_movimentacao = data_insercao.
-- Aplicar com scripts/apply-sql-migration.ts (uma transação) ANTES do deploy do código: as
-- movimentações são inseridas com as colunas novas. Depois, aplicar a 0177 (índices, sem transação).
-- O UPDATE reescreve todas as linhas da tabela: rodar fora do horário de pico. Idempotente.
SET LOCAL lock_timeout = '5s';

DO $$ BEGIN
    CREATE TYPE "public"."stock_movement_nature" AS ENUM (
        'COMPRA', 'BONIFICACAO', 'PRODUCAO', 'DEVOLUCAO_CLIENTE',
        'VENDA', 'USO_CONSUMO', 'CORTESIA', 'INSUMO_PRODUCAO', 'PERDA', 'DEVOLUCAO_FORNECEDOR'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "public"."stock_loss_reason" AS ENUM ('VENCIMENTO', 'AVARIA', 'TEMPERATURA', 'EXTRAVIO', 'OUTRO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "ampmais_product_stock_transactions"
    ADD COLUMN IF NOT EXISTS "natureza" "stock_movement_nature",
    ADD COLUMN IF NOT EXISTS "perda_motivo" "stock_loss_reason",
    ADD COLUMN IF NOT EXISTS "grupo_id" varchar(255),
    ADD COLUMN IF NOT EXISTS "data_movimentacao" timestamp;

UPDATE "ampmais_product_stock_transactions"
SET
    "data_movimentacao" = coalesce("data_movimentacao", "data_insercao"),
    "natureza" = coalesce("natureza", CASE
        WHEN "tipo" = 'DESCARTE' THEN 'PERDA'
        WHEN "tipo" = 'ENTRADA_PRODUCAO' THEN 'PRODUCAO'
        WHEN "tipo" = 'SAIDA_PRODUCAO' THEN 'INSUMO_PRODUCAO'
        WHEN "tipo" = 'ENTRADA_AQUISICAO' THEN 'COMPRA'
        WHEN "tipo" = 'ENTRADA_DEVOLUCAO' THEN 'DEVOLUCAO_CLIENTE'
        WHEN "tipo" = 'SAIDA' AND "compra_id" IS NOT NULL THEN 'DEVOLUCAO_FORNECEDOR'
        WHEN "tipo" = 'SAIDA' AND "venda_id" IS NOT NULL THEN 'VENDA'
        WHEN "tipo" = 'SAIDA' AND "origem" = 'MANUAL' THEN 'USO_CONSUMO'
        ELSE NULL
    END::"stock_movement_nature")
WHERE "data_movimentacao" IS NULL OR "natureza" IS NULL;

ALTER TABLE "ampmais_product_stock_transactions"
    ALTER COLUMN "data_movimentacao" SET DEFAULT now(),
    ALTER COLUMN "data_movimentacao" SET NOT NULL;
