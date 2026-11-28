# Cobranças remotas — fase 0

Plano: `docs/dev-planning/payment-charges-integrations-plan.md`.

Esta fundação separa a cobrança durável (`payment_charges`, com token público estável) de cada
registro no provedor (`payment_charge_orders`). `payment_charge_events` é auditoria append-only;
as duas primeiras tabelas são as projeções autoritativas. O terminal continua em `payment_attempts`.

## Contratos disponíveis

- `schemas/payment-charges.ts`: pagador, split, artefatos, observação sanitizada e segredo cifrado.
- `state-machine.ts`: transições puras, conjuntos de estados vivos e resolução de observações.
- `providers/types.ts`: contrato do adaptador; o registro em `providers/index.ts` ainda lança
  “não implementado”. Não existe cliente HTTP, rota, cron, tela ou checkout remoto nesta fase.
- `../finances/settle-sale-pending-transaction.ts`: trava e efetiva a pendência no mesmo commit do
  consumo do executor. `SaleSettlementError` é neutro; o terminal o traduz para os códigos existentes.
- `../finances/run-sale-settlement-effects.ts`: cashback e fiscal após commit, independentes e sem
  propagar falhas. Os efeitos continuam sujeitos às políticas e à idempotência dos serviços atuais.
- `../integrations/secrets.ts`: AES-256-GCM, nonce aleatório de 12 bytes, tag de 16 bytes e AAD
  `integration-secret:v1`; `cifra` é base64 de nonce + tag + texto cifrado. Nunca importar no cliente.

## Invariantes e integração das próximas fases

1. Uma pendência tem um único executor. Índices parciais limitam uma cobrança viva por transação e
   um registro ativo por cobrança. A transação financeira tem índices únicos de executor e CHECK
   de exclusividade entre tentativa e cobrança.
2. Criadores e trocas de executor devem travar a transação financeira e verificar o outro executor
   antes de criar. Criar registro exige travar a cobrança antes de consultar/inserir seu registro
   ativo; isso serializa com o cancelamento da venda. Nenhuma chamada HTTP ocorre dentro do lock.
3. Criadores de cobrança avulsa devem também serializar com a venda: reler seu status confirmado e
   seus vínculos antes de criar. Edição e cancelamento usam a venda confirmada e suas pendências;
   não criar cobranças para transações removidas ou vendas canceladas.
4. Uma observação vem de consulta autenticada ao provedor, nunca diretamente de webhook. Use
   `PaymentChargeObservationSchema.parse` antes de persistir (allowlist, datas ISO no JSONB).
5. `repeatedPayment` só é verdadeiro quando o mesmo registro já tem o mesmo pagamento persistido.
   Pagamento em outro registro de cobrança paga/consumida/cancelada/expirada é conflito com
   `pagamentoExcedente: true`: gravar `PAGAMENTO_EXCEDENTE`, alertar e decidir a devolução;
   nunca consumir automaticamente. Evidência divergente leva a `INCERTA` e exige conciliação.
6. Recusa e expiração de um registro não fecham a cobrança. Expiração da cobrança depende de sua
   própria `dataExpiracao`. Uma cobrança sem prazo pode receber novo registro no mesmo link.
7. `ABERTA`, `PAGA`, `INCERTA` bloqueiam edição e efetivação manual. Cancelamento só encerra
   `ABERTA` sem registro ativo. Nesta fase, `CONSUMIDA` também bloqueia cancelamento: o fluxo antigo
   apenas marcaria estorno sem devolver dinheiro. A fase 1 precisa implementar a devolução.
8. A perna remota não recebe `sessaoVendaId`. Código do caixa continua consultando apenas tentativas
   de terminal; cobranças não entram na conferência nem bloqueiam o fechamento.
9. Segredos cifrados e hash do webhook são removidos das respostas por `maskIntegrationConfig`.
   As integrações novas não são fontes de dados. `pagamentoProvedor` fica congelado; os fluxos locais
   instanciam `LocalPaymentProvider` diretamente.
10. `AGUARDANDO_PAGAMENTO` existe no enum, fora de `ACTIVE_ATTENDANCE_STATUSES`, sem novas transições
    operacionais. Retenção e liberação de pedidos da loja entram na fase 2.

Conta de repasse: `FIRST_PARTY_ACCOUNT_KEYS.PAGARME(integracaoId)` e
`ensureFirstPartyFinancialAccount(tx, { organizationId, key, alias })`. O apelido monta
“Pagar.me — <apelido>”. `taxasCobranca` resolve e provisiona contas do seed para organizações antigas.

## Deploy (não executado nesta implementação)

1. Provisionar `INTEGRATION_SECRETS_KEY` em cada ambiente: exatamente 32 bytes aleatórios em base64.
   Gerar e armazenar no gerenciador de segredos. Preservar a chave enquanto houver dados cifrados;
   rotação exige decifrar e recifrar os registros. Nenhuma credencial existente foi migrada.
2. Revisar e aplicar `drizzle/0164_payment_charges.sql` por conexão administrativa com **autocommit**.
   Não usar `scripts/apply-sql-migration.ts`, que envolve o arquivo inteiro em uma transação.
   Os `ALTER TYPE ... ADD VALUE` precisam estar commitados antes de referências aos novos valores.
   Arquivo reexecutável com `IF NOT EXISTS`; não exige backfill de vendas.
3. Publicar o código após as tabelas/coluna existirem. Validar terminal e operações financeiras
   existentes antes de habilitar qualquer criação de cobrança na fase 1.

Não existe `.env.example` neste checkout; `.env` não foi alterado. Nenhum comando de banco ou chamada
a provedor foi executado. Testes locais: `npm run test:payment-attempts` e
`npm run test:payment-charges` (este usa `react-server` para testar o módulo `server-only`).

Fases seguintes: Pagar.me/PDV e orquestração de consumo (1), checkout da loja (2), Bradesco/mTLS (3),
repasses e contestação (4). Validar as dúvidas de homologação do plano antes de implementar cada
adaptador. Testes reais de concorrência e migração exigem banco isolado; não usar o `.env` de produção.
