# Cobranças remotas — Pagar.me, Stripe Connect, Asaas e boleto híbrido Bradesco

Plano: `docs/dev-planning/payment-charges-integrations-plan.md`.

Esta fundação separa a cobrança durável (`payment_charges`, com token público estável) de cada
registro no provedor (`payment_charge_orders`). `payment_charge_events` é auditoria append-only;
as duas primeiras tabelas são as projeções autoritativas. O terminal continua em `payment_attempts`.

## Contratos disponíveis

- `schemas/payment-charges.ts`: pagador, split, artefatos, observação sanitizada e segredo cifrado.
- `state-machine.ts`: transições puras, conjuntos de estados vivos e resolução de observações.
- `providers/types.ts`: contrato do adaptador; `providers/pagarme.ts` implementa checkout,
  consulta autenticada, cancelamento, estorno e recebíveis. `providers/bradesco.ts` implementa o
  boleto híbrido descrito na seção da fase 3 abaixo.
- `../finances/settle-sale-pending-transaction.ts`: trava e efetiva a pendência no mesmo commit do
  consumo do executor. `SaleSettlementError` é neutro; o terminal o traduz para os códigos existentes.
- `../finances/run-sale-settlement-effects.ts`: cashback e fiscal após commit, independentes e sem
  propagar falhas. Os efeitos continuam sujeitos às políticas e à idempotência dos serviços atuais.
- `../integrations/secrets.ts`: AES-256-GCM, nonce aleatório de 12 bytes, tag de 16 bytes e AAD
  `integration-secret:v1`; `cifra` é base64 de nonce + tag + texto cifrado. Nunca importar no cliente.
- `tokens.ts`: token determinístico `base64url(HMAC-SHA256(chave, "payment-charge-link:v1:" + cobrancaId))`.
  A chave de assinatura tem 32 bytes derivados de `INTEGRATION_SECRETS_KEY` com HKDF-SHA256,
  salt vazio e info `payment-charge-link-key:v1`, separado do uso da chave em AES. O ID é gerado
  antes do insert; o banco continua guardando somente `SHA-256(token)` e a consulta pública usa
  esse hash, com verificação em tempo constante. `getPaymentChargeToken` e
  `buildPaymentChargePublicUrl` são exclusivos do servidor; a URL absoluta usa `NEXT_PUBLIC_APP_URL`.
  Confirmação do PDV, geração avulsa e consulta autenticada da venda retornam `urlPublica`;
  membros com acesso à venda podem copiar/reenviar em qualquer navegador. O registro no provedor
  deriva o retorno da cobrança também quando retomado pelo cron, sem depender de estado do navegador.

**Aviso operacional:** trocar `INTEGRATION_SECRETS_KEY` invalida todos os links existentes e torna
os segredos cifrados com a chave anterior ilegíveis. Rotação exige preservar a chave anterior,
decifrar/recifrar os segredos e planejar a atualização dos hashes e o reenvio dos links.
A consulta pública também confere a derivação com a chave atual, recusando tokens da chave anterior.
Cobranças criadas pela implementação anterior com token aleatório devem ser encerradas e recriadas
antes de compartilhar links com esta versão; não há migração automática nem alteração de schema.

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
7. `ABERTA`, `PAGA`, `INCERTA` bloqueiam edição e efetivação manual. O cancelamento fecha o acesso
   público e confirma o cancelamento externo **antes** da transação da venda. Se observar pagamento,
   consome e interrompe o cancelamento. Para `CONSUMIDA`, o cancelamento da venda grava uma solicitação
   durável de estorno; só a consulta que confirmar `ESTORNADO` lança a saída na conta de repasse.
   Provedor sem estorno integrado exige declaração e lançamento da devolução manual na mesma
   transação do cancelamento, como descrito na fase 3.
8. A perna remota não recebe `sessaoVendaId`. Código do caixa continua consultando apenas tentativas
   de terminal; cobranças não entram na conferência nem bloqueiam o fechamento.
9. Segredos cifrados e hash do webhook são removidos das respostas por `maskIntegrationConfig`.
   As integrações novas não são fontes de dados. `pagamentoProvedor` fica congelado; os fluxos locais
   instanciam `LocalPaymentProvider` diretamente.
10. `AGUARDANDO_PAGAMENTO` fica fora de `ACTIVE_ATTENDANCE_STATUSES` e das transições manuais.
    Na fase 2, somente consumo libera o pedido e cancelamento comercial encerra a retenção.

Conta de repasse: `FIRST_PARTY_ACCOUNT_KEYS.PAGARME(integracaoId)` e
`ensureFirstPartyFinancialAccount(tx, { organizationId, key, alias })`. O apelido monta
“Pagar.me — <apelido>”. `taxasCobranca` resolve e provisiona contas do seed para organizações antigas.

## Liberação: desligado por padrão

`lib/payment-charges/release.ts` é a trava enquanto a homologação dos provedores está pendente.
Sem `PAYMENT_CHARGES_ORGANIZATIONS`, nenhuma organização conecta Pagar.me, Bradesco, Stripe ou Asaas, gera
cobrança, nem liga o checkout online da loja; as telas escondem os recursos
(`usePaymentChargesAvailability`, `GET /api/payment-charges/availability`). Ids separados por vírgula
liberam só essas organizações (homologação em produção); `*` libera todas. Cobranças já criadas
continuam sincronizadas pelo cron. Ao liberar para todos, remover a trava.

## Deploy

1. Provisionar `INTEGRATION_SECRETS_KEY` em cada ambiente: exatamente 32 bytes aleatórios em base64.
   Gerar e armazenar no gerenciador de segredos. Preservar a chave enquanto houver dados cifrados;
   rotação exige decifrar e recifrar os registros. Nenhuma credencial existente foi migrada.
2. Migração: **aplicada em produção em 2026-11-28 (17h BRT)** com `scripts/apply-sql-migration.ts`,
   em três arquivos e nesta ordem: `0164_payment_charges.sql` (uma transação, `SET LOCAL
   lock_timeout = 5s`, FK e CHECK `NOT VALID`), `0165_payment_charges_validate.sql` (`VALIDATE` em
   transação própria, `SHARE UPDATE EXCLUSIVE`) e `0166_payment_charges_transaction_index.sql`
   (`CREATE UNIQUE INDEX CONCURRENTLY`; o marcador `-- apply-sql-migration: no-transaction` faz o
   script rodar em autocommit). Conferido: colunas e tipos iguais ao Drizzle, constraints
   `convalidated`, índice `indisvalid`. Os arquivos são idempotentes para outros ambientes.
