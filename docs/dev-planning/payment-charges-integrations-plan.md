# Planejamento — Cobranças por integração (Pagar.me e boleto Bradesco)

**Status:** Proposta, nada implementado
**Data:** 28/11/2026

## Objetivo

Permitir que a organização cobre os clientes dela por integrações financeiras, sem sair do modelo de
venda, contabilidade e financeiro que já existe:

- **Pagamento online** (Pagar.me): link de pagamento enviado a partir de uma venda do PDV e checkout
  online na loja digital (cardápio/catálogo), com Pix e cartão.
- **Boleto bancário** (Bradesco): emissão de boleto registrado na conta da própria empresa, com a
  chave e o certificado dela, depois de uma venda no PDV.

O problema principal é encaixar essas cobranças no que já existe, para que o operador não precise
conhecer um módulo novo: a venda continua sendo a venda, a pendência continua sendo uma transação
financeira, e quem recebe continua sendo uma conta financeira.

## Decisões acordadas

1. **Pedido da loja com pagamento online nasce confirmado e fica retido até o pagamento.** O
   checkout confirma a venda (o resgate de cashback e o cupom são consumidos ali, como hoje), mas o
   pedido não entra no quadro de atendimento enquanto não for pago. Se a cobrança expirar, a venda é
   cancelada automaticamente e cashback e cupom são devolvidos. Não confirmar só no webhook evita
   reabrir a corrida de saldo de cashback que `docs/shop-sale-confirmation-payment-delivery-design.md`
   resolveu.
2. **Pagar.me é o primeiro gateway.** Stripe é pouco usado no varejo brasileiro. Mercado Pago e
   Stripe Connect cabem depois como outros adaptadores.
3. **Sem taxa da plataforma agora, mas o modelo precisa suportá-la.** A decisão será revista em
   breve. O modelo guarda o modelo de conta da integração e os campos da taxa e da divisão, que ficam
   vazios até lá (ver "Taxa da plataforma").
4. **O boleto é do Bradesco**, modalidade híbrida (boleto + QR Pix), que é a disponível na API
   atual do banco.

Decisões de desenho que este documento propõe:

5. **A cobrança remota é uma entidade própria, e a maquininha não muda.** `payment_charges` guarda
   a cobrança (um recebível de vida longa, com link estável) e `payment_charge_orders` guarda cada
   registro dela no provedor (pedido na Pagar.me, título no Bradesco). `payment_attempts` continua
   exclusiva do terminal SmartPOS. O motivo está em "Por que não generalizar `payment_attempts`".
6. **A pendência continua sendo a transação financeira.** A venda é confirmada com a transação
   `ENTRADA` pendente, como hoje acontece com fiado, "pagar na entrega" e maquininha. A transação é a
   âncora comum aos dois executores: o terminal e a cobrança remota efetivam a mesma pendência pelo
   mesmo núcleo de consumo, extraído de `lib/payment-attempts/consume.ts`.
7. **Nenhuma chamada a provedor dentro de transação PostgreSQL**, invariante que já vale para o
   terminal. A cobrança nasce na transação da venda; o registro no provedor acontece depois do commit
   e é retomado por cron quando falha.
8. **Webhook é gatilho, não verdade.** Ao receber um evento, o backend consulta o provedor com a
   credencial da integração antes de mudar qualquer estado. No Bradesco isso é obrigatório: o webhook
   não tem autenticação nem valor.
9. **A página de pagamento é nossa, e o link é da cobrança.** `/pagamento/[token]` é a URL que o
   cliente recebe. O token pertence à cobrança, não ao registro no provedor: um Pix que expirou ou um
   boleto reemitido geram um registro novo, e o link já enviado continua funcionando. Trocar de
   provedor também não quebra links.
10. **O dinheiro do gateway fica numa conta de repasse.** É o modelo clearing do iFood
    (`lib/sales/fulfillment-channels/managed-sale-financials.ts`): o pagamento entra efetivado numa
    conta financeira do sistema, a taxa sai efetivada dela, e o repasse para o banco é uma
    transferência entre contas. O boleto cai direto na conta bancária da empresa.
11. **Credenciais de pagamento são cifradas em repouso.** É algo novo no código: os tokens das
    integrações atuais ficam em texto no `configuracao` e só são mascarados nas respostas. Uma chave
    secreta da Pagar.me estorna dinheiro e um certificado do Bradesco registra títulos em nome da
    empresa, então merecem mais do que máscara.

## Por que não generalizar `payment_attempts`

Uma versão anterior deste plano punha as cobranças remotas na mesma tabela da maquininha, com uma
coluna `canal` (`TERMINAL`, `ONLINE`, `BOLETO`). Ela foi descartada por três motivos.

**O `canal` misturava dois eixos.** Um é quem executa: um dispositivo nosso, com o operador ao lado e
resposta em minutos, ou um provedor externo, com o pagador em outro lugar e resposta em horas ou
semanas. O outro é o instrumento, que já é `metodo`. `BOLETO` como canal colidia com o método: o
checkout da Pagar.me também emite boleto, e o boleto híbrido do Bradesco é pago por Pix. Tudo o que
separava `ONLINE` de `BOLETO` vinha do instrumento ou das capacidades do provedor.

**Terminal e cobrança remota não passam no teste de tabela única.**

- _Colunas:_ só venda, transação, valor e versão são comuns. ITK/ATK, bandeira, PAN e sessão são só
  do terminal. Token, vencimento, artefatos, fila de registro, taxas e divisão são só do remoto.
- _Ciclo de vida:_ no terminal uma recusa encerra a tentativa; no remoto a recusa de um cartão não
  encerra nada, e `PROCESSANDO` significaria coisas diferentes.
- _Identidade:_ a tentativa é uma execução (recusou, nasce outra). A cobrança remota é um recebível
  que atravessa várias execuções no provedor. Com o token na tentativa, "gerar de novo" matava o
  link que o cliente já tinha recebido.

**A tabela teria de ser dobrada para caber.** `dispositivoId` opcional com CHECK, método imutável
trocado por `A_DEFINIR` mais `metodoPago`, índice de idempotência que deixava de proteger, e todo
leitor (caixa, cancelamento, edição, admin) testando o `canal`.

O que se queria reaproveitar fica no lugar certo: o invariante "uma execução por pendência" e a
defesa contra duplo consumo vivem na transação financeira; o consumo é uma função compartilhada; o
admin lista as duas tabelas.

## O que já existe e é reaproveitado

| Peça                                | Onde                                                                           | Papel nesta proposta                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Venda confirmada com pendência      | `lib/payments/providers/local.ts`, `CheckoutPaymentSplitSchema`                | Cada perna remota nasce `PENDENTE`                                                                     |
| Tentativa de pagamento (terminal)   | `services/drizzle/schema/payment-attempts.ts`, `lib/payment-attempts/`         | Modelo de referência: idempotência, CAS por `versao`, eventos append-only, resultado incerto. Não muda |
| Consumo atômico                     | `lib/payment-attempts/consume.ts`                                              | O núcleo vira função compartilhada pelos dois executores                                               |
| Efetivação manual                   | `lib/finances/effect-financial-transaction.ts`                                 | Já recusa efetivar com tentativa em andamento; passa a tratar a cobrança aberta                        |
| Conta de repasse                    | `lib/finances/first-party-accounts.ts`                                         | Conta do sistema por integração Pagar.me                                                               |
| Taxa como saída da conta de repasse | `managed-sale-financials.ts` (`processManagedSaleChannelFees`)                 | Mesmo padrão para a taxa do gateway                                                                    |
| Conexões por organização            | `services/drizzle/schema/integrations.ts`                                      | Uma linha por conta Pagar.me ou convênio Bradesco                                                      |
| Inbox de webhooks                   | `services/drizzle/schema/external-events.ts`                                   | Arquivo e replay dos eventos dos provedores                                                            |
| Token público com hash              | `shop_order_requests.publicAccessTokenHash`, `service_points.tokenPublicoHash` | Mesmo padrão para o link de pagamento                                                                  |
| Cancelamento centralizado           | `lib/sales/sale-processing/process-confirmed-sale-cancellation.ts`             | Ganha o ramo de cancelar ou estornar no provedor                                                       |
| Conciliação bancária                | `docs/bank-reconciliation-design.md`                                           | Casa repasses e créditos de boleto com o extrato                                                       |

**O que sai:** `organizations.pagamentoProvedor` e a fábrica `getPaymentProvider` em
`lib/payments/index.ts`. Elas pressupõem um provedor por organização, executado dentro da transação da
venda, e os ramos que não são `LOCAL` só lançam erro. `LocalPaymentProvider` continua criando as
transações; a cobrança remota é uma camada acima dela. A coluna fica congelada até a limpeza.

## Conceitos

Estes termos entram no `CONTEXT.md`, ao lado de "Pagamentos presenciais".

