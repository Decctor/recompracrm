-- Política de autonomia operacional configurável por conexão MCP de organização (CONTA_SERVICO).
-- Conexões existentes permanecem com politica_autonomia = NULL (supervisionadas por padrão).
-- Conexões e códigos OAuth de plataforma (organizacao_id IS NULL) nunca podem persistir política
-- de autonomia, garantindo ausência de autorização cruzada entre organizações também no banco.
-- Aplicar com: npx tsx ./scripts/apply-sql-migration.ts drizzle/0187_mcp_agent_autonomy_policy.sql
-- Idempotente.

SET LOCAL lock_timeout = '5s';

ALTER TABLE "ampmais_access_principals"
	ADD COLUMN IF NOT EXISTS "politica_autonomia" jsonb;

ALTER TABLE "ampmais_access_oauth_authorization_codes"
	ADD COLUMN IF NOT EXISTS "politica_autonomia" jsonb;

DO $$ BEGIN
	IF NOT EXISTS (
		SELECT 1
		FROM pg_constraint
		WHERE conname = 'chk_access_principals_politica_autonomia_org'
			AND conrelid = 'ampmais_access_principals'::regclass
	) THEN
		ALTER TABLE "ampmais_access_principals"
			ADD CONSTRAINT "chk_access_principals_politica_autonomia_org"
			CHECK (("organizacao_id" IS NOT NULL AND "tipo" = 'CONTA_SERVICO') OR "politica_autonomia" IS NULL);
	END IF;

	IF NOT EXISTS (
		SELECT 1
		FROM pg_constraint
		WHERE conname = 'chk_access_oauth_codes_politica_autonomia_org'
			AND conrelid = 'ampmais_access_oauth_authorization_codes'::regclass
	) THEN
		ALTER TABLE "ampmais_access_oauth_authorization_codes"
			ADD CONSTRAINT "chk_access_oauth_codes_politica_autonomia_org"
			CHECK ("organizacao_id" IS NOT NULL OR "politica_autonomia" IS NULL);
	END IF;
END $$;
