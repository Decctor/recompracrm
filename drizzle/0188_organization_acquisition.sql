-- Primeiro toque (UTM, click IDs, referenciador, página de entrada) de quem criou a organização.
-- Lido do cookie `recompra_aquisicao` na criação self-serve (POST /api/organizations) e enviado
-- ao Control como campos personalizados. Organizações existentes ficam com NULL.
-- Aplicar com: npx tsx ./scripts/apply-sql-migration.ts drizzle/0188_organization_acquisition.sql
-- Idempotente.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "ampmais_organizations"
	ADD COLUMN IF NOT EXISTS "aquisicao" jsonb;