3. Publicar o código após as tabelas/coluna existirem. Validar terminal e operações financeiras
   existentes antes de habilitar qualquer criação de cobrança na fase 1.

Não existe `.env.example` neste checkout; `.env` não foi alterado. Nenhum comando de banco ou chamada
a provedor foi executado. Testes locais: `npm run test:payment-attempts` e
`npm run test:payment-charges` (este usa `react-server` para testar o módulo `server-only`).

## O que a fase 1 adiciona

- `create.ts`: cria a cobrança na transação da confirmação ou de uma geração avulsa; trava venda,
  transação financeira e integração; valida o outro executor, conta e métodos. A transação remota é
  única, pendente, na conta clearing e sem sessão de caixa. Snapshot do cliente quando disponível.
- `register.ts`: cria um registro ativo sob lock da cobrança; a chamada HTTP acontece depois do
  commit. A chave de idempotência externa é `payment-charge-order:<registroId>`. Reconsulta pelo
  `numeroProvedor` após resposta perdida e mantém o registro pendente com backoff em erro transitório.
  Recusa definitiva de dados (HTTP 400/422) vira `FALHOU`, permitindo corrigir e tentar outra emissão.
- `observe.ts` e `consume.ts`: allowlist, máquina de estados, CAS e eventos; efetivação pelo núcleo
  compartilhado; cashback e fiscal após commit. `paid-order.ts` encontra o registro que moveu
  `ABERTA -> PAGA`: consumo, taxas e estorno usam **somente esse registro**, nunca um excedente.
- `cancel.ts` e `refund.ts`: cancelamento antes do financeiro, troca explícita para recebimento
  manual e solicitação durável de devolução após cancelamento da venda. Provedores sem capacidade de
  estorno usam o caminho de devolução manual da fase 3. Falha após cancelamento externo é
  recuperável na nova tentativa.
- `fees.ts`: recebíveis paginados por cursor, taxa agregada com chave
  `taxas-cobranca:<cobrancaId>`, saída efetivada no clearing, disponibilidade pelo último recebível.
  Resultado vazio significa “ainda não disponível”, nunca taxa zero. `valorTaxaPlataforma` fica nulo.
- `worker.ts`: lotes limitados, lease de 5 minutos e `FOR UPDATE SKIP LOCKED`; registro com backoff,
  consulta de segurança, expiração, consumo pendente, taxas e estornos. Registros concluídos com
  taxas apuradas saem da fila. A lista de integrações habilitadas fica no registry.
- Conexão em Integrações, perna “Enviar link” no PDV, compartilhamento/QR após confirmação e bloco
  de cobrança no detalhe de atendimento. A tela administrativa atual passa a ter abas por executor.
- `/pagamento/[token]` e `/api/payment-charges/public/[token]`: sem sessão, token SHA-256, dados
  públicos mínimos, formulário de pagador com CPF validado, checkout lazy e renovação do registro
  vencido mantendo o link da cobrança. A página usa layout de uma coluna, adequado a 400px.
- `/api/integrations/pagarme/webhook/[integrationId]/[segredo]`: segredo comparado em tempo constante,
  conta conferida, payload bruto somente em `external_events`, processamento em `waitUntil` e consulta
  autenticada antes de observar. Reentrega pode retomar o consumo sem efetivar outra vez.

## Runbook: “pagou mas não efetivou”

1. Abra `/admin-dashboard/payment-attempts`, aba **Links e boletos**. `PAGA` oferece **Retomar consumo**;
   o cron também retoma. Essa operação não registra nem cobra outro pedido no gateway.
2. Se continuar `PAGA`, confira nos logs o erro do consumo e os vínculos/valor/método da transação
   pendente. Não use efetivação manual para contornar a cobrança e não peça outro pagamento.
3. `INCERTA`: concilie no portal do provedor e no financeiro antes de qualquer nova cobrança.
   Não há ação automática para resolver divergência financeira.
4. Pagamento excedente: o admin e a venda mostram o alerta. Identifique o `or_...` no histórico e
   devolva o excedente pelo portal Pagar.me, com conciliação manual. Ele nunca consome a venda.
5. `PENDENTE_REGISTRO` há mais de uma hora: veja o erro do registro e a integração. O cron reutiliza
   o mesmo número/chave; não apague a linha nem crie outro pedido manualmente para “destravar”.
6. Webhook com processamento `FALHOU`: após corrigir a causa, use o replay da inbox/procedimento de
   suporte; o polling do cron é a rede de segurança. Não reinterprete o payload como prova de pagamento.
7. Venda cancelada e ordem `ESTORNO_SOLICITADO`: a devolução ainda depende da confirmação externa.
   Cron reconsulta e retoma; só `ESTORNADA` comprova o lançamento de saída. A taxa original não é
   apagada no cancelamento; eventuais devoluções de tarifa exigem conciliação. Cada consulta sem
   `ESTORNADO` conta uma tentativa (`ESTORNO_PENDENTE`); depois de `MAX_REFUND_SYNC_ATTEMPTS`, ou de
   uma recusa definitiva (pagamento divergente, provedor sem estorno), a ordem fica `ESTORNO_FALHOU`
   e o cron para. Ela aparece no admin “Cobranças” e na venda (“a devolução não foi concluída”).
   Devolva pelo portal e use “Consultar devolução de novo”: a consulta observa o estorno feito e fecha.
8. Cancelar, expirar ou conciliar **nunca registra**. Ordem `PENDENTE_REGISTRO` é resolvida por
   `adapter.lookup` (busca pelo nosso número): encontrada, é observada e cancelada no provedor;
   ausente, vira `CANCELADO` localmente com evento `REGISTRO_DESCARTADO`. Registrar só para cancelar
   criaria um título Bradesco (com tarifa) ou um pedido Pagar.me sem motivo.
9. Pagar.me `underpaid`/`overpaid` chegam como `PAGO` com o `paid_amount` recebido; a máquina de
   estados deixa a cobrança `INCERTA` (nunca consome valor divergente) e o estorno integrado recusa:
   concilie pelo portal. `chargedback` e `pending_refund` ficam em `provedorStatus` e aparecem no admin.
