-- Fecha a leitura pública das 7 tabelas que o Realtime escuta (conversas e solicitações do POI).
--
-- Até aqui elas ficaram de fora do lockdown `rls_phase1_lockdown_anon` porque o navegador assina
-- `postgres_changes` com a chave pública (anon): sem RLS e com SELECT para anon, qualquer pessoa
-- com essa chave lia ~259 mil mensagens pelo PostgREST.
--
-- Depois desta migration:
-- - anon não tem SELECT nessas tabelas (nem PostgREST, nem Realtime);
-- - o Realtime do app entra com o token de `GET /api/realtime/token` (role `authenticated`,
--   assinado com o JWT secret do projeto), que carrega `organizacao_id` e `atendimentos`;
-- - as policies abaixo liberam só as linhas da organização do token, e as de conversa só quando
--   `atendimentos` é true (recurso do Hub + atendimentos.visualizar, o mesmo de `assertChatAccess`).
--
-- O servidor (Drizzle, role postgres, dona das tabelas) não é afetado: dono ignora RLS sem FORCE.
-- Supabase Auth não é usado pelo app, mas um JWT do GoTrue não traz `organizacao_id` no topo
-- (user_metadata fica aninhado), então não passa nas policies.
--
-- ORDEM: configurar SUPABASE_JWT_SECRET na Vercel e publicar o código ANTES desta migration. Sem
-- o token, os canais ficam mudos e as telas caem no polling de contingência.
-- Aplicar com scripts/apply-sql-migration.ts. Idempotente.
SET LOCAL lock_timeout = '5s';

-- 1. RLS ligada.
ALTER TABLE "ampmais_chats" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ampmais_chat_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ampmais_chat_services" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ampmais_chat_assignments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ampmais_ai_agent_runs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ampmais_ai_agent_follow_ups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ampmais_poi_transaction_requests" ENABLE ROW LEVEL SECURITY;

-- 2. anon sai; authenticated fica só com SELECT (o phase1 já tirou escrita de ambos).
REVOKE ALL ON
    "ampmais_chats", "ampmais_chat_messages", "ampmais_chat_services", "ampmais_chat_assignments",
    "ampmais_ai_agent_runs", "ampmais_ai_agent_follow_ups", "ampmais_poi_transaction_requests"
FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON
    "ampmais_chats", "ampmais_chat_messages", "ampmais_chat_services", "ampmais_chat_assignments",
    "ampmais_ai_agent_runs", "ampmais_ai_agent_follow_ups", "ampmais_poi_transaction_requests"
FROM authenticated;
GRANT SELECT ON
    "ampmais_chats", "ampmais_chat_messages", "ampmais_chat_services", "ampmais_chat_assignments",
    "ampmais_ai_agent_runs", "ampmais_ai_agent_follow_ups", "ampmais_poi_transaction_requests"
TO authenticated;

-- 3. Policies de leitura. `(select auth.jwt())` é avaliado uma vez por consulta, não por linha.
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'ampmais_chats', 'ampmais_chat_messages', 'ampmais_chat_services', 'ampmais_chat_assignments',
        'ampmais_ai_agent_runs', 'ampmais_ai_agent_follow_ups'
    ] LOOP
        EXECUTE format('DROP POLICY IF EXISTS realtime_atendimentos_da_organizacao ON public.%I', t);
        EXECUTE format(
            'CREATE POLICY realtime_atendimentos_da_organizacao ON public.%I FOR SELECT TO authenticated '
            'USING (organizacao_id = (select auth.jwt() ->> ''organizacao_id'') '
            'AND coalesce((select auth.jwt() ->> ''atendimentos''), ''false'') = ''true'')',
            t
        );
    END LOOP;
END $$;

DROP POLICY IF EXISTS realtime_solicitacoes_da_organizacao ON "ampmais_poi_transaction_requests";
CREATE POLICY realtime_solicitacoes_da_organizacao ON "ampmais_poi_transaction_requests" FOR SELECT TO authenticated
    USING (organizacao_id = (select auth.jwt() ->> 'organizacao_id'));
