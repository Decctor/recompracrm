-- Cobranças remotas, parte 2 de 3. Depois da 0164, em transação própria (apply-sql-migration.ts).
-- VALIDATE varre ampmais_financial_transactions com SHARE UPDATE EXCLUSIVE: leituras e escritas
-- seguem. Precisa ser outra transação: na mesma do ADD CONSTRAINT a varredura rodaria sob o
-- ACCESS EXCLUSIVE que o ADD CONSTRAINT ainda segura. A coluna é toda nula; validar de novo é no-op.
SET LOCAL lock_timeout = '5s';
ALTER TABLE "ampmais_financial_transactions" VALIDATE CONSTRAINT "fk_financial_transactions_cobranca";
ALTER TABLE "ampmais_financial_transactions" VALIDATE CONSTRAINT "chk_financial_transactions_executor_exclusivo";