10. Cancelamento pedido por uma pessoa grava `CANCELAMENTO_SOLICITADO` junto com o fechamento do link.
    Se o provedor falhar, o link continua fechado (a venda mostra “Cancelamento em andamento”) e o cron
    conclui pela expiração. Com o pedido registrado, o fim é `CANCELADA`, com o autor do pedido;
    `EXPIRADA` fica só para a validade que venceu sozinha.
11. Cancelamento Pagar.me: `DELETE /charges` cancela charge pendente mas **estorna** charge paga, sem
    forma condicional. Charge `processing` não é tocada (cancelamento interrompido, cron repete). Se uma
    charge vista pendente termina `refunded`, o cliente pagou no intervalo e já recebeu de volta: a
    ordem fecha `CANCELADO` com `provedorStatus = estornado_no_cancelamento`, aviso no admin por 30 dias.
12. Taxas: recebível vazio nunca vira taxa zero. A consulta se repete a cada ¼ da idade do pagamento
    (5 min a 6 h) e para após 7 dias com `TAXAS_INDISPONIVEIS`, listado no admin para cobrança consumida.
13. Pedido da loja pago com a venda já cancelada: a cobrança vai para `INCERTA`
    (`PAGAMENTO_APOS_CANCELAMENTO`) em vez de ser retentada; devolva pelo portal.

## Deploy e homologação da fase 1

- Não há alteração de schema além da fase 0; nenhum `0165` é necessário nesta implementação.
- Manter `INTEGRATION_SECRETS_KEY`; configurar `NEXT_PUBLIC_APP_URL` canônico para o retorno do checkout.
  O cron usa o `CRON_SECRET` e a autenticação existentes. `vercel.json` registra
  `/api/cron/payment-charges` com `*/5 * * * *`. Nenhuma chave Pagar.me vai em variável pública.
- A loja fornece chave, ambiente e **ID da conta do painel**. A chave é validada por uma leitura
  autenticada de pedidos. Não há endpoint confirmado para descoberta da conta; não foi inventado
  `/accounts/me`. O ID informado é conferido contra `account.id` em cada webhook.
- Após conexão, copiar a URL exibida uma vez e cadastrar `order.paid`, `order.payment_failed`,
  `order.canceled`, `checkout.canceled`, `charge.refunded` e `chargeback.received` no painel Pagar.me.
- **Antes de habilitar em produção**, homologar checkout em `sdx-api`, unidade de `expires_in`
  (conversão isolada: checkout em minutos, Pix em segundos), filtro `orders?code=`, retenção da chave
  de idempotência e cancelamento/estorno. `PATCH /orders/{id}/closed` e `DELETE /charges/{id}` com
  `amount` são contratos candidatos isolados no cliente; não foram confirmados por chamada real.
- Os testes usam fixtures manuais e transportes/módulos injetados; não acessam rede, `.env` ou banco.
  Concorrência PostgreSQL real e QA visual/mobile ainda precisam de ambiente isolado.

## Limitações e desvios conhecidos

- Descoberta automática do ID da conta foi substituída por entrada do ID do painel (acima).
- A UI da fase 1 oferece Pix/cartão e até 12 parcelas sem juros. O backend aceita boleto com cliente,
  documento, endereço e vencimento, mas não há seletor/formulário de boleto na UI Pagar.me. A página
  pública coleta CPF; CNPJ e complemento de endereço público ficam para evolução do pagador.
- “Cancelar cobrança e editar” cancela e abre o editor existente. O editor não cria executor remoto:
  depois de salvar, gere a cobrança na pendência. Isso evita uma agenda financeira sem executor.
- O bloco de cobrança foi incorporado ao detalhe de atendimento; não foi adicionado filtro “cobrança
  em aberto” à listagem geral de vendas nem integração a todos os outros detalhes históricos.
- O saldo clearing usa os movimentos existentes e a cobrança guarda `dataDisponibilidade`; a
  decomposição “a liberar/livre” ainda não foi adicionada à listagem de contas financeiras.
- O limitador público é por processo, com memória limitada; proteção distribuída deve ser aplicada
  também na borda. Não é uma garantia global entre instâncias serverless.
- Contestações são apenas arquivadas/registradas. Repasses, estorno parcial, devolução automática de
  excedentes, reversão de tarifas e envio oficial de WhatsApp continuam fora desta etapa.

## Handoff para fases 2 e 3

- Chame `createPaymentCharge` dentro da transação da venda com `origin`, `expiresAt`, `dueDate` e
  `payer` adequados; use `urlPublica` ou `buildPaymentChargePublicUrl(cobrancaId)` para compartilhar.
  A fase 2 acrescenta retenção/liberação de atendimento e cancelamento da venda após expiração
  **da cobrança**; consulte a seção abaixo para o processamento e a retomada pelo worker.
- Reutilize `registerPaymentCharge`, `synchronizePaymentChargeOrder`, `observePaymentCharge` e
  `consumePaidPaymentCharge`. Observações precisam vir de consulta autenticada. Preserve o evento
  `ABERTA -> PAGA` com `registroId`; ele identifica o pagamento principal frente aos excedentes.
- A fase 3 registra o adaptador no registry e inclui seu tipo em `ENABLED_PAYMENT_CHARGE_INTEGRATIONS`.
  O worker já usa capacidades de taxa/estorno; janela bancária, certificado, vencimento e alerta de
  validade precisam ser adicionados por essa fase. Nenhum ramo Bradesco faz chamada nesta etapa.
- `createPaymentCharge` emite registro eager para Bradesco: a linha de outbox nasce no commit da
  venda; `synchronizeSaleBoletoOutbox` é disparado em `waitUntil` depois do commit e o cron retoma.
- O boleto híbrido mantém método `BOLETO` na transação mesmo pago via Pix, conforme o núcleo existente.
  A página pública atual é um redirecionador de checkout; renderização de boleto/QR Bradesco entra na fase 3.
- Preserve locks de venda/transação na criação e cobrança/registro na observação. Não coloque HTTP
  em transações. Não libere a efetivação manual sem encerrar o executor remoto explicitamente.

## Fase 2 — checkout online da loja

- `ShopPaymentConfigurationSchema.online` é JSONB, nullable e desabilitado por padrão para lojas
  existentes. Não há migração SQL. Métodos: Pix e cartão de crédito; validade padrão de 30 minutos.
  Configuração e checkout conferem integração Pagar.me ativa da organização e métodos suportados.