**Cobrança remota** (`paymentCharge`). Um pedido de pagamento durável, feito a um pagador que não
está no balcão, para quitar uma transação financeira pendente de uma venda. Tem valor fixo, os
métodos que o pagador pode usar, um link estável e, quando definida, uma validade. Pertence a uma
integração. Só produz efeito financeiro ao ser consumida.

**Registro no provedor** (`paymentChargeOrder`). Uma emissão concreta da cobrança no provedor: um
pedido com checkout na Pagar.me ou um título no Bradesco. Carrega os artefatos que o pagador usa
(URL do checkout, linha digitável, QR Pix) e a validade própria. Uma cobrança pode ter vários
registros ao longo da vida, no máximo um ativo por vez.

**Executor da pendência.** Quem cobra uma transação pendente: uma tentativa no terminal ou uma
cobrança remota. É escolhido na perna do pagamento e só muda por uma troca explícita, que encerra o
executor anterior antes de criar o novo.

**Pagamento excedente.** Dinheiro recebido num registro quando a cobrança já não espera pagamento:
um segundo pagamento, ou um pagamento depois de cancelada ou expirada. O dinheiro é real e não pode
sumir; vira alerta com a decisão de devolver.

**Integração de cobrança.** Uma linha de `integrations` com tipo `PAGARME` ou `BRADESCO_COBRANCA`.
Guarda credencial, ambiente, conta financeira de destino e os padrões da cobrança (métodos aceitos,
parcelas, juros, multa, prazo).

**Conta de repasse.** Conta financeira do sistema (`chaveSistema = "PAGARME:<integracaoId>"`) que
representa o saldo que está com o gateway. O saldo dela é o bruto recebido menos as taxas e os
repasses.

## Modelo de dados

### 1. Enums

Em `services/drizzle/schema/enums.ts` (pgEnum) e `schemas/enums.ts` (Zod):

```ts
((integrationTypeEnum += "PAGARME"), "BRADESCO_COBRANCA");
saleAttendanceStatusEnum += "AGUARDANDO_PAGAMENTO";

// novos
paymentChargeStatusEnum = pgEnum("payment_charge_status", [
	"ABERTA", // esperando pagamento (com ou sem registro ativo no provedor)
	"PAGA", // pagamento observado no provedor, consumo pendente
	"CONSUMIDA", // transação financeira efetivada
	"ESTORNADA", // devolvida ao pagador, confirmada pelo provedor
	"EXPIRADA", // validade da cobrança passou sem pagamento
	"CANCELADA", // pelo operador, pela edição ou pelo cancelamento da venda
	"INCERTA", // evidência divergente: exige conciliação
]);

paymentChargeOrderStatusEnum = pgEnum("payment_charge_order_status", [
	"PENDENTE_REGISTRO", // criado aqui, ainda não aceito pelo provedor
	"REGISTRADO", // aceito, com artefatos, pagável
	"PAGO",
	"EXPIRADO",
	"CANCELADO", // cancelado no provedor (Pagar.me) ou baixado (Bradesco)
	"FALHOU", // recusa definitiva do registro (dado inválido, contrato)
	"ESTORNO_SOLICITADO",
	"ESTORNADO",
]);
```

`ExternalEventSourceEnum` (Zod; a coluna é varchar) ganha `"PAGARME"` e `"BRADESCO"`.

Valores novos de pgEnum são `ALTER TYPE ... ADD VALUE`, aditivos, sem reescrever tabela.

### 2. `payment_charges` (cobrança remota)

Novo arquivo `services/drizzle/schema/payment-charges.ts`:

```ts
export const paymentCharges = newTable("payment_charges", {
	id: varchar("id", { length: 255 })
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizacaoId: varchar("organizacao_id", { length: 255 })
		.references(() => organizations.id, { onDelete: "cascade" })
		.notNull(),
	vendaId: varchar("venda_id", { length: 255 })
		.references(() => sales.id, { onDelete: "cascade" })
		.notNull(),
	// A pendência que esta cobrança quita. set null só quando a edição da venda apaga a transação de
	// uma cobrança já encerrada; uma cobrança aberta bloqueia a edição.
	transacaoFinanceiraId: varchar("transacao_financeira_id", { length: 255 }).references(() => financialTransactions.id, { onDelete: "set null" }),
	integracaoId: varchar("integracao_id", { length: 255 })
		.references(() => integrations.id, { onDelete: "restrict" })
		.notNull(),
	// PDV ou LOJA. Varchar + z.enum: só a loja cancela a venda quando a cobrança expira.
	origem: varchar("origem", { length: 20 }).notNull(),

	// Imutáveis após a criação.
	valor: numeric("valor", { precision: 14, scale: 2, mode: "number" }).notNull(),
	moeda: varchar("moeda", { length: 3 }).notNull().default("BRL"),
	metodosAceitos: paymentMethodEnum("metodos_aceitos").array().notNull(),
	parcelasMaximas: integer("parcelas_maximas"),

	status: paymentChargeStatusEnum("status").notNull().default("ABERTA"),
	tokenPublicoHash: varchar("token_publico_hash", { length: 64 }).notNull(),
	// Validade da cobrança. Nula = vale até ser paga ou cancelada (padrão do link do PDV). A loja
	// sempre define, porque o pedido retido não pode esperar para sempre.
	dataExpiracao: timestamp("data_expiracao"),
	dataVencimento: timestamp("data_vencimento"), // boleto: vencimento original

	// Dados do pagador enviados ao provedor (snapshot). O Pix da Pagar.me exige nome, documento,
	// e-mail e telefone; o boleto exige documento e endereço.
	pagador: jsonb("pagador").$type<TPaymentChargePayer | null>(),

	// Resultado observado, preenchido em PAGA.
	metodoPago: paymentMethodEnum("metodo_pago"),
	parcelasPagas: integer("parcelas_pagas"),
	valorPago: numeric("valor_pago", { precision: 14, scale: 2, mode: "number" }),
	dataPagamento: timestamp("data_pagamento"),
	valorTaxasProvedor: numeric("valor_taxas_provedor", { precision: 14, scale: 2, mode: "number" }),
	dataDisponibilidade: timestamp("data_disponibilidade"), // quando o dinheiro fica livre no gateway

	// Taxa da plataforma (decisão 3): nulos até existir a cobrança.
	valorTaxaPlataforma: numeric("valor_taxa_plataforma", { precision: 14, scale: 2, mode: "number" }),
	divisao: jsonb("divisao").$type<TPaymentChargeSplit | null>(),

	chaveIdempotencia: varchar("chave_idempotencia", { length: 255 }),
	versao: integer("versao").notNull().default(1), // CAS, como em payment_attempts
	autorId: varchar("autor_id", { length: 255 }).references(() => users.id, { onDelete: "set null" }),
	dataConsumo: timestamp("data_consumo"),
	dataEncerramento: timestamp("data_encerramento"),
	dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
	dataAtualizacao: timestamp("data_atualizacao")
		.defaultNow()
		.notNull()
		.$onUpdate(() => new Date()),
});
```

```ts
type TPaymentChargePayer = {
	versao: 1;
	nome: string;
	documento: string | null; // CPF ou CNPJ, só dígitos
	email: string | null;
	telefone: string | null;
	endereco: { logradouro: string; numero: string; bairro: string; cidade: string; uf: string; cep: string } | null;
};

type TPaymentChargeSplit = {
	versao: 1;
	modelo: "RECEBEDOR"; // única forma de divisão que a Pagar.me documenta
	regras: { recebedorId: string; tipo: "PERCENTUAL" | "FIXO"; valor: number; responsavelTaxas: boolean }[];
};
```

Índices:

- `uniqueIndex(transacao_financeira_id) WHERE status IN ('ABERTA', 'PAGA', 'INCERTA')`: uma cobrança
  viva por pendência.
- `uniqueIndex(token_publico_hash)`.
- `uniqueIndex(organizacao_id, chave_idempotencia) WHERE chave_idempotencia IS NOT NULL`.
- `index(organizacao_id, venda_id, status)` para a venda e o cancelamento.
- `index(status, data_expiracao) WHERE data_expiracao IS NOT NULL` para o cron de expiração.

O PDV não precisa de chave de idempotência própria: a cobrança nasce na transação da venda e herda a
idempotência da confirmação, como o Fluxo B do terminal. A chave existe para criações avulsas
(`POST` de "gerar cobrança" numa venda já confirmada).

### 3. `payment_charge_orders` (registro no provedor)

