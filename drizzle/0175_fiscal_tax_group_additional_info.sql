-- Texto das informações complementares (infCpl) por grupo tributário e por regra.
--   Ex.: Farteza — "Base de cálculo do ICMS-ST reduzida em 33,33% conforme item 49, Parte 6,
--   Anexo II do RICMS/MG" só nas vendas que caem na regra de revenda com ST.
-- Aplicar com scripts/apply-sql-migration.ts ANTES do deploy do código: os grupos são lidos com a
-- linha inteira (with: { regras: true }) na emissão e quebram se a coluna não existir.
-- ADD COLUMN sem default é só metadado. Idempotente.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "ampmais_fiscal_tax_groups"
    ADD COLUMN IF NOT EXISTS "informacoes_complementares" text;

ALTER TABLE "ampmais_fiscal_tax_group_rules"
    ADD COLUMN IF NOT EXISTS "informacoes_complementares" text;