- O checkout coleta nome, CPF, e-mail e telefone e envia apenas a escolha online, nunca integração,
  valor ou validade confiados ao navegador. O servidor resolve esses dados da configuração atual.
- `shop_order_requests` preserva a idempotência e devolve a mesma URL pública em retries.
  Confirmação comercial, benefícios, financeiro pendente no clearing (sem sessão de caixa) e cobrança
  `LOJA` são commitados juntos pelo pipeline de confirmação. O pedido fica `AGUARDANDO_PAGAMENTO`;
  não há chamada ao gateway nessa transação. Pedidos de valor zero seguem sem cobrança.
- `consumePaidPaymentCharge` libera `AGUARDANDO_PAGAMENTO -> NAO_INICIADO` no mesmo commit da
  efetivação e do consumo. Somente o consumidor que efetua essa transição executa os efeitos de
  liberação, após commit e sem propagar falhas (`lib/shop/payment-lifecycle.ts`). Cupom de impressão
  usa a chave por venda existente. Ticket de preparo preserva a regra `EM_PREPARO`: será emitido
  quando o operador iniciar o preparo, sem antecipar essa etapa na liberação.
  O consumidor da loja lê apenas o vínculo imutável antes da transação e trava a venda antes
  dos locks existentes cobrança → transação financeira, serializando com o cancelamento comercial.
- Não existe envio automático de mensagem WhatsApp ou notificação própria de novo pedido no fluxo
  atual do SHOP. O link de resumo WhatsApp no acompanhamento fica oculto durante a retenção;
  a fila de recebidos e o quadro passam a enxergar o pedido somente após a liberação.
- O worker primeiro encerra a cobrança via `cancelPaymentCharge(expired: true)`, confirmando o
  cancelamento externo antes de marcar `EXPIRADA`. Depois, `cancelExpiredShopOrders` cancela a venda
  pelo serviço central, com autor nulo e motivo `Pagamento não realizado`. A busca por cobranças já
  expiradas com venda ainda retida recupera falhas entre os commits. O lock da venda no cancelamento
  impede reverter benefícios duas vezes. Pagamento observado após `EXPIRADA` mantém o estado e grava
  `PAGAMENTO_EXCEDENTE`; nunca libera nem reativa o pedido.
- A rota de status manual recusa pedidos retidos, inclusive cancelamento operacional. A aba
  “Aguardando pagamento” reutiliza o cancelamento comercial, que cancela o gateway primeiro.
  `ACTIVE_ATTENDANCE_STATUSES` continua excluindo pedidos retidos do quadro e da sidebar.
- O acompanhamento público expõe apenas status, prazo e URL da cobrança aberta, confirmação do
  pagamento consumido e motivo de expiração, sem expor pagador ou detalhes da integração.
- Verificação offline: `npm run test:shop-online-payment`, além das suítes de cobrança, terminal,
  cashback e troco. Os testes usam fixtures e mocks, sem carregar `.env`, banco ou transportes HTTP.
  Homologação visual e concorrência PostgreSQL real dependem de ambiente isolado.

## Fase 3 — Bradesco híbrido

O contrato vem do manual oficial **Cobrança com QR Code 1.0.6 (06/11/2026)** e dos OpenAPI do
produto no Bradesco Developers, conferidos campo a campo em 2026-12-03. Nenhuma chamada real ao banco
foi feita ainda: os testes usam os exemplos do manual como fixtures. Sem mudança de schema SQL —
certificado, senha cifrada, hash do webhook, documento do beneficiário e `baixarAposPagamentoPix`
vivem no JSONB da integração.

### Conexão assistida

1. Conta PJ; contrato de cobrança com indicadores **175** (registro via webservice) e **182** (QR Code);
   chave Pix **cadastrada na negociação** (o registro não envia chave: `ialiasAdsaoCta` vai vazio);
   primeiro acesso ao Net Empresa feito.
2. A empresa cria a **própria aplicação** no Bradesco Developers (assina o produto, cadastra a parte
   pública do certificado A1 e gera client ID/secret). Nunca compartilhar credencial da plataforma
   entre empresas: o certificado é o do CNPJ do beneficiário.
3. Client ID/secret, **CPF/CNPJ do titular do convênio** (vai em toda chamada), agência, conta,
   carteira e negociação de 18 dígitos no formato `AAAA` + `0000000` + `CCCCCCC`.
4. A1 `.pfx` e senha, cifrados separadamente com AES-GCM. Node HTTPS usa o PFX diretamente. A validade
   é informada pelo operador (> 60 dias); o handshake mTLS valida o certificado.
5. Conta financeira **BANCO** ativa; prazo, decurso após vencimento, juros, multa, início de encargos,
   instruções e tarifa estimada.
6. A conexão valida por token OAuth2 (`client_credentials` + mTLS em `/auth/server-mtls/v2/token`) e
   **cadastra o webhook pela API** (`tipoCadastro` I; `CBCA0226` → A). Falha no cadastro não bloqueia a
   conexão: o modal mostra o motivo e a URL, e o polling continua cobrindo os títulos.
7. Alertas de certificado em até 30 dias aparecem em Integrações e no admin de cobranças.

### Contrato com o banco

- Hosts: sandbox `openapisandbox.prebanco.com.br`, produção `openapi.bradesco.com.br`. Registro,
  consulta e baixa têm o mesmo caminho nos dois; **alteração e cadastro de webhook mudam por ambiente**
  (`BRADESCO_PATHS` em `contracts.ts`).
- Negociação: o registro leva os 18 dígitos (`cnegocCobr`, como string — passa do inteiro seguro do
  JS); consulta, baixa e alteração levam agência (4) + conta (7) = 11 dígitos (`negotiationParts`).
- Registro (`gerarBoleto`): todos os campos como string, fixos do manual (`APISERVIC`, `tipoAcesso` 2,
  banco 237, moeda 6, `cformaEmisPplta` 02, `fase` 1, `cindcdCobrMisto` S), espécie 02 (DM), datas
  `DD.MM.AAAA` no fuso de São Paulo, valor em centavos, percentuais com cinco casas. Juros vão só em
  percentual mensal (diário × 30), nunca valor e percentual juntos. Início de juros e multa =
  `max(1, diasAposVencimentoParaEncargos)` (mínimo do banco é 1; sem N+1), zero quando não há encargo.