```ts
export const paymentChargeOrders = newTable("payment_charge_orders", {
	id: varchar("id", { length: 255 })
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	organizacaoId: varchar("organizacao_id", { length: 255 })
		.references(() => organizations.id, { onDelete: "cascade" })
		.notNull(),
	cobrancaId: varchar("cobranca_id", { length: 255 })
		.references(() => paymentCharges.id, { onDelete: "cascade" })
		.notNull(),
	integracaoId: varchar("integracao_id", { length: 255 })
		.references(() => integrations.id, { onDelete: "restrict" })
		.notNull(),

	// O número que nós enviamos: `code` do pedido na Pagar.me, nosso número no Bradesco. Identity
	// global, então é único por convênio por consequência, e uma reemissão ganha número novo.
	numeroProvedor: bigint("numero_provedor", { mode: "number" }).generatedAlwaysAsIdentity(),
	// O id que o provedor devolve: or_xxx na Pagar.me. No Bradesco, o próprio nosso número.
	provedorPedidoId: varchar("provedor_pedido_id", { length: 128 }),

	status: paymentChargeOrderStatusEnum("status").notNull().default("PENDENTE_REGISTRO"),
	valor: numeric("valor", { precision: 14, scale: 2, mode: "number" }).notNull(),
	dataExpiracao: timestamp("data_expiracao"), // checkout da Pagar.me; limite de pagamento do título
	dataVencimento: timestamp("data_vencimento"), // título; pode ser alterado no banco
	artefatos: jsonb("artefatos").$type<TPaymentChargeOrderArtifacts | null>(),
	provedorStatus: text("provedor_status"),
	resultadoSanitizado: jsonb("resultado_sanitizado").$type<TPaymentChargeObservation | null>(),
	erroCodigo: varchar("erro_codigo", { length: 64 }),
	erroMensagem: text("erro_mensagem"),

	// Outbox: registro, consulta e expiração por cron (padrão de fiscal_outbound_documents).
	proximaSincronizacaoEm: timestamp("proxima_sincronizacao_em"),
	tentativasSincronizacao: integer("tentativas_sincronizacao").notNull().default(0),
	bloqueadoEm: timestamp("bloqueado_em"),

	versao: integer("versao").notNull().default(1),
	dataRegistro: timestamp("data_registro"),
	dataInsercao: timestamp("data_insercao").defaultNow().notNull(),
	dataAtualizacao: timestamp("data_atualizacao")
		.defaultNow()
		.notNull()
		.$onUpdate(() => new Date()),
});
```

```ts
type TPaymentChargeOrderArtifacts = {
	versao: 1;
	urlPagamento?: string | null; // checkouts[0].payment_url (Pagar.me)
	pixCopiaECola?: string | null; // EMV (Pagar.me ou boleto híbrido)
	pixTxid?: string | null; // exigido para alterar o boleto híbrido
	linhaDigitavel?: string | null;
	codigoBarras?: string | null;
};
```

Índices:

- `uniqueIndex(cobranca_id) WHERE status IN ('PENDENTE_REGISTRO', 'REGISTRADO')`: no máximo um
  registro ativo por cobrança. Duas aberturas simultâneas da página não criam dois pedidos; quem
  perde relê o existente.
- `uniqueIndex(integracao_id, provedor_pedido_id) WHERE provedor_pedido_id IS NOT NULL`: o webhook
  chega com o id do provedor e precisa achar exatamente um registro.
- `uniqueIndex(numero_provedor)`.
- `index(status, proxima_sincronizacao_em)` para o cron.

### 4. `payment_charge_events`

Append-only, no mesmo formato de `payment_attempt_events`: `cobrancaId`, `registroId` (opcional),
`origem` (`USUARIO`, `PROVEDOR`, `WEBHOOK`, `CRON`, `SISTEMA`), `tipo`, `statusAnterior`,
`statusPosterior`, `evidenciaSanitizada`, `usuarioId`, `descricao`. `origem` e `tipo` são varchar
validados por Zod, como lá. Não é fonte de estado: `payment_charges` e `payment_charge_orders` são as
projeções autoritativas.

### 5. `financial_transactions`

```ts
// Cobrança remota que efetivou esta transação. Unique: um pagamento observado efetiva exatamente
// uma transação — a mesma defesa de `tentativa_pagamento_id`, para o outro executor.
cobrancaId: varchar("cobranca_id", { length: 255 })
  .references((): AnyPgColumn => paymentCharges.id, { onDelete: "set null" }),
```

Com `uniqueIndex(cobranca_id) WHERE cobranca_id IS NOT NULL`. Uma transação nunca tem
`tentativaPagamentoId` e `cobrancaId` ao mesmo tempo
(`CHECK (tentativa_pagamento_id IS NULL OR cobranca_id IS NULL)`).

### 6. Uma execução por pendência

Dentro de cada tabela, o índice único parcial garante um executor vivo por transação. Entre as duas
tabelas não há índice possível, e a garantia é de construção:

- o executor é escolhido na perna do pagamento (`dispositivoId` ou `cobrancaRemota`, exclusivos), e a
  confirmação da venda cria um só;
- a troca de executor (de link para maquininha, de boleto para dinheiro) é uma operação explícita.
  Ela trava a transação financeira (`FOR UPDATE`), encerra o executor atual (no provedor, quando
  remoto) e só então cria o novo. Os dois criadores conferem, com a linha travada, que não há
  executor vivo do outro tipo.

### 7. `integrations.configuracao`: duas variantes novas

Em `schemas/integrations.ts`, na união discriminada:

```ts
// PAGARME
{
  tipo: "PAGARME",
  ambiente: "PRODUCAO" | "SANDBOX",
  contaPagarmeId: string,            // = integrations.refExterno; o webhook traz `account.id`
  modeloConta: "CONTA_PROPRIA" | "RECEBEDOR",   // decisão 3; começa CONTA_PROPRIA
  recebedorId: string | null,        // só em RECEBEDOR
  chaveSecreta: TEncryptedSecret,
  webhookSegredoHash: string,        // segredo do caminho do webhook (ver "Webhooks")
  contaFinanceiraId: string,         // conta de repasse criada na conexão
  cobranca: {
    metodos: ("PIX" | "CARTAO_CREDITO" | "BOLETO")[],
    parcelasMaximas: number,
    parcelasSemJuros: number,
    validadeRegistroMinutos: number, // validade de cada checkout; um vencido é reemitido ao abrir o link
    validadeLinkHoras: number | null,// validade da cobrança do PDV; null = até pagar ou cancelar
  },
}

// BRADESCO_COBRANCA
{
  tipo: "BRADESCO_COBRANCA",
  ambiente: "PRODUCAO" | "SANDBOX",
  clientId: string,
  clientSecret: TEncryptedSecret,
  certificado: TEncryptedSecret,     // PEM do A1 (certificado + chave privada)
  certificadoValidade: string,       // ISO; alerta antes de vencer
  agencia: string, conta: string, carteira: string,
  negociacao: string,                // 18 dígitos no registro; a consulta usa a forma de 11
  chavePix: string,                  // exigida pelo híbrido
  contaFinanceiraId: string,         // a conta BANCO já cadastrada da empresa
  cobranca: {
    prazoVencimentoDias: number,
    diasLimitePagamentoAposVencimento: number,
    juros: { tipo: "MENSAL" | "DIARIO" | "NENHUM", percentual: number },
    multaPercentual: number,
    diasAposVencimentoParaEncargos: number,
    instrucoes: string | null,
    tarifaPorBoleto: number | null,  // a API não informa a tarifa (ver "Financeiro")
  },
}
```

`TEncryptedSecret = { versao: 1; cifra: string }`: AES-256-GCM com a chave `INTEGRATION_SECRETS_KEY`
(server-only), em `lib/integrations/secrets.ts`. O `maskConfig` atual nunca devolve esses campos. As
integrações existentes ficam como estão; migrá-las é outro trabalho.

### 8. Conta de repasse e contas contábeis

- `FIRST_PARTY_ACCOUNT_KEYS` hoje é um mapa fixo (`IFOOD`). Ele ganha chaves por integração,
  `PAGARME:<integracaoId>`, com o blueprint "Pagar.me — <apelido>" (`CARTEIRA_DIGITAL`). O índice
  `(organizacao, chave_sistema)` continua garantindo um provisionamento por conexão.
- Nova chave em `lancamentosPadrao`, `taxasCobranca` (despesa com meios de pagamento), auto-provisionada
  do seed como `taxasCanal` é hoje em `resolveAccountingDefaultAccountIds`.

### 9. Loja digital

`ShopPaymentConfigurationSchema` (`schemas/shop.ts`) ganha:

```ts
online: {
  ativo: boolean,
  integracaoId: string | null,
  metodos: ("PIX" | "CARTAO_CREDITO")[],
  validadeMinutos: number,   // validade da cobrança; padrão 30: o pedido não pode ficar retido por horas
} | null
```

`metodosAceitos` continua descrevendo o pagamento na entrega/retirada. O checkout público oferece
"Pagar agora" quando `online.ativo` e "Pagar na entrega" com os métodos de hoje.

### 10. Perna de pagamento no checkout do PDV

