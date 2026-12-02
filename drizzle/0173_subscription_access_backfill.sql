-- Dados das concessões e da cobrança manual, depois da 0172. Aplicar com scripts/apply-sql-migration.ts
-- depois do deploy (ou junto da 0172: as colunas já existem). Idempotente.
SET LOCAL lock_timeout = '5s';

-- Supermercado Ipiranga: cancelou no Stripe e ganhou acesso até o fim de 2026. Em 02/12/2026 isso foi
-- feito à mão gravando assinatura_periodo_pago_fim, o que a fazia parecer pagante. Vira cortesia, e a
-- data fictícia de período pago sai (só se ainda for a que foi gravada à mão).
UPDATE "ampmais_organizations"
SET
    "assinatura_cortesia_fim" = '2027-01-01 02:59:59.999',
    "assinatura_concessao_motivo" = 'Cancelou a assinatura em 12/2026; acesso mantido até o fim do ano como brinde.',
    "assinatura_concessao_data" = now(),
    "assinatura_periodo_pago_fim" = CASE
        WHEN "assinatura_periodo_pago_fim" = '2027-01-01 02:59:59.999' THEN NULL
        ELSE "assinatura_periodo_pago_fim"
    END
WHERE "id" = '12204136-080b-4e4d-92bb-668c48bf0cb7';

-- Famoso Pão (as duas lojas): cobradas por boleto enviado pela equipe. Os boletos pagos precisam ser
-- lançados no admin (ACESSO E COBRANÇA → Registrar pagamento): sem eles, o acesso segue a regra do
-- teste e da carência dele.
UPDATE "ampmais_organizations"
SET "assinatura_cobranca" = 'MANUAL'
WHERE "id" IN ('f58738c0-68f5-4fbd-9ee4-ba80d94f3008', '3b2354f9-3a6d-4373-a6a1-406199365083');