- Consulta (`consultar`) não devolve nosso número nem txid; devolve `codStatus`, `linhaDig`,
  `dataVencto` (`DD/MM/AAAA`), `semvQrcode` e `codMensagem` (`CBTT0000` = sucesso). O txid vem do
  registro e é persistido nos artefatos; a alteração o exige no header.
- `codBarras`/`codBarras10` são o padrão de barras em EBCDIC (112 caracteres), não os 44 dígitos: o
  código de barras é sempre reconstruído da linha digitável.
- "Título inexistente" é **só** `CBTT0552` (o manual devolve em 400, o OpenAPI em 404). 404 sem esse
  código (gateway, caminho errado) é erro ambíguo e nunca libera registro.
- Situação: 13/51/61/62 = pago (51 é Pix; 13 é "pago no dia" para os dois canais, e o Pix aparece
  primeiro como 13); 57 = baixa a pedido (CANCELADO); 53 = decurso de prazo (EXPIRADO); 1–12, 14–35
  e 99 = em aberto ou sob instrução (REGISTRADO). Outras baixas (duplicidade, judicial, protestado,
  transferido...) lançam erro de conferência manual em vez de chutar um estado.
- Erros: `readBradescoErrorBody` lê todos os envelopes do manual (`codMensagem`, `causa`,
  `errorMessage`/`errors`, `listaErros`). 400/412/422 são definitivos, exceto mensagens de
  indisponibilidade (`DB2`, "tente novamente", `CBTT9100`, `CBCA0080`...).

### Operação e financeiro

- PDV oferece **Emitir boleto** só com conexão ativa. Exige cliente, documento e endereço. A transação
  permanece `BOLETO`, pendente, sem sessão de caixa, na conta bancária configurada.
- Registro usa o mesmo nosso número de até 11 dígitos em toda tentativa e **sempre consulta antes**.
  Depois de qualquer falha no envio (timeout, "título já cadastrado", recusa) consulta de novo: se o
  título existe, ele vale; só com `CBTT0552` o erro original prevalece. Não existe HTTP dentro dos locks.
- Janela 00h–03h de São Paulo impede todas as chamadas, inclusive token. Consulta a cada hora, ou 15
  minutos nos dois dias antes/depois do vencimento.
- Webhook: `POST /api/integrations/bradesco/webhook/[segredo]` (segredo de 24 bytes; a URL precisa
  caber nos 100 caracteres de `urlEnvio`). O hash SHA-256 do segredo localiza a integração. O banco
  guarda **uma URL por documento do beneficiário**, então o aviso é casado pela `negociacao` do payload
  entre as integrações Bradesco da organização. O payload só identifica o título e dispara a consulta
  autenticada; valores e datas dele nunca são usados.
- A política financeira usa o **valor nominal imutável do registro local**. A consulta traz
  `vlrPagto`/`dtPagto`, mas sem escala ou formato documentados; não são usados até a homologação.
- Tarifa configurada via `fetchFees` (`taxas-cobranca:<cobrancaId>`), SAIDA efetivada no banco.
- Alteração só persiste vencimento depois que a consulta ecoa a nova data; reemissão confirma baixa 57
  antes de criar outro registro. Cancelamento confirma baixa antes de cancelar a venda.
- Provedor sem `capabilities.estorno`: devolução declarada manualmente (ver plano).
- **Renovar certificado** atualiza só as credenciais, validando novo token antes do commit e
  preservando convênio, conta, padrões, webhook e cobranças vivas; não precisa desconectar.
- `baixarAposPagamentoPix` é **false** por padrão e sem toggle na UI. O manual diz que o Pix é
  registrado como "pago no dia" e o boleto é baixado no processamento noturno, então não deve ser
  necessário.

### Ainda depende do banco

- Primeira chamada real em sandbox: o sandbox só responde cenários fixos e não simula pagamento.
- Caminho da alteração no sandbox (manual: `/boleto/cobranca-altera/v1/alterar`; um OpenAPI do sandbox
  mostra `/alteraBoletoConsulta`). Usamos o do manual.
- Autenticação da chamada do webhook: o manual não documenta header, assinatura nem token. Em produção o
  banco exige que o **servidor que recebe o webhook** tenha certificado SSL **EV ou OV** (DV não é
  aceito) com o domínio no CN, enviado zipado a governancaapis@bradesco.com.br, e que a cadeia do
  Bradesco seja confiável. É um passo da plataforma, não da loja.
- Escala de `vlrPagto` e formato de `dtPagto`; corpo real do erro de duplicidade no registro.
- **Primeiro pagamento real deve ser um boleto de baixo valor em produção**, acompanhado pelo gerente:
  pagar via Pix (13 → 51), conferir a baixa noturna do boleto, extrato, tarifa e consumo único; repetir
  pagando pelo código de barras e com baixa/alteração.

Testes locais sem `.env`, rede ou banco: `npm run test:bradesco`, além de `npm run test:payment-charges`.

## Stripe Connect

Terceiro executor remoto, liberado pelo mesmo `PAYMENT_CHARGES_ORGANIZATIONS`. GET devolve lista
vazia e a UI oculta o cartão quando desligado; início/callback OAuth, alteração e desconexão
exigem a liberação. Webhook e cron continuam conciliando cobranças existentes mesmo sem liberação.
Não altera o billing da plataforma nem `/api/integrations/stripe/webhook`.

- Plataforma fixa **RECOMPRACRM**, `getStripeClient("RECOMPRACRM")`. Cada loja autoriza sua conta
  **Standard** por OAuth `read_write`, com state aleatório em cookie httpOnly, SameSite=Lax,
  validade de 10 minutos e vínculo com a organização atual. Callback sempre redireciona para
  `/dashboard/integrations?stripe=conectado|expirado|recusado|erro`. Tokens e chave da loja nunca
  são persistidos. Reconectar reutiliza a integração e suas configurações. Uma conta não pode ser
  vinculada a duas organizações; advisory lock serializa esse vínculo.
- Direct charges: todas as chamadas de loja usam `{ stripeAccount: contaStripeId }`. Dinheiro e
  custos ficam na conta da loja. `taxaPlataformaBps` nasce em zero; somente valores positivos
  acrescentam `payment_intent_data.application_fee_amount`. Não há edição dessa taxa na UI.