`CheckoutPaymentSplitSchema` (`lib/payments/schemas.ts`) ganha, ao lado de `dispositivoId`:

```ts
cobrancaRemota: z.object({
	integracaoId: z.string(),
	metodosAceitos: z.array(PaymentMethodEnum), // PIX, CARTAO_CREDITO, BOLETO
	dataVencimento: z.string().optional().nullable(), // obrigatório quando aceita BOLETO
})
	.optional()
	.nullable();
```

Regras (`isCheckoutPaymentSplitValid` e o servidor):

- `cobrancaRemota` e `dispositivoId` são exclusivos.
- Perna remota é sempre `PENDENTE`.
- `metodosAceitos` precisa caber no que a integração oferece. O servidor relê a integração; inativa,
  de outro tipo ou de outra organização é recusada.
- O `metodo` da transação é o único aceito quando há um só, e `A_DEFINIR` quando o pagador escolhe.
  O consumo grava o método pago. O boleto híbrido aceita `BOLETO` e `PIX`, e a transação nasce
  `BOLETO`.
- Boleto exige cliente vinculado com CPF/CNPJ e endereço, e vencimento.

## Ciclos de vida

### Cobrança

```txt
ABERTA ──pagamento observado em um registro──> PAGA ──consumo──> CONSUMIDA ──estorno confirmado──> ESTORNADA
  │
  ├──validade passou (só com dataExpiracao)──> EXPIRADA
  ├──operador, edição ou cancelamento da venda──> CANCELADA
  └──evidência divergente (valor pago ≠ valor, transação alterada)──> INCERTA
```

- **Uma recusa no checkout não muda a cobrança.** O pagador tenta outro cartão ou o Pix; quem
  encerra é o pagamento, a validade ou o cancelamento.
- **Registro vencido não encerra a cobrança.** Sem `dataExpiracao`, a cobrança continua `ABERTA`, e a
  próxima abertura da página emite um registro novo.
- **O consumo é a única transição com efeito financeiro**, pelo núcleo compartilhado.
- **Pagamento excedente** não muda o status da cobrança. Um pagamento observado com a cobrança já
  `PAGA`, `CONSUMIDA`, `CANCELADA` ou `EXPIRADA` grava o evento `PAGAMENTO_EXCEDENTE`, aparece no admin
  e na venda com a ação de devolver, e nunca efetiva nada sozinho.

### Registro no provedor

```txt
PENDENTE_REGISTRO ──provedor aceitou──> REGISTRADO ──pago──> PAGO ──estorno pedido──> ESTORNO_SOLICITADO ──confirmado──> ESTORNADO
        │                                   │
        │                                   ├──validade passou──> EXPIRADO
        │                                   └──cancelado/baixado no provedor──> CANCELADO
        └──recusa definitiva──> FALHOU
```

- Falha transitória (timeout, 5xx, janela de manutenção do Bradesco) mantém `PENDENTE_REGISTRO`, com
  backoff em `proximaSincronizacaoEm`. Num timeout, o cron consulta o provedor pelo `numeroProvedor`
  antes de registrar de novo.
