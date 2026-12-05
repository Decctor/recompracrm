-- Assunto dos blocos de conhecimento do agente e das conversas que ele passa para a equipe, no
-- mesmo catálogo (`AiKnowledgeSubjectEnum`, só no Zod: varchar para o catálogo crescer sem
-- migração). O Jev classifica o bloco ao salvar e a conversa na transferência; a página do agente
-- compara os dois para sugerir o que falta ele saber.
-- Aplicar com scripts/apply-sql-migration.ts ANTES do deploy do código: o PUT do agente e a
-- transferência gravam essas colunas. Blocos existentes ficam null e são classificados no próximo
-- save do agente.
-- ADD COLUMN sem default é só metadado. Idempotente.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "ampmais_ai_agent_knowledge"
    ADD COLUMN IF NOT EXISTS "assunto" varchar(64),
    ADD COLUMN IF NOT EXISTS "assunto_origem" varchar(16);

ALTER TABLE "ampmais_chat_assignments"
    ADD COLUMN IF NOT EXISTS "assunto" varchar(64),
    ADD COLUMN IF NOT EXISTS "faltou_informacao" boolean;