- Checkout é `mode=payment`, BRL, um item, cartão **à vista na v1**, Pix e/ou boleto habilitados na
  configuração. `client_reference_id` é nosso número, metadata contém registro/cobrança. Retorno
  de sucesso e cancelamento volta ao link público existente. Validade entre 30 minutos e 24 horas.
  Registro usa `payment-charge-order:<registroId>`; lookup pagina desde a inserção menos 5 minutos
  e nunca cria. Cartão é o único método habilitado no primeiro vínculo; a loja habilita os demais.
- Consulta expande PaymentIntent, latest_charge, refunds e balance_transaction. `amount_received`
  divergente segue como PAGO e vira INCERTA pelo núcleo. Sem expansão/valor confiável, não se
  inventa o valor nominal. Completo mas não pago continua REGISTRADO; o voucher de boleto substitui
  o link e limpa a expiração da sessão, pois o pagamento assíncrono ainda pode chegar. Estorno
  parcial/pendente e disputa continuam PAGO com aviso no admin. ESTORNADO exige charge integralmente
  estornada. Nenhuma data de pagamento é inferida da data de criação da charge.
- Cancelar sessão aberta usa expire; boleto completo/não pago solicita cancelamento do
  PaymentIntent. Ambos reconsultam, inclusive após recusa: pagamento vence a corrida. Cancelar nunca
  chama refunds. Estorno integrado aceita apenas o valor pago único e exato; parcial/divergente
  exige portal. Chave `charge-refund:<registroId>:<centavos>` e consulta de pending evitam duplicação.
- Clearing provisionada como `STRIPE:<integracaoId>`. Taxas: balance_transaction.fee mais
  application_fee_amount, com available_on como disponibilidade. Recebível ausente devolve `[]`,
  preservando o backoff e o limite de 7 dias existentes. Mudança de conta financeira exige conta
  ativa da organização e ausência de cobranças abertas. Não há tabela nova: a exclusão de organização
  já remove integrações, contas financeiras e external_events identificados pela organização.

### Configuração e deploy

**Migração 0167 aplicada em produção em 28/11/2026 (18h39 BRT):**
`drizzle/0167_stripe_connect_integration.sql` foi executada com `scripts/apply-sql-migration.ts`.
Uma consulta ao catálogo confirmou STRIPE_CONNECT em integration_type após o commit da transação.
Nenhuma chamada real a provedor foi executada. A publicação do código permanece uma etapa separada.

**Configuração de produção em 28/11/2026 (18h49 BRT):** Stripe CLI confirmou a conta RECOMPRACRM
`acct_1UD7IHPt9IsQgVf7` em modo live. Endpoint Connect `we_1UgtTyPt9IsQgVf7qmQ4LZYa` criado com os
sete eventos abaixo e API version `2026-06-24.dahlia`; segredo salvo como variável sensível
`STRIPE_RECOMPRACRM_CONNECT_WEBHOOK_SECRET` somente no ambiente Production do projeto Vercel
`recompracrm`. Webhooks de billing existentes preservados. O endpoint Connect permanece **disabled**:
a rota pública ainda responde 404, pois o código não foi publicado. Habilitar após o deploy da rota.
`PAYMENT_CHARGES_ORGANIZATIONS` continua ausente em Production (recurso bloqueado).
OAuth/Client ID e redirect URI ainda precisam ser configurados; a Stripe CLI não expôs operação
para esses ajustes. Nenhum pagamento ou cliente foi criado durante a configuração.

**Aprovação da plataforma pendente:** o suporte Stripe confirmou que a solicitação da RECOMPRACRM
está `submitted`, em análise, sem pendências cadastrais ou de identidade. Client ID live e OAuth
Standard permanecem indisponíveis até a aprovação. Não há prazo publicado para essa análise.
O código pode ser publicado com o gate desligado; manter o webhook Connect desabilitado e não
liberar organizações enquanto aprovação, OAuth e homologação estiverem pendentes.

Além da chave RECOMPRACRM existente (`STRIPE_RECOMPRACRM_SECRET_KEY`), provisionar:

- `STRIPE_RECOMPRACRM_CONNECT_CLIENT_ID`: client ID OAuth da plataforma RECOMPRACRM.
- `STRIPE_RECOMPRACRM_CONNECT_WEBHOOK_SECRET`: segredo exclusivo do endpoint Connect.
- `NEXT_PUBLIC_APP_URL`: origem canônica do callback e dos links públicos.

No Dashboard Stripe da **RECOMPRACRM**, registrar o redirect OAuth
`https://<dominio>/api/integrations/stripe-connect/oauth/callback`. Criar endpoint para eventos de
**contas conectadas** em `https://<dominio>/api/integrations/stripe-connect/webhook`, com:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `checkout.session.expired`
- `charge.refunded`
- `charge.dispute.created`
- `account.application.deauthorized`

Assinatura é verificada sobre corpo bruto por constructEvent. event.account resolve a integração;
conta desconhecida recebe 200 sem trabalho. Eventos conhecidos são arquivados com origem
STRIPE_CONNECT em external_events antes do waitUntil. Sessão/charge são relidas na conta conectada;
metadata da consulta recupera inclusive resposta de registro perdida. Pagamentos de uma conta
Standard sem correlação com o módulo são ignorados. Deautorização só desativa a integração.

### Brasil e homologação pendente

- Pix é tratado como **invite-only**: habilitar e confirmar elegibilidade em cada conta da loja.
  Recusa StripeInvalidRequestError (inclusive método não habilitado) é definitiva. Rede, 5xx e
  rate limit são retentáveis. A documentação pública de disponibilidade pode evoluir; não inferir
  habilitação de uma conta específica a partir dela.
- Boleto: **R$ 5 a R$ 49.999,99**, com validação local antes do transporte. Pix e boleto têm retenção
  de **2 dias** antes do repasse; usar available_on real para o financeiro.
- Validar Checkout Standard brasileiro com cartão à vista, Pix habilitado e boleto; coleta de
  CPF/CNPJ/endereço no checkout, retorno/voucher e expiração assíncrona, inclusive após prazo da loja.