- `FALHOU` deixa a cobrança `ABERTA` sem registro ativo. A venda mostra o erro ("CEP do pagador
  inválido") e a ação de corrigir e emitir de novo.
- `CANCELADO` só é gravado depois que o provedor confirma. Se a chamada falha, o registro continua
  `REGISTRADO` e a operação que pediu o cancelamento é recusada.

`lib/payment-charges/state-machine.ts` é puro, no mesmo estilo de `lib/payment-attempts/state-machine.ts`:
recebe a observação do provedor e o estado atual e devolve `TRANSITION`, `NOOP` ou `CONFLICT`. A
observação vem sempre de uma consulta ao provedor, nunca do corpo do webhook.

## Fluxos

### A. Link de pagamento a partir do PDV (Pagar.me)

```txt
PDV: operador monta a venda, escolhe a perna "Enviar link" (Pix e/ou cartão, valor)
  -> confirma a venda (pipeline atual: lib/sales/create-and-confirm-sale.ts)
     na mesma transação:
       transação financeira ENTRADA PENDENTE, metodo PIX | CARTAO_CREDITO | A_DEFINIR,
         conta = conta de repasse da integração, sem sessaoVendaId (ver "Caixa")
       payment_charge ABERTA, origem PDV, tokenPublicoHash, dataExpiracao = validadeLinkHoras ou null
       (nenhum registro no provedor ainda)
  -> resposta devolve a URL /pagamento/<token>
  -> tela da venda: copiar link, compartilhar no WhatsApp, QR para o cliente escanear no balcão

Cliente abre /pagamento/<token>
  -> vê loja, itens, total e estado
  -> se faltar dado que o gateway exige (nome, CPF, e-mail, telefone), preenche ali -> pagador
  -> "Pagar": se não há registro REGISTRADO e válido, cria um (PENDENTE_REGISTRO) e chama a Pagar.me
     (POST /core/v5/orders, payment_method "checkout", accepted_payment_methods, parcelas,
      expires_in = validadeRegistroMinutos, code = numeroProvedor)
     -> REGISTRADO, provedorPedidoId = or_xxx, artefatos.urlPagamento
  -> redireciona ao checkout da Pagar.me

Pagar.me -> webhook order.paid
  -> arquiva em external_events
  -> acha o registro por (integração, provedorPedidoId) e consulta o pedido com a chave da integração
  -> registro PAGO; cobrança ABERTA -> PAGA (metodoPago, parcelasPagas, valorPago)
  -> consumo: transação efetivada (efetivacaoOrigem INTEGRACAO, provedorReferencia = or_xxx,
     cobrancaId), método A_DEFINIR vira o pago -> cobrança CONSUMIDA
     -> cashback e emissão fiscal se elegíveis (efeitos pós-consumo atuais)
  -> job de taxas: GET /core/v5/payables?charge_id=... -> lançamento taxasCobranca
```

O registro na Pagar.me acontece na abertura da página, não na confirmação da venda. Assim o link
funciona mesmo quando a venda não tem cliente identificado, e o PDV não espera o gateway para concluir
a venda. Quem abre a página é sempre um pagador real, então pedidos não são criados à toa.

Um pedido do tipo `checkout` aceita Pix e cartão numa única ordem, e só um pagamento pode quitá-la.
Dois pagamentos só acontecem entre registros diferentes (um vencido pago no último segundo e um novo),
e esse caso é o pagamento excedente.

### B. Checkout online da loja digital

```txt
Checkout público, etapa PAGAMENTO: "Pagar agora (Pix ou cartão)"
  -> rota de pedidos da loja (idempotente, shop_order_requests)
     -> confirma a venda como hoje (cashback e cupom consumidos)
     -> statusAtendimento = AGUARDANDO_PAGAMENTO (em vez de NAO_INICIADO)
     -> transação PENDENTE + cobrança ABERTA, origem LOJA, dataExpiracao = agora + validadeMinutos,
        pagador vindo do checkout
  -> resposta leva direto ao /pagamento/<token>, que já registra o pedido na Pagar.me

Consumida
  -> AGUARDANDO_PAGAMENTO -> NAO_INICIADO
  -> agora sim: aviso de novo pedido, ticket de preparo, impressão automática
  -> página do pedido (/shop/[slug]/pedidos/[token]) passa a mostrar "Pagamento confirmado"

Expirou (cron por dataExpiracao)
  -> cancela o registro ativo na Pagar.me
  -> cobrança EXPIRADA
  -> processConfirmedSaleCancellation com autoria nula (sistema), motivo "Pagamento não realizado"
     -> devolve cashback e cupom, cancela a transação pendente
```

Por que um status de atendimento e não um filtro derivado da cobrança: `ACTIVE_ATTENDANCE_STATUSES`
(`lib/sales/fulfillment-scope.ts`) já decide o que o quadro e a contagem da sidebar mostram. Ficando
fora desse conjunto, o pedido retido some dos dois sem nenhuma consulta nova, e a contagem continua
igual ao quadro.

Transições válidas novas em `lib/sales/sale-processing/attendance.ts`: `AGUARDANDO_PAGAMENTO →
NAO_INICIADO` (somente pelo consumo) e `AGUARDANDO_PAGAMENTO → CANCELADO` (somente pelo
cancelamento). O operador vê esses pedidos numa aba "Aguardando pagamento" da fila da loja, com a
opção de cancelar. `processConfirmedSaleCancellation` hoje exige `authorId: string`; passa a aceitar
`null` para o cancelamento do sistema.

A página de acompanhamento do pedido mostra "Aguardando pagamento" com o botão para pagar, para quem
fechou a aba do checkout.

### C. Boleto no PDV (Bradesco)

```txt
PDV: perna "Boleto" (cliente com CPF/CNPJ e endereço, vencimento sugerido pela integração)
  -> confirma a venda: transação ENTRADA PENDENTE metodo BOLETO, conta = conta Bradesco,
     dataPrevisao = vencimento; cobrança ABERTA (metodosAceitos BOLETO + PIX, pagador do cadastro)
     e registro PENDENTE_REGISTRO com numeroProvedor = nosso número
  -> após o commit: registro no Bradesco (fora da transação)
     POST /boleto-hibrido/cobranca-registro/v1/gerarBoleto
     -> REGISTRADO, artefatos: linha digitável, código de barras, QR Pix (EMV), txid
     falha transitória ou janela de manutenção (00h-03h) -> continua PENDENTE_REGISTRO, o cron retoma
  -> tela da venda: copiar linha digitável, enviar link /pagamento/<token>, imprimir

Cliente abre /pagamento/<token>
  -> boleto renderizado por nós (a API não devolve PDF): código de barras, linha digitável,
     QR Pix, beneficiário, pagador, vencimento, instruções; "Imprimir / salvar PDF" pelo navegador

Pagamento
  -> webhook do Bradesco (gatilho, sem valor) ou cron de consulta
  -> POST /boleto-hibrido/cobranca-consulta-titulo/v1/consultar
  -> status 13, 51, 61 ou 62 = pago -> registro PAGO -> cobrança PAGA -> consumo
     (metodoPago PIX quando o status indica pagamento pelo QR)
```

No boleto, o registro nasce na confirmação da venda e não na abertura da página, porque a linha
digitável precisa existir para ser enviada ou impressa.

O nosso número é o `numeroProvedor`, enviado por nós. A recomendação do banco é exatamente essa: num
timeout, a mesma requisição não duplica o título.

**Reemitir.** Um boleto vencido continua pagável até `diasLimitePagamentoAposVencimento`, com juros e
multa. Para dar um vencimento novo, a primeira opção é alterar o título
(`/boleto-hibrido/cobranca-alteracao/v1/alteraBoletoConsulta`, que exige o `txid` guardado em
`artefatos`): o registro e o nosso número continuam os mesmos. Se a alteração não servir, a venda
oferece "emitir novo boleto", que faz a baixa do título atual (código 57) e cria um registro novo na
mesma cobrança. O link enviado continua o mesmo.

### D. Editar ou cancelar a venda com cobrança remota

Uma cobrança `ABERTA`, `PAGA` ou `INCERTA` bloqueia a edição da venda, como a tentativa aberta faz
hoje em `lib/sales/sale-processing/process-confirmed-sale-edit.ts`.

| Estado da cobrança          | Cancelar a venda                                                                                                                                                                                          | Editar a venda                           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `ABERTA` sem registro ativo | Cancela a cobrança na transação do cancelamento                                                                                                                                                           | "Cancelar cobrança e editar"             |
| `ABERTA` com registro ativo | **Antes** da transação: cancela no provedor (Pagar.me cancela o pedido; Bradesco faz a baixa, código 57). Se o provedor responder que já foi pago, o cancelamento para e o pagamento segue para o consumo | Mesmo passo, depois edita                |
| `PAGA`                      | Recusado até o consumo terminar, que é imediato ou retomado pelo cron                                                                                                                                     | Recusado                                 |
| `CONSUMIDA`, Pagar.me       | Cancela a venda e pede o estorno à Pagar.me depois do commit (registro `ESTORNO_SOLICITADO`). A confirmação (`charge.refunded`) efetiva a saída na conta de repasse e leva a cobrança a `ESTORNADA`       | A política de editabilidade atual decide |
| `CONSUMIDA`, Bradesco       | Não há estorno por API. O cancelamento pede a forma de devolução e registra a saída como devolução manual                                                                                                 | Idem                                     |
| `INCERTA`                   | Recusado até a conciliação                                                                                                                                                                                | Recusado                                 |

Cancelar no provedor antes de abrir a transação fecha a corrida "o cliente pagou enquanto eu
cancelava": depois que o provedor confirma, o registro não pode mais ser pago. Se a transação
PostgreSQL falhar depois disso, o registro fica `CANCELADO` e a cobrança `ABERTA` sem registro ativo,
e a nova tentativa de cancelar a venda passa direto pela primeira linha da tabela.

Hoje o cancelamento só marca como `ESTORNADO` as transações já efetivadas que não são dinheiro, sem
movimentar conta. Para cobrança online isso não basta, porque o gateway devolve o dinheiro de fato e
o saldo da conta de repasse precisa cair.

### E. O cliente pagou de outra forma

O cliente que recebeu o link paga em dinheiro no balcão. A efetivação manual
(`effectFinancialTransactionCore`) passa a recusar com cobrança `ABERTA` e oferece a ação "receber de
outra forma": cancela o registro ativo no provedor, encerra a cobrança (`CANCELADA`) e efetiva a
transação com o método informado. É a troca de executor da seção 6 do modelo de dados.

A conciliação bancária que encontra no extrato o crédito de um boleto ainda `ABERTA` não efetiva a
transação diretamente. Ela dispara a consulta ao banco, e o pagamento entra pelo consumo da cobrança.
Assim a cobrança não fica aberta com o dinheiro já na conta.

### F. Contestação (chargeback)

`chargeback.received` vira o evento `CONTESTADA` na cobrança: uma `SAIDA` efetivada na conta de
repasse, com título da venda e alerta para a organização. A venda não é cancelada automaticamente; a
decisão comercial é da loja. Fica para a fase 4, junto com um status de registro para contestação.

## Consumo compartilhado

`consume.ts` hoje faz três coisas na mesma transação: trava e valida a tentativa, efetiva a transação
financeira e marca a tentativa consumida. A segunda parte não depende do executor e vira
`lib/finances/settle-sale-pending-transaction.ts`:

```ts
settleSalePendingTransaction({
  tx,
  organizationId,
  transactionId,
  expected: { valor: number; metodos: TPaymentMethodEnum[] },
  settlement: { metodo: TPaymentMethodEnum; provedorReferencia: string | null; autorId: string | null },
  executor: { tentativaPagamentoId: string } | { cobrancaId: string },
})
```

Ela trava a transação, recusa se foi efetivada por outro caminho ou cancelada, valida valor e método
e grava `dataEfetivacao`, `efetivacaoOrigem = "INTEGRACAO"`, `provedorReferencia` e a chave do
executor. Os efeitos pós-commit (cashback e emissão fiscal) viram `runSaleSettlementEffects`, chamada
pelos dois consumos e pela efetivação manual, que hoje repetem o mesmo trecho.

A extração é a primeira tarefa da fase 0 e precisa manter os testes do terminal passando sem
alteração.

## Financeiro

### Pagar.me (conta de repasse)

```txt
Pago:    ENTRADA efetivada  bruto       conta "Pagar.me"   (a transação pendente da venda)
Taxa:    SAIDA   efetivada  taxa        conta "Pagar.me"   lançamento taxasCobranca:<cobrancaId>
Repasse: transferência "Pagar.me" -> banco da empresa (manual + conciliação; automática na fase 4)
Estorno: SAIDA   efetivada  valor       conta "Pagar.me"   lançamento de estorno da venda
```

- A taxa não vem no pedido nem na cobrança da Pagar.me. Ela vem de `GET /core/v5/payables` (`fee`,
  `anticipation_fee`, `fraud_coverage_fee`, `payment_date`) e é lida por job depois do pagamento, com
  chave de idempotência própria. É o mesmo padrão de `processManagedSaleChannelFees`.
- `dataDisponibilidade` recebe o `payment_date` do recebível, para a conta de repasse mostrar o que
  está a liberar e o que está livre.
- O cartão parcelado é uma única transação na venda, como na maquininha
  (`TRANSACAO_UNICA`). O parcelamento é da adquirente, não do contas a receber.

### Bradesco (conta bancária)

```txt
Pago:   ENTRADA efetivada  valor do título  conta Bradesco  dataEfetivacao = data do pagamento
Tarifa: SAIDA   efetivada  tarifaPorBoleto  conta Bradesco  (só quando configurada)
```

- A API não informa data de crédito, tarifa nem juros e multa recebidos. A entrada é efetivada pelo
  valor do título. Diferenças por encargos ou tarifa real aparecem no extrato, e a conciliação
  bancária as resolve. A tarifa configurada é uma estimativa para o saldo não ficar otimista.
- Pago com atraso: quando a consulta trouxer o valor pago, a diferença vai para `valorJuros` e
  `valorMulta`, que já existem na transação. Isso só vale se o sandbox ou a produção confirmarem o
  campo.

### Caixa (sessão de venda)

A perna remota nasce **sem `sessaoVendaId`**. O dinheiro não passa pela gaveta nem pela maquininha
daquele caixa, e pode chegar dias depois. Carimbá-la na sessão faria a conferência do caixa esperar um
valor que não está lá. O código da sessão (`lib/sales-sessions/payment-terminal-pendencies.ts` e o
resumo por método) não consulta `payment_charges`, então cobrança remota aberta não bloqueia o
fechamento e não precisa de filtro.

### Fiscal

Nada muda na regra: a emissão automática roda quando a venda fica integralmente paga, pelos efeitos
pós-consumo. Para a loja, vale `docs/shop-sale-confirmation-payment-delivery-design.md` (entregue e
paga). A presença do consumidor continua sendo a da venda: balcão no PDV, internet na loja.

## Integração com os provedores

### Interface do adaptador

`lib/payment-charges/providers/types.ts`. Clientes HTTP em `lib/integrations/pagarme/` e
`lib/integrations/bradesco/` (convenção: `lib/integrations` é gestão, `data-connectors` é ingestão).
A orquestração (criação, consumo, cancelamento, cron, webhooks) mora em `lib/payment-charges/`, ao lado
de `lib/payment-attempts/`.

```ts
type TPaymentChargeProviderAdapter = {
	provider: "PAGARME" | "BRADESCO";
	capabilities: {
		metodos: TPaymentMethodEnum[];
		registroNaAbertura: boolean; // Pagar.me sim (lazy), Bradesco não (precisa da linha digitável)
		alteraVencimento: boolean; // Bradesco sim
		estorno: boolean; // Pagar.me sim, Bradesco não
		webhook: "CONSULTAR" | "GATILHO";
		divisao: boolean;
	};
	register(input: TRegisterChargeOrderInput): Promise<TPaymentChargeObservation>;
	fetch(ref: TChargeOrderRef): Promise<TPaymentChargeObservation>;
	cancel(ref: TChargeOrderRef): Promise<TPaymentChargeObservation>;
	changeDueDate?(ref: TChargeOrderRef, dataVencimento: Date): Promise<TPaymentChargeObservation>;
	refund?(ref: TChargeOrderRef, valor: number): Promise<TPaymentChargeObservation>;
	fetchFees?(ref: TChargeOrderRef): Promise<TPaymentChargeFee[]>;
	resolveWebhook(request: Request): Promise<{ integrationId: string; providerOrderId: string | null } | null>;
};
```

`TPaymentChargeObservation` é a evidência sanitizada (allowlist, como `TPaymentAttemptSanitizedResult`):
status do provedor, valor pago, método, parcelas, data, artefatos. Toda mudança de estado sai da
comparação entre a observação e o registro, pela máquina de estados. As diferenças entre provedores
moram nas `capabilities`, não em colunas.

### Webhooks

- **Pagar.me:** `POST /api/integrations/pagarme/webhook/[integrationId]/[segredo]`. A documentação
  lida não confirma assinatura nem autenticação do webhook; um segredo por integração no caminho,
  comparado com `webhookSegredoHash`, barra o ruído. A segurança real é a decisão 8: o evento só
  dispara uma consulta com a chave da loja. O payload traz `account.id`, que confere com `refExterno`.
- **Bradesco:** `POST /api/integrations/bradesco/webhook/[segredo]`, cadastrado pela própria conexão
  na API de webhook do banco (uma URL por CNPJ do beneficiário, até 100 caracteres). Sem autenticação
  documentada; o payload só identifica o título e dispara a consulta autenticada.
- Os dois arquivam o corpo em `external_events` antes de processar e respondem 200 rápido. O
  processamento roda em `waitUntil`.

### Cron `/api/cron/payment-charges` (a cada 5 minutos)

1. Registra registros `PENDENTE_REGISTRO` cujo `proximaSincronizacaoEm` venceu (com backoff; o
   Bradesco não roda entre 00h e 03h).
2. Consulta registros `REGISTRADO` sem notícia há algum tempo. Pagar.me: só como rede de segurança
   para webhook perdido. Bradesco: é o caminho principal, a cada hora e mais vezes perto do
   vencimento.
3. Expira cobranças cuja `dataExpiracao` passou: cancela o registro ativo no provedor, marca
   `EXPIRADA` e, na loja, cancela a venda.
4. Busca as taxas das cobranças `CONSUMIDA` da Pagar.me sem `valorTaxasProvedor`.
5. Retoma consumos de cobranças `PAGA` que não chegaram a `CONSUMIDA`.
6. Avisa a organização quando o certificado do Bradesco vence em até 30 dias.

O claim usa `bloqueadoEm` com `FOR UPDATE SKIP LOCKED`, como a fila fiscal.

## Conectar as integrações (Configurações > Integrações)

**Pagar.me.** A loja cola a chave secreta da própria conta. O backend valida a chave numa chamada à
API, lê o id da conta (`refExterno`), cria a conta de repasse e mostra a URL de webhook para a loja
cadastrar no painel da Pagar.me, com os eventos `order.paid`, `order.payment_failed`, `order.canceled`,
`checkout.canceled`, `charge.refunded` e `chargeback.received`. A documentação lida não mostra se o
webhook pode ser criado pela API; se puder, o backend o cria sozinho.

**Bradesco.** É um onboarding assistido e precisa estar descrito como tal na tela. Em produção, cada
empresa cria a própria organização e o próprio app no portal de desenvolvedores do Bradesco com o
certificado dela. Uma credencial nossa para todas as lojas é recusada pelo banco ("CNPJ ... não possui
relacionamento com o Bradesco"). O que a loja precisa ter antes:

- conta PJ com contrato de cobrança com os indicadores **175** (registro via webservice) e **182**
  (QR Code), pedidos ao gerente;
- um convênio novo para a API, diferente do usado em remessa/retorno;
- uma chave Pix cadastrada (o híbrido exige);
- certificado A1 com mais de 60 dias de validade;
- o `client_id` e o `client_secret` do app no portal (o secret só fica visível por 3 dias).

O formulário recebe esses dados, o arquivo `.pfx` e a senha. O backend extrai certificado e chave,
cifra, pede um token (`/auth/server-mtls/v2/token`, mTLS + `client_credentials`, 1 hora) para validar
tudo e pede a escolha da conta financeira `BANCO` que recebe.

## UX

**PDV (bloco de pagamento).** Cada perna ganha "como cobrar": receber agora, maquininha (hoje),
**enviar link** e **emitir boleto**. As opções só aparecem quando há integração ativa. O boleto fica
desabilitado com o motivo quando falta CPF/CNPJ ou endereço do cliente, e com atalho para completar o
cadastro.

**Depois de confirmar.** A tela de sucesso mostra a cobrança: o link com copiar, WhatsApp e QR na tela
para o cliente no balcão; ou a linha digitável com copiar, enviar e imprimir. A venda abre em seguida
com o mesmo bloco.

**Venda (detalhe e lista).** Um bloco "Cobrança" com estado ("Link enviado", "Boleto vence 05/12",
"Pago via Pix em 28/11 14:32", "Recebido a mais: devolver") e as ações reenviar, copiar, alterar
vencimento, emitir novo boleto, receber de outra forma e cancelar cobrança. O histórico mostra os
registros da cobrança. A lista de vendas filtra "cobrança em aberto".

**Envio.** Na fase 1, o envio é compartilhamento: `wa.me` com a mensagem pronta saindo do WhatsApp do
operador, ou cópia. O envio pela conexão oficial da loja exige um template de utilidade aprovado e
entra na fase 4.

**Página de pagamento.** Marca da loja (cor e logo da organização), itens, total e estado. Estados:
aberta, processando, paga, expirada e cancelada. Paga mostra o comprovante; expirada e cancelada
mostram "Fale com a loja" e o WhatsApp dela. Um checkout vencido não é um estado para o cliente: a
página emite outro. Precisa funcionar em celular com 400px.

**Financeiro.** A conta "Pagar.me" aparece na lista de contas com saldo, a liberar e livre. Nenhuma
tela nova: os recebimentos são as transações das vendas e as taxas são saídas da conta.

**Loja.** Etapa de pagamento com "Pagar agora" e "Pagar na entrega". O sucesso leva direto ao
pagamento, e a página do pedido mostra "Aguardando pagamento" até a confirmação.

**Admin.** Uma tela de cobranças lista `payment_attempts` e `payment_charges` juntas, com filtro por
executor. Ela destaca as cobranças `INCERTA`, as `PAGA` sem consumo, os registros `PENDENTE_REGISTRO`
há mais de 1 hora e os pagamentos excedentes. A tela atual de `/admin-dashboard/payment-attempts`
passa a ser uma aba dela.

## Taxa da plataforma (decisão 3)

O que a Pagar.me documenta:

- Divisão (split) existe entre **recebedores de uma mesma conta**: a conta da plataforma, com cada
  loja como recebedor (KYC por recebedor). Não há divisão documentada entre contas independentes, e
  é provável que não exista.
- A divisão é enviada na autorização, e pelo menos um recebedor responde por taxa, contestação e
  resto.
- Em link de pagamento, a divisão só vale para cartão e carteira digital, não para Pix nem boleto.
  Pix com divisão é documentado apenas para clientes "com afiliação Pagar.me".

Consequência: com a loja usando a **própria conta** (`CONTA_PROPRIA`, o ponto de partida), a taxa da
plataforma só pode ser cobrada por fora, isto é, apurada nas cobranças e faturada na assinatura
Stripe como um adicional por uso. Cobrar na fonte exige o modelo `RECEBEDOR`: a plataforma vira o
titular da conta Pagar.me, assume o contrato de marketplace e passa a responder por KYC e
contestações. Migrar lojas de um modelo para o outro é recadastrá-las.

O que o modelo já guarda para não travar essa decisão:

- `configuracao.modeloConta` e `recebedorId` na integração;
- `valorTaxaPlataforma` e `divisao` em cada cobrança;
- `capabilities.divisao` no adaptador.

Faturar por fora precisa apenas de `valorTaxaPlataforma` preenchido no consumo e de um relatório
mensal por organização. Por isso a recomendação é começar com conta própria e decidir o modelo
`RECEBEDOR` com o comercial da Pagar.me, perguntando especificamente por Pix com divisão.

## Fases

**Fase 0 — Fundação**

- Extração do núcleo de consumo (`settleSalePendingTransaction`, `runSaleSettlementEffects`), com os
  testes do terminal passando sem alteração.
- Tabelas `payment_charges`, `payment_charge_orders`, `payment_charge_events`; `cobrancaId` em
  `financial_transactions`; enums.
- `lib/integrations/secrets.ts` e `INTEGRATION_SECRETS_KEY` em todos os ambientes.
- Máquinas de estado da cobrança e do registro (puras, testadas).
- Bloqueio de edição, cancelamento e efetivação manual conhecendo a cobrança remota.
- Glossário no `CONTEXT.md`.

**Fase 1 — Link de pagamento no PDV (Pagar.me)**

- Conexão, conta de repasse, adaptador (registro por `checkout`, consulta, cancelamento, estorno,
  recebíveis).
- `/pagamento/[token]`, webhook, cron, taxas.
- Perna "Enviar link" no PDV, bloco de cobrança na venda e tela de admin.
- Homologação no sandbox (`sdx-api.pagar.me`).

**Fase 2 — Checkout online da loja**

- `AGUARDANDO_PAGAMENTO`, configuração `online` da loja, etapa de pagamento.
- Expiração com cancelamento automático.
- Aviso, ticket e impressão movidos para o consumo.

**Fase 3 — Boleto Bradesco**

- Onboarding assistido, cliente mTLS, registro, consulta, baixa e alteração de vencimento.
- Render do boleto na página (código de barras intercalado 2 de 5 e QR).
- Homologação: o sandbox não simula pagamento. O primeiro pagamento real precisa ser um boleto de
  valor baixo, em produção, acompanhado.
- Pode vir antes da fase 2 se o cliente que pediu o boleto tiver prazo. Ela só depende da fase 0.

**Fase 4 — Depois**

- Repasses automáticos (`/settlements`, `/transfers` da Pagar.me viram transferências entre contas).
- Contestação, envio pelo WhatsApp oficial, taxa da plataforma, Mercado Pago.

## Testes

- **Máquinas de estado (puro):** cada observação em cada estado da cobrança e do registro; evidência
  repetida é no-op; pagamento num registro de cobrança já paga, cancelada ou expirada vira excedente,
  nunca consumo.
- **Consumo compartilhado:** os testes atuais do terminal sem alteração; cobrança consumida uma vez sob
  webhook e cron concorrentes (o índice único em `cobranca_id` é a defesa); `A_DEFINIR` vira o método
  pago; a transação nunca recebe os dois executores.
- **Registro:** duas aberturas simultâneas da página criam um único pedido; timeout seguido de
  consulta não duplica o título.
- **Troca de executor:** "receber de outra forma" cancela no provedor antes de efetivar; se o provedor
  responde "já pago", nada é efetivado manualmente.
- **Cancelamento:** falha depois do cancelamento no provedor é recuperada na nova tentativa.
- **Loja:** retido some do quadro e da contagem; pago entra em `NAO_INICIADO` uma vez; expirado
  devolve cashback e cupom uma vez.
- **Adaptadores:** fixtures gravadas do sandbox da Pagar.me; do Bradesco, fixtures montadas com o
  layout do manual, já que o sandbox só responde cenários fixos.
- **Caixa:** cobrança remota aberta não bloqueia o fechamento nem entra na conferência.

## Riscos e pontos a validar

**Pagar.me (validar no sandbox)**

- Unidade de `expires_in`: a página do Pix diz segundos, a do checkout diz minutos.
- Autenticação do webhook e política de reenvio. A documentação lida não as descreve.
- Endpoint e parâmetros de cancelamento e estorno parcial de cobrança.
- Nome do evento de contestação: `charge.chargedback` foi substituído por `chargeback.received`
  (migração até 30/09/2026).
- Depois de reprocessamento antifraude, o pagamento ganha um `charge_id` novo. A chave do registro é
  o `order_id`, nunca o `charge_id`.
- Mudanças de 2026 em recebíveis: paginação só por cursor, `payable.id` vira string de 64 caracteres
  e `GET /payables/{id}` deixa de existir.
- Se o checkout hospedado coleta os dados do pagador ou se precisamos mandar `customer` completo
  (o Pix exige nome, e-mail, documento e telefone).

**Bradesco (validar com o banco e na homologação)**

- **Pagamento em dobro no mesmo título.** Um relato de 2024 diz que pagar pelo Pix não baixa o código
  de barras, e o boleto continua pagável. Outro diz que o status 51 indica Pix pago. Se o risco se
  confirmar, depois de um pagamento via Pix o cron pede a baixa. Um segundo pagamento no mesmo título
  não aparece como registro novo; ele só seria visto no extrato, e a conciliação o trata como
  pagamento excedente.
- Se o nosso número no híbrido (`ctitloCobrCdent`) é gerado por nós ou pelo banco.
- Unidade do valor: texto `"150.00"` no convencional e centavos no híbrido.
- Se o retorno do híbrido traz código de barras (há relatos conflitantes) e se a consulta traz o valor
  pago.
- Campos obrigatórios do pagador, regras de texto (só letras, números e espaço) e tamanhos de endereço.
- Negociação com 18 dígitos no registro e 11 na consulta.
- Como o banco se autentica ao chamar o webhook.
- Limites de requisição não documentados.

**Produto**

- O link do PDV vale até ser pago ou cancelado (`validadeLinkHoras` nulo por padrão). Vale confirmar
  se alguma loja quer validade curta.
- O fiscal emite no pagamento. Para uma venda de balcão paga por link horas depois, a nota sai depois
  que o cliente foi embora. É a regra atual para pendências; vale confirmar que serve.

## Stripe Connect

Implementado como terceiro provedor do mesmo módulo, atrás de `lib/payment-charges/release.ts`.
A integração é **Standard via OAuth read_write**, na plataforma **RECOMPRACRM** exclusivamente.
State em cookie httpOnly vinculado à organização, callback sempre com redirect de resultado para
Integrações, tokens descartados. Persistimos apenas conta `acct_…`, livemode, conta financeira,
métodos/validade e taxaPlataformaBps (zero por padrão), além dos campos comuns de integração.
Não há acesso à conta SYNCRONIZA nem alteração de billing/webhook de assinatura da plataforma.

Cobranças são **direct charges** via Checkout Session payment, sempre no contexto stripeAccount
da loja, com BRL/centavos, um item, client_reference_id = numeroProvedor e metadata registroId /
cobrancaId. Cartão é **à vista na v1**. Pix e boleto são opcionais por configuração; somente cartão
é habilitado inicialmente. application_fee_amount é enviado apenas com taxaPlataformaBps positivo.
Conta de repasse `STRIPE:<integracaoId>`, taxas pelo balance_transaction mais application fee,
disponibilidade real por available_on. Nenhuma tabela nova; exclusão de organização já cobre os
registros, as contas, as integrações e o inbox existente.

Registro idempotente `payment-charge-order:<registroId>` procura antes de criar; lookup sem ID
pagina sessões desde inserção menos 5 minutos e compara client_reference_id, sem criar. Consulta
expande PaymentIntent/latest_charge/balance_transaction/refunds. Sessão open = REGISTRADO;
complete/paid = PAGO com amount_received e método real; complete/unpaid = REGISTRADO com voucher
assíncrono (não reutilizar expiração do checkout para renovar boleto emitido); expired = EXPIRADO.
Valor divergente permanece PAGO e vira INCERTA no núcleo. Estorno integral = ESTORNADO;
parcial/pendente e disputa permanecem PAGO, identificados no admin.

Cancelar usa expire para sessão open e tenta cancelamento do PaymentIntent para boleto completo
não pago, sempre com nova consulta inclusive após recusa. Nunca estorna. Estorno só aceita um
pagamento único e exato, usa `charge-refund:<registroId>:<centavos>` e não repete pending. Taxas
ausentes continuam vazias para o backoff existente. Nenhuma chamada externa ocorre em lock.

### Deploy e configuração Stripe

**Migração 0167 aplicada em produção em 28/11/2026 (18h39 BRT)**, arquivo
`drizzle/0167_stripe_connect_integration.sql`, via `scripts/apply-sql-migration.ts`, com autorização
explícita. STRIPE_CONNECT confirmado em integration_type por consulta ao catálogo após a execução.
Publicação do código é uma etapa separada; não executar migrações contra produção durante desenvolvimento.
Reusar STRIPE_RECOMPRACRM_SECRET_KEY e adicionar **STRIPE_RECOMPRACRM_CONNECT_CLIENT_ID** e
**STRIPE_RECOMPRACRM_CONNECT_WEBHOOK_SECRET**. NEXT_PUBLIC_APP_URL deve ser canônico.

Configurar redirect OAuth `/api/integrations/stripe-connect/oauth/callback` e endpoint de
**contas conectadas** `/api/integrations/stripe-connect/webhook` no Dashboard da RECOMPRACRM.
Eventos: checkout.session.completed, checkout.session.async_payment_succeeded,
checkout.session.async_payment_failed, checkout.session.expired, charge.refunded,
charge.dispute.created e account.application.deauthorized. O endpoint valida assinatura do corpo
bruto, resolve event.account, arquiva em external_events (origem STRIPE_CONNECT) e processa em
waitUntil, reconsultando a Stripe. Conta desconhecida = 200 sem trabalho; deautorização desativa,
sem criar cobrança. Payload de evento nunca é evidência de pagamento.

### Limites Brasil e homologação

Pix **invite-only**, habilitado em cada conta da loja; boleto entre **R$ 5 e R$ 49.999,99**;
cartão **à vista**; Pix e boleto retidos **2 dias antes do repasse**. Validar elegibilidade real
da conta em vez de deduzi-la da documentação pública de disponibilidade.

Homologar OAuth Standard, métodos habilitados, documentos/endereço coletados pelo Checkout,
voucher e expiração do boleto, retorno e corridas pagar/cancelar, estorno pendente, dispute,
deautorização e atraso de taxas. Há duas restrições documentadas a conferir com a Stripe: a
[API restringe cancelamento direto de intents vinculados a Checkout](https://docs.stripe.com/api/payment_intents/cancel)
e [boleto não suporta estorno via API](https://docs.stripe.com/payments/boleto). Recusas não são
convertidas em confirmação: preservam o registro e exigem intervenção pelo fluxo existente.
Conferir fee_details/application_fee_amount para não duplicar taxa antes de ativar taxa de plataforma.
Runbook completo e testes offline: seção Stripe Connect em `lib/payment-charges/README.md`.

## Asaas

O quarto provedor usa uma API Key cifrada por integração, em Sandbox ou Produção, sem alterar o
billing da plataforma. A conexão descobre a carteira autenticada com `/wallets/` e provisiona
`ASAAS:<integracaoId>`. Esta entrega não cria subcontas, OAuth, split ou tarifa de plataforma.
GET/POST/DELETE em `/api/integrations/asaas` seguem permissões e release gate dos demais provedores;
o card fica ao lado deles. Nenhuma tabela nova: exclusão de organização usa os fluxos existentes.

O adaptador possui transporte injetável e mapeamento puro. Cria cliente por documento e cobrança
avulsa em `/payments`, com `externalReference = registroId`, moeda BRL em reais, retorno ao link
público e sem multa/juros/desconto. Vencimento configurável (padrão três dias). Pix, boleto e
cartão à vista são oferecidos separadamente no PDV; a loja aceita Pix ou cartão, um por configuração
Asaas. Não usar `UNDEFINED`, pois não restringe a fatura à lista local de métodos aceitos.

`CONFIRMED`/`RECEIVED` mapeiam para `PAGO` com valor bruto e método da consulta; diferenças passam
à máquina de estados e ficam `INCERTA`. `REFUNDED` fecha o estorno; estorno pendente/parcial e
chargeback preservam pagamento e expõem o status ao admin. Cobrança excluída fica cancelada,
salvo se já paga. `OVERDUE` não prova cancelamento; recebimento manual em dinheiro e estados
desconhecidos bloqueiam a automação para conciliação. Taxas usam bruto menos líquido disponível;
antes da disponibilidade retornam lista vazia para o backoff comum.

Cancelamento usa DELETE apenas para pendentes, com nova consulta mesmo em erro; não faz estorno.
Devolução automática exige Pix/cartão, valor integral e nenhuma divergência ou devolução parcial.
Boleto requer devolução assistida pelo portal; o admin consulta novamente depois da conclusão.

Sem idempotência de criação documentada no Asaas, buscas por referência não autorizam repetir
POST após resposta perdida. A migração `0169_asaas_integration.sql` adiciona o enum `ASAAS` e
`registro_enviado_em`/`estorno_enviado_em` no registro. Reservas condicionais antes do HTTP impedem
dois envios concorrentes e sobrevivem a crashes e retries do admin. Reconsulta paginada recupera
o pagamento quando encontrado; ausência após envio e referências duplicadas exigem conciliação,
sem encerrar o registro para emitir outro. Essa migração foi **aplicada no banco compartilhado em
30/11/2026**, após autorização, via `scripts/apply-sql-migration.ts`; enum e colunas foram conferidos.

Webhook por integração: `/api/integrations/asaas/webhook/<integracaoId>`, autenticado pelo header
`asaas-access-token` com segredo dedicado exibido uma única vez ao conectar (somente hash no banco).
Configurar no Dashboard Asaas os eventos de criação/atualização, confirmação/recebimento,
vencimento/exclusão, devolução integral/parcial/em processamento e as três fases de chargeback,
conforme lista exata no README e na tela. Arquivar em `external_events` com origem `ASAAS`;
processar em `waitUntil` reconsultando a API. Nunca consumir a venda usando só o payload.

Não há variável global de chave Asaas. Reutilizar `INTEGRATION_SECRETS_KEY`, `NEXT_PUBLIC_APP_URL`
e `PAYMENT_CHARGES_ORGANIZATIONS`; homologar em organização restrita antes da liberação ampla.
Pendências de homologação e procedimento para respostas perdidas: seção Asaas em
`lib/payment-charges/README.md`. Testes offline: `npm run test:asaas`, incluído em
`test:payment-charges`; cenários de métodos também cobertos em `test:shop-online-payment`.

Referências Asaas: [cobrança](https://docs.asaas.com/reference/criar-nova-cobranca),
[identidade da conta](https://docs.asaas.com/reference/recuperar-walletid),
[webhook](https://docs.asaas.com/docs/sobre-os-webhooks),
[eventos de cobrança](https://docs.asaas.com/docs/webhook-para-cobrancas),
[estorno](https://docs.asaas.com/docs/estornos).

## Referências

- Pagar.me: [checkout](https://docs.pagar.me/reference/checkout-2), [Pix](https://docs.pagar.me/reference/pix-2),
  [link de pagamento](https://docs.pagar.me/reference/criar-link.md),
  [eventos de webhook](https://docs.pagar.me/reference/eventos-de-webhook-1.md),
  [split](https://docs.pagar.me/reference/split-1), [recebedores](https://docs.pagar.me/docs/recebedores-2.md),
  [recebíveis](https://docs.pagar.me/reference/retornando-recebíveis.md),
  [mudanças financeiras 2026](https://docs.pagar.me/docs/financeiro.md)
- Bradesco (o portal oficial recusou a conexão durante a pesquisa; fontes secundárias):
  [kmee/brbank — dúvidas Bradesco](https://github.com/kmee/brbank/blob/main/docs/bradesco-duvidas.md),
  [guia SGP do híbrido](https://bookstack.sgp.net.br/books/carteiras-bancarias/page/guia-de-integracao-bradesco-hibrido),
  [guia IXC](https://wiki-erp.ixcsoft.com.br/documentacao/guias-tutoriais/carteira-de-cobranca/integracoes-carteira-de-cobranca/integracoes-bancarias---api/integracoes/api-banco-bradesco.html),
  [fórum ACBr](https://www.projetoacbr.com.br/forum/topic/73557-implementar-boleto-hibrido-bradesco/page/7/)
- No repositório: `lib/payment-attempts/README.md`, `CONTEXT.md` (pagamentos presenciais),
  `docs/shop-sale-confirmation-payment-delivery-design.md`, `docs/bank-reconciliation-design.md`,
  `docs/dev-planning/payment-installment-behavior-by-financial-account-plan.md`.