- Validar cancelamento de boleto completo/não pago: a [referência de cancelamento de PaymentIntent](https://docs.stripe.com/api/payment_intents/cancel)
  restringe cancelamento direto de intents de Checkout. A operação solicitada pelo plano é tentada;
  recusa sem pagamento mantém o registro aberto e interrompe o cancelamento comercial. Não há
  fallback que devolva dinheiro nem confirmação local inventada.
- [Boleto não oferece estorno via API](https://docs.stripe.com/payments/boleto). Uma recusa definitiva
  chega ao tratamento de estorno falho/manual existente; validar o procedimento de devolução assistida.
- Conferir composição de balance_transaction.fee/fee_details e application_fee_amount antes de
  habilitar taxa de plataforma, para garantir ausência de dupla contagem; permanece zero na v1.
- Validar corridas pagar/cancelar, estorno pendente, eventos charge/dispute e deautorização, e quando
  balance_transaction fica disponível. Testes locais usam clientes falsos e assinatura SDK offline,
  sem carregar `.env`, banco ou rede. QA de OAuth/checkout móvel depende de ambiente isolado.

Referências: [Checkout Session](https://docs.stripe.com/api/checkout/sessions/create),
[direct charges](https://docs.stripe.com/connect/direct-charges?platform=web&ui=stripe-hosted),
[Pix](https://docs.stripe.com/payments/pix), [boleto](https://docs.stripe.com/payments/boleto),
[repasses no Brasil](https://support.stripe.com/questions/brazil-specific-payout-schedule-and-payment-availability?locale=pt-BR).

## Asaas

Cada organização conecta a própria conta com uma API Key de Sandbox ou Produção. Não há OAuth,
subcontas, split nem comissão de plataforma nesta versão. O dinheiro pertence à conta conectada.
`GET /wallets/` identifica a carteira durante a conexão; a chave é cifrada com
`INTEGRATION_SECRETS_KEY` e nunca retorna na listagem. O token do webhook é independente da API Key:
gerado na conexão, exibido uma vez e persistido somente como hash. Não é necessário criar variável
global `ASAAS_API_KEY`. A conta clearing tem a chave `ASAAS:<integracaoId>`.

O card, a conexão, a desconexão e a criação de cobranças usam o release gate existente. O cron
e os webhooks continuam conciliando cobranças anteriores. A exclusão de organização já remove
integrações, contas, cobranças, registros e eventos relacionados; nenhuma tabela nova foi criada.

### Fluxo e limites da versão

- `POST /payments` cria uma cobrança avulsa com `externalReference = registroId`, em reais.
  O pagador precisa de CPF/CNPJ; o adaptador localiza ou cria o cliente antes da cobrança.
  A página hospedada pelo Asaas coleta o pagamento; dados de cartão não passam pelo RecompraCRM.
- Sem `callback.successUrl`: o Asaas recusa (`invalid_object`) URL fora do domínio cadastrado nos
  dados comerciais da conta da loja, que é o site da loja e não o nosso. O pagador fica na fatura do
  Asaas; o link `/pagamento/<token>` continua mostrando o status. Erros do Asaas registram só
  operação, status e `errors[].code`, nunca a descrição (pode ecoar dados do pagador).
- Um método por cobrança: Pix, cartão à vista ou boleto. Não usamos `UNDEFINED`, que permite
  escolher os métodos habilitados na conta, sem limitar a seleção ao snapshot local. PDV oferece
  os três; a loja online mantém seu contrato de Pix/cartão e escolhe um deles para o Asaas.
- Vencimento padrão: três dias, configurável de 1 a 365 dias na conexão. Multa, juros e desconto
  são enviados com valor zero. `OVERDUE` continua registrado: vencimento não comprova baixa externa.
- `CONFIRMED` e `RECEIVED` comprovam pagamento; disponibilidade do dinheiro é independente.
  Estorno pendente/parcial e chargeback preservam `PAGO` com aviso no admin. Recebimento manual
  (`billingType = RECEIVED_IN_CASH`), estado desconhecido e referências duplicadas exigem conciliação.
  Nunca transformá-los em uma nova emissão nem em recebimento confirmado pelo provedor.
- Cancelamento exclui somente cobrança pendente e reconsulta em seguida, inclusive se a exclusão
  falhar. Se o pagamento vencer a corrida, retorna `PAGO`; cancelamento nunca chama estorno.
- Estorno integrado somente integral, sem divergência, em Pix/cartão. Boleto depende da devolução
  assistida no Asaas; o fluxo local mostra estorno falho e permite consultar novamente após a devolução.
  Um estorno parcial não lança uma devolução integral no financeiro.
- Taxa: diferença entre `value` e `netValue`, quando o saldo está recebido e o líquido existe.
  Antes disso o resultado é vazio e o módulo aplica seu backoff. `creditDate` informa disponibilidade.

### Respostas perdidas e reserva durável

`externalReference` é uma referência de busca, sem garantia documentada de idempotência de criação.
Antes do POST de cobrança/estorno, o núcleo reserva `registro_enviado_em`/`estorno_enviado_em` com
atualização condicional. A reserva fica gravada antes do HTTP e não é apagada pelo retry do admin.
Reinício do processo ou resposta perdida nunca autorizam repetir o POST. A consulta pagina e
confere a referência exata; uma cobrança encontrada é recuperada normalmente.

Se o registro enviado continuar ausente, ele permanece pendente e o cancelamento não afirma
ausência definitiva. Confira a conta, a referência e os logs no Asaas; não apague a reserva nem
crie outro pagamento para destravar. Estorno enviado sem confirmação também exige conciliação;
depois de concluir no portal, **Consultar devolução de novo** apenas consulta o resultado antes
de contabilizar. Não existe repetição automática de uma mutação ambígua.

### Implantação e webhook

1. Aplicar `drizzle/0169_asaas_integration.sql` com `scripts/apply-sql-migration.ts` **antes do deploy**:
   adiciona `ASAAS` ao enum e duas colunas de reserva em `payment_charge_orders`. **Aplicada no
   banco compartilhado em 30/11/2026**, com enum e colunas conferidos após a execução autorizada.
   Não há criação de tabelas nem migração de credenciais existentes.
2. Preservar `INTEGRATION_SECRETS_KEY`, `NEXT_PUBLIC_APP_URL`, cron e allowlist existentes.
   Habilitar somente a organização de homologação; conectar uma chave do ambiente escolhido.

3. No Asaas, cadastrar webhook POST para
   `https://<dominio>/api/integrations/asaas/webhook/<integracaoId>`. Copiar o token exibido na conexão
   para **Auth Token**; o Asaas envia `asaas-access-token`. Nunca usar a API Key nesse campo.
4. Eventos: `PAYMENT_CREATED`, `PAYMENT_UPDATED`, `PAYMENT_CONFIRMED`, `PAYMENT_RECEIVED`,
   `PAYMENT_OVERDUE`, `PAYMENT_DELETED`, `PAYMENT_REFUNDED`, `PAYMENT_REFUND_IN_PROGRESS`,
   `PAYMENT_PARTIALLY_REFUNDED`, `PAYMENT_CHARGEBACK_REQUESTED`, `PAYMENT_CHARGEBACK_DISPUTE`,
   `PAYMENT_AWAITING_CHARGEBACK_REVERSAL`. A tela de conexão mostra a lista para copiar.

Em 30/11/2026, a chave de cifragem foi substituída com autorização após consultas confirmarem
zero configurações cifradas e zero cobranças remotas no banco. A nova chave foi salva nos
`.env.local` ignorados do worktree e do checkout principal e atualizada como segredo de Production
na Vercel. Não versionar seu valor. Rotação futura com dados existentes exige recifragem e
tratamento dos links assinados antes da troca.

O endpoint autentica antes de arquivar em `external_events` (origem `ASAAS`, varchar existente).
Processa em `waitUntil`, resolve somente registros da integração e reconsulta a API com a chave
cifrada. Payload, retorno do navegador e comprovante do cliente não são prova de recebimento.

Homologar: permissões da API Key e formato de `/wallets/`; métodos realmente habilitados; cartão
à vista na fatura e eventual oferta de débito (não habilitado nesta versão); boleto pago por Pix
e o `billingType` resultante; valores e datas de líquido;
corrida pagar/excluir; devolução integral/parcial/pendente e devolução assistida de boleto;
reentrega do webhook, reinício após envio e consulta por referência imediatamente após criação.
Os testes automatizados usam fakes; a homologação externa em Sandbox está registrada abaixo.

Referências: [criar cobrança](https://docs.asaas.com/reference/criar-nova-cobranca),
[WalletId](https://docs.asaas.com/reference/recuperar-walletid),
[webhooks](https://docs.asaas.com/docs/sobre-os-webhooks),
[eventos](https://docs.asaas.com/docs/webhook-para-cobrancas),
[estornos](https://docs.asaas.com/docs/estornos),
[devolução assistida de boleto](https://docs.asaas.com/changelog/endpoint-para-estorno-de-boleto).

### Homologação parcial em Sandbox — 30/11/2026

O adaptador foi exercitado localmente contra a API Sandbox, sem carregar `.env` nem acessar banco.
Validados: identidade da carteira; criação de Pix, boleto e cartão; busca por referência e
recuperação do mesmo registro; cancelamento dos três métodos; pagamento simulado de Pix/boleto;
cancelamento após pagamento preservando `PAGO`; taxas com bruto R$ 10,00 e líquido R$ 9,01.
Um erro HTTP 500 no cancelamento de boleto foi recuperado em nova consulta/tentativa, sem reemissão.

O estorno Pix foi aceito com saldo de teste disponível, mas o item em `refunds` ficou em
`AWAITING_CRITICAL_ACTION_AUTHORIZATION`. Esse estado permanece `PAGO`, aparece como aviso no admin
e não autoriza novo POST de estorno. Autorizar a ação crítica no painel Sandbox do Asaas antes de
considerar a devolução concluída. O endpoint de simulação de confirmação de estorno recusou esse
estado com “Não existe estorno pendente para esta cobrança”; ele não substitui essa autorização.

Após autorização no painel, a consulta de 30/11/2026 confirmou `status = REFUNDED` e item
`refunds.status = DONE`, valor R$ 10,00. O adaptador retornou `ESTORNADO`; a verificação fez somente
consultas, sem enviar outro pedido de estorno. Conclusão integral da devolução Pix validada.

Fluxo pela tela, 30/11/2026 (app local, organização RecompraCRM, conexão Asaas Sandbox): venda de
R$ 12,00 no PDV com "Enviar link Pix", link `/pagamento/<token>`, cadastro do pagador e
redirecionamento para a fatura Sandbox. O primeiro registro falhou em `POST /payments` com
`invalid_object` por causa do `callback.successUrl` (domínio não cadastrado na conta); corrigido
removendo o callback. Após `/sandbox/payment/<id>/confirm`, o worker (`/api/cron/payment-charges`)
conciliou: registro `PAGO`, cobrança `CONSUMIDA`, Pix R$ 12,00; a venda mostra o pagamento recebido
e a página pública "Pagamento confirmado". `dataPagamento` fica nulo (o Asaas só informa a data);
as taxas aguardam o crédito do valor líquido.

Ainda não validados externamente: pagamento efetivo pela fatura de cartão; entrega de webhook
ao app local; fluxo da loja online. Pagamentos de teste e saldo fictício foram preservados para auditoria.

## Marcas dos provedores na interface

`lib/payment-charges/provider-brands.ts` é a fonte única de nome, descrição, logotipo e símbolo de
cada provedor. O card da página de integrações, o avatar do checkout (`PaymentProviderAvatar`) e o
seletor "como cobrar" leem dali; provedor novo entra com uma linha nesse registro e seus arquivos em
`public/integrations/`.

Origem dos arquivos (baixados em 30/11/2026, sem redesenho):

- Pagar.me: `pagar.me/favicon.svg` (símbolo) e os logotipos do site (`decoims.com/pagarme`), com a
  versão branca para o tema escuro.
- Stripe: símbolo do Simple Icons (`simple-icons@13.21.0`, cor oficial `#635BFF`); logotipo já existente.
- Asaas: `apple-touch-icon.png` do site (símbolo) e o logotipo do cabeçalho; a versão original é branca
  (tema escuro) e a do tema claro só troca o preenchimento pelo azul da marca (`#0038E5`).
- Bradesco: `Banco_Bradesco_logo.svg` da Wikimedia Commons (domínio público); o símbolo é o mesmo
  arquivo com o `viewBox` recortado.

A página de integrações é dividida em categorias (`app/dashboard/integrations/_components/integration-categories.ts`):
"Vendas e dados" e "Pagamentos e cobranças". A segunda só aparece com o módulo liberado para a organização.
