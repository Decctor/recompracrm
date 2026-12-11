# Competições de Vendedores — Modelo, Apuração e Ranking por WhatsApp

> Status: **v1 implementada** (ver §13 para o mapa dos arquivos e os passos de deploy).
> Decisões: (1) entra no plano base; (2) uma competição vigente por organização;
> (3) prêmio em dinheiro vira conta a pagar quando a organização tem ERP; (4) metas e
> competições ficam separadas — a meta entra na competição só como métrica.

---

## 1. Conceito em uma frase

Uma competição é **uma regra de pontuação sobre fatos que já existem**, aplicada a um período,
com prêmio para quem se destaca e um ranking que chega ao WhatsApp de cada vendedor toda semana.

## 2. O que já existe e é reaproveitado

| Peça | Onde | Papel aqui |
|---|---|---|
| Crédito da venda | `sales.vendedorId` (não `operadorVendedorId`) | Quem pontua. O schema já diz: "o vendedor recebe o crédito da venda (metas, rankings)". |
| Cliente novo | `clients.primeiraCompraId` → venda → `vendedorId` | Quem trouxe o cliente. Índice `org + primeiraCompraData` já existe. |
| Meta individual | `goals_sellers` (`objetivoValor`, `objetivoQtdeVendas`, `objetivoNovosClientes`) | Métrica `ATINGIMENTO_META`, com o rateio de `getSellerSaleGoal`. |
| Ranking ao vivo | `/api/sellers/stats/ranking` | Passa a usar o catálogo de métricas daqui (e perde o N+1 das metas). |
| Envio pela plataforma | `lib/sellers/operator-access/send.ts` | Mesmo esqueleto: cabeçalho satori → upload de mídia → template. |
| Recorrência | `cron/reports/weekly` | Mesmo padrão de cron, data aplicável e "pular se vazio". |
| Contas a pagar | `accounting_entries` + `financial_transactions` (`SAIDA`) | Destino do prêmio em dinheiro com ERP. |

## 3. Primitivos (princípios fundamentais)

| Primitivo | O que é | Onde vive |
|---|---|---|
| **Fato** | Evento atribuível a um vendedor num instante | Tabelas existentes. Nunca duplicado. |
| **Métrica** | Função `fatos(vendedor, período) → número` | **Código** — catálogo, como os formatos dos kits visuais |
| **Critério** | Métrica + pontos por unidade + parâmetros | `jsonb` da competição |
| **Período** | `[início, fim)` no fuso da operação | Linha própria, gerada pela recorrência |
| **Participantes** | Quem concorre | Regra (`TODOS_ATIVOS`) ou lista |
| **Premiação** | O que se ganha, por posição ou pontuação mínima | `jsonb` da competição |
| **Resultado** | Pontuação e posição | **Derivado** com o período aberto; **congelado** na apuração |
| **Envio** | Uma mensagem a um vendedor sobre um período | Log (idempotência e auditoria) |

**Regra de persistência:** guarda-se só o que não pode ser recalculado ou o que não pode mudar
depois de anunciado.

- O ranking ao vivo **não** é guardado: é um `GROUP BY vendedor_id` sobre
  `idx_sales_org_data_venda`. Um cache seria uma segunda verdade que diverge a cada cancelamento.
- O resultado apurado **é** guardado: depois de anunciado "a Ana ganhou R$ 300", uma venda
  cancelada na terça seguinte não tira o prêmio dela. Deixou de ser derivado; é fato histórico.
- Recorrência é **uma regra, muitos períodos** — não uma cópia da competição por semana. Cada
  período apurado guarda a cópia das regras que valeram, para editar a regra sem reescrever o passado.
- Status não é coluna: "em andamento" e "aguardando apuração" saem das datas. Só as decisões
  humanas são gravadas (publicar, cancelar, apurar).

## 4. Modelo de dados

```typescript
// services/drizzle/schema/seller-competitions.ts

export const sellerCompetitions = newTable("seller_competitions", {
	id, organizacaoId,
	titulo: text("titulo").notNull(),                  // "Ranking semanal", "Natal 2026"
	descricao: text("descricao"),
	recorrencia: sellerCompetitionRecurrenceEnum("recorrencia").notNull(), // NENHUMA | SEMANAL | MENSAL
	dataInicio: timestamp("data_inicio").notNull(),
	dataFim: timestamp("data_fim"),                    // null = recorrente sem fim
	criterios: jsonb("criterios").$type<TSellerCompetitionCriterion[]>().notNull(),
	premiacoes: jsonb("premiacoes").$type<TSellerCompetitionPrize[]>().notNull(),
	escopoParticipantes: sellerCompetitionParticipantScopeEnum("escopo_participantes").notNull(), // TODOS_ATIVOS | SELECIONADOS
	exibicaoIdentidade: sellerCompetitionIdentityDisplayEnum("exibicao_identidade").notNull(),    // NOMINAL | ANONIMA
	exibicaoValores: sellerCompetitionValueDisplayEnum("exibicao_valores").notNull(),            // VALORES | SO_PONTOS
	envioRanking: jsonb("envio_ranking").$type<{ ativo: boolean; diaSemana: number; hora: number }>(),
	dataPublicacao: timestamp("data_publicacao"),      // null = rascunho
	dataCancelamento: timestamp("data_cancelamento"),
	autorId, dataInsercao,
});

// Só quando escopoParticipantes = SELECIONADOS.
export const sellerCompetitionParticipants = newTable("seller_competition_participants", {
	id, organizacaoId, competicaoId, vendedorId,      // unique (competicaoId, vendedorId)
});

export const sellerCompetitionPeriods = newTable("seller_competition_periods", {
	id, organizacaoId, competicaoId,
	inicio: timestamp("inicio").notNull(),
	fim: timestamp("fim").notNull(),
	dataApuracao: timestamp("data_apuracao"),          // null = aberto (ranking ao vivo)
	apuracaoAutorId: varchar("apuracao_autor_id"),     // null = apurado pelo cron
	regras: jsonb("regras").$type<TSellerCompetitionRulesSnapshot>(), // cópia de critérios + premiações
	// unique (competicaoId, inicio)
});

export const sellerCompetitionResults = newTable("seller_competition_results", {
	id, organizacaoId, periodoId, vendedorId,
	pontuacao: doublePrecision("pontuacao").notNull(),
	posicao: integer("posicao").notNull(),
	metricas: jsonb("metricas").$type<Partial<Record<TSellerCompetitionMetric, number>>>().notNull(),
	premiacaoDescricao: text("premiacao_descricao"),   // null = não premiado
	premiacaoValor: doublePrecision("premiacao_valor"), // null = prêmio não monetário
	// Prêmio em dinheiro com ERP: a entrega é a efetivação da transação (seção 8).
	lancamentoContabilId: varchar("lancamento_contabil_id").references(() => accountingEntries.id, { onDelete: "set null" }),
	// Sem ERP ou prêmio não monetário: o gestor marca à mão.
	dataEntregaPremio: timestamp("data_entrega_premio"),
	// unique (periodoId, vendedorId)
});

export const sellerCompetitionNotifications = newTable("seller_competition_notifications", {
	id, organizacaoId, periodoId, vendedorId,
	referencia: text("referencia").notNull(),          // "PARCIAL:2026-12-07" | "RESULTADO"
	telefone: text("telefone").notNull(),
	whatsappMessageId: text("whatsapp_message_id"),
	status: sellerCompetitionNotificationStatusEnum("status").notNull(), // ENVIADA | FALHOU | PULADA
	erro: text("erro"),
	dataEnvio: timestamp("data_envio").defaultNow().notNull(),
	// unique (periodoId, vendedorId, referencia) — o cron pode reexecutar sem duplicar
});

// sellers: opt-out do ranking no WhatsApp pessoal.
recebeRankingWhatsapp: boolean("recebe_ranking_whatsapp").notNull().default(true),
```

Enums em `schema/enums.ts` e `schemas/enums.ts`, conforme o CLAUDE.md.

**Por que `criterios` e `premiacoes` são `jsonb`:** nunca são consultados fora da própria
competição, são lidos e gravados juntos e validados por Zod — o mesmo caso do `configuracao`
dos kits visuais.

```typescript
type TSellerCompetitionCriterion = {
	metrica: TSellerCompetitionMetric;
	pontosPorUnidade: number;                          // 1 pt a cada R$ 10 → 0.1
	parametros?: { valorMinimoVenda?: number; minimoVendas?: number; canaisIds?: string[] };
};
type TSellerCompetitionPrize =
	| { tipo: "POSICAO"; posicao: number; descricao: string; valor?: number | null }
	| { tipo: "PONTUACAO_MINIMA"; pontos: number; descricao: string; valor?: number | null };
```

## 5. Uma competição vigente por vez (decisão 2)

**Invariante:** numa organização, duas competições publicadas e não canceladas não têm
períodos que se sobrepõem. Rascunhos não contam; competições futuras podem ser agendadas
desde que não colidam com a vigente.

No banco, como restrição de exclusão (escrita à mão na migração — o Drizzle não a expressa):

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE ampmais_seller_competitions
	ADD CONSTRAINT seller_competitions_uma_vigente
	EXCLUDE USING gist (
		organizacao_id WITH =,
		tsrange(data_inicio, data_fim, '[)') WITH &&   -- data_fim null = sem fim
	)
	WHERE (data_publicacao IS NOT NULL AND data_cancelamento IS NULL);
```

A rota de publicação checa antes e devolve mensagem legível; a restrição garante o invariante
contra corrida e contra qualquer outro caminho de escrita.

Consequência de UX: um ranking semanal sem fim bloqueia tudo. Para lançar "Natal 2026", a tela
oferece **encerrar o ranking semanal na véspera** (grava `dataFim`) e, ao fim do Natal,
**duplicar** o ranking semanal com as mesmas regras. Nada de "pausar" — pausa é um terceiro
estado que só existiria para contornar o invariante.

Como só há uma vigente, também só há um envio semanal por vendedor: o problema de mensagens
concorrentes desaparece.

## 6. Pontuação

**Um modo só: pontos por unidade.** "1 pt a cada R$ 10, 20 pts por cliente novo."

- O vendedor faz a conta de cabeça — transparência é o que motiva.
- "Ranking só por faturamento" é um critério com peso 1.
- Justiça entre turnos/meio período: a métrica `ATINGIMENTO_META` (pontos por ponto percentual).

Rejeitados: normalização pelo líder ou z-score (opaco — ninguém sabe o que fazer para subir) e
soma de posições/Borda (boa estatística, péssima motivação).

**Empate:** mesma pontuação, mesma posição (ordem 1, 1, 3). **Cada empatado leva o prêmio da
posição.** A regra é automática porque a apuração roda sozinha; o gestor que não pretende pagar
um prêmio cancela a transação dele no financeiro. Sem pontos, sem prêmio. Prêmios por posição e
por pontuação mínima se somam na mesma linha.

## 7. Catálogo de métricas v1

`lib/seller-competitions/metrics.ts` — registro em código, puro onde der, testado
(`npm run test:seller-competitions`). Base comum: `statusVenda = 'CONFIRMADA'`,
`vendedorId IS NOT NULL`, `dataVenda` no período.

| Métrica | Definição | Parâmetro de proteção |
|---|---|---|
| `VALOR_VENDIDO` | Σ `valorTotal` | — |
| `QUANTIDADE_VENDAS` | contagem | `valorMinimoVenda` (senão uma venda vira três) |
| `TICKET_MEDIO` | Σ valor ÷ contagem | `minimoVendas` (senão uma venda grande sozinha vence) |
| `NOVOS_CLIENTES` | clientes cuja `primeiraCompraId` é venda do vendedor no período | `valorMinimoVenda` da primeira compra |
| `VENDAS_IDENTIFICADAS` | vendas com `clienteId` | `valorMinimoVenda` |
| `ATINGIMENTO_META` | % de `goals_sellers.objetivoValor` rateada ao período | — |

`VENDAS_IDENTIFICADAS` é a métrica estratégica: faz o balcão cadastrar o cliente, e é com cliente
identificado que cashback, campanhas e RFM funcionam.

A venda conta para `sales.vendedorId` (quem vendeu), nunca para `operadorVendedorId` (quem
registrou no caixa).

v2: filtro por canal (`canaisIds`), produtos em foco (`sale_items`), reativações (cliente em segmento de risco que comprou),
recompra na carteira (`client_seller_references`), tarefas da Rotina do Vendedor.

## 8. Prêmio em dinheiro e Financeiro (decisão 3)

O prêmio vira conta a pagar **só quando as duas coisas valem**: `premiacaoValor > 0` e
`configuracao.recursos.erp.acesso`. Fora disso o prêmio é descritivo e o gestor marca a entrega
em `dataEntregaPremio`.

Na apuração, para cada resultado premiado em dinheiro, na mesma transação:

1. `accounting_entries` com origem nova `PREMIACAO` (valor adicionado a
   `accountingEntryOriginTypeEnum`), título "Premiação · {competição} · {vendedor}",
   `dataCompetencia` = fim do período, `chaveIdempotencia` = `premiacao:<resultadoId>`.
2. Contas por um novo bloco padrão `lancamentosPadrao.premiacoes`, resolvido por
   `resolveAccountingDefaultAccountIds` como os demais: débito `despesas_comerciais` (6.3),
   crédito `contas_pagar` (2.2). A organização pode trocar nas configurações contábeis.
3. `financial_transactions` `SAIDA`, pendente, `dataPrevisao` = apuração + 5 dias
   (`PRIZE_PAYMENT_FORECAST_DAYS`), na conta financeira PIX padrão da organização. A apuração é
   automática, então não há tela para escolher a data; o financeiro edita a previsão.
4. `seller_competition_results.lancamentoContabilId` aponta para o lançamento — mesmo sentido de
   `purchases.lancamento_contabil_id`.

**"Entregue" tem uma fonte só por resultado:** com lançamento, é a transação efetivada (a tela de
competições lê de lá e o botão "marcar como pago" efetiva a transação); sem lançamento, é
`dataEntregaPremio`. Nunca os dois.

Sem retroatividade: uma organização que ganhar ERP depois não recebe lançamentos dos prêmios
antigos.

O sistema registra; a natureza trabalhista do prêmio (habitualidade, folha) é decisão do
contador da loja, não nossa. A conta padrão é comercial e editável justamente por isso.

## 9. Anonimato

Dois eixos independentes, porque são incômodos diferentes:

- **Identidade** (`NOMINAL` | `ANONIMA`) — quem está acima de mim.
- **Magnitude** (`VALORES` | `SO_PONTOS`) — quanto o colega fatura. Vale mesmo com nomes visíveis.

**O dado nem sai do servidor.** "Borrado" nunca é blur sobre o nome real: texto borrado às vezes
se recupera e o comprimento do nome já entrega a pessoa.

- **Imagem do WhatsApp:** uma imagem por vendedor, com a linha dele destacada. As outras linhas
  são *placeholders* desenhados pelo satori (barras com aparência de texto borrado); os nomes
  nunca chegam ao renderizador.
- **App:** a API devolve `nome: null, avatarUrl: null` (e métricas em R$ nulas com `SO_PONTOS`)
  para quem vê vinculado a um vendedor sem permissão de gestor. A UI desenha o skeleton.
- O gestor sempre vê tudo.

## 10. Envio semanal

**Plano base (decisão 1):** todas as organizações com acesso vivo
(`resolveOrganizationSubscriptionAccess` — em teste ou pagante). Organização bloqueada não recebe.
Sem cota — o CLAUDE.md proíbe limites de uso; o custo da Meta é absorvido.

- Template no número da plataforma, `recompracrm_ranking_vendedor`, categoria MARKETING,
  parâmetros nomeados (`lib/seller-competitions/whatsapp-template.ts`). Um template para a
  parcial e o resultado (muda `tipo_ranking`). Corpo: nome, competição, loja, período, posição,
  pontos e **a frase de destaque** — distância para a próxima posição, liderança ou o prêmio.
  Botão URL `https://recompracrm.com.br/redirects?link={{1}}` com o código do link do vendedor.
  Registrar com `npx tsx scripts/create-seller-ranking-template.ts` (mesma WABA e token do
  template de acesso do operador) e esperar a aprovação antes de ligar a rotina.
- Cabeçalho 1200×628 (`ranking-header.tsx`, satori), desenhado para o tamanho em que é visto:
  no balão do WhatsApp a imagem tem ~300pt de largura, então 1px vira ~0,25pt e texto abaixo de
  ~30px fica ilegível. Uma coisa só é grande — **a posição de quem recebe** ("6º", "lugar de 7",
  os pontos e uma frase curta: "a 92,5 pts do 5º", "PREMIADO", "NA LIDERANÇA"). Ao lado, o placar
  com no máximo quatro linhas (`selectCompactStandingRows(rows, 4)`: os quatro primeiros, ou o
  pódio, reticências e a linha de quem recebe, que diz "Você"); nomes encurtados para primeiro e
  último. Loja, competição e período, que o texto da mensagem já repete, ficam numa faixa
  discreta no topo; a assinatura da RecompraCRM num canto (o rodapé do template já a traz).
  Só pontos, nunca R$ — nem a descrição do prêmio, texto livre que pode citar valor: a imagem é
  encaminhável. Enviada como **mídia (`id`)**, nunca URL pública.
- **Rotina horária** (`/api/cron/seller-competitions`, minuto 7):
  1. sincroniza os períodos de cada competição publicada;
  2. **apura** o período encerrado na `hora` do dia seguinte ao último dia (folga para as
     integrações) — sozinha, sem confirmação do gestor — e manda o **resultado**
     (`referencia = RESULTADO`). Apuração atrasada mais de 48 h ainda acontece, mas não manda
     mensagem velha;
  3. em períodos **maiores que uma semana** (mensal, período único longo), manda a **parcial** no
     `diaSemana` a partir da `hora` (`referencia = PARCIAL:<dia>`), nunca no primeiro nem no
     último dia. No semanal, o resultado já é a mensagem da semana.
- "Apurar agora" na tela antecipa a mesma apuração para um período já encerrado e envia o
  resultado em seguida.
- **Pula** (registra `PULADA` com motivo): sem celular discável, `recebeRankingWhatsapp = false`.
  Não manda nada quando ninguém pontuou.
- **Idempotência:** a linha `(periodoId, vendedorId, referencia)` é reivindicada antes do envio
  (nasce `FALHOU` e vira `ENVIADA` com o id da Meta), então rotina e botão cruzados não duplicam.

**Página do vendedor:** o botão abre `/seller-ranking/<codigo>` pelo primitivo de links (tipo
`RANKING_VENDEDOR`, um código por (competição, vendedor), `lib/seller-competitions/seller-link.ts`).
O código diz **quem** está vendo; a **senha de operador** (a mesma do caixa, 5 dígitos) prova
que é ele — o link encaminhado sozinho não abre o placar, que mostra os valores do próprio
vendedor em R$ e, conforme a competição, os nomes e valores dos colegas
(`lib/seller-competitions/ranking-access.ts`, puro e testado):

- A senha é pedida uma vez por aparelho (`POST /api/seller-ranking/access`) e vira um cookie
  httpOnly por link (`ranking_acesso_<linkId>`, path `/seller-ranking`), assinado com uma chave
  derivada (HKDF) de `INTEGRATION_SECRETS_KEY`. A assinatura inclui uma impressão da senha, nunca
  a senha: trocar a senha de operador desliga todos os aparelhos liberados com a antiga.
- **Só senha forte abre a página** (`isWeakOperatorPassword`, `lib/sellers/operator-access/password.ts`):
  fora de 5 dígitos, abaixo de `01000` (a antiga sequência dos convites), dígitos repetidos ou
  escada (`12345`) é fraca, e a página pede ao vendedor que o gestor gere uma nova. Todo vendedor
  novo nasce com senha sorteada (`generateOperatorPassword`); as antigas são trocadas **sob demanda**
  no cadastro ("gerar nova senha e enviar"), nunca em massa, porque a senha também é o que o
  operador digita no caixa. `GET /api/sellers` não devolve a senha nas listas, e no `byId`
  só para quem tem `usuarios.editar`.
- **Limite de tentativas por link**, não só por IP — quem tem o link encaminhado troca de IP à
  vontade, e a senha tem 100 mil combinações: 5 erros por hora bloqueiam o link por uma hora
  (inclusive para a senha certa); 20 erros por IP em 15 minutos bloqueiam o IP. A tentativa é
  reservada (gravada como falha) **antes** de conferir a senha e devolvida se ela estiver certa:
  contar antes e gravar depois deixava uma rajada paralela passar inteira pela contagem. As falhas ficam em
  `access_events` (`RANKING_VENDEDOR_SENHA_FALHA`, com o `linkId`, nunca a senha tentada).
- **Validade:** o link abre até 30 dias depois do fim da competição (dias locais); competição sem
  fim não vence enquanto estiver no ar. É derivada, como a situação: editar o fim move a
  validade, nada é gravado no link. O cookie vale até 180 dias ou até o link vencer.
- Vendedor inativado, competição cancelada ou de volta a rascunho fecham a página antes da senha;
  a página e a rota leem as mesmas condições (`loadSellerRankingAccessContext`). O acesso é
  contado no `/redirects`.

## 11. Casos-limite

| Caso | Regra |
|---|---|
| Venda cancelada depois da apuração | Resultado não muda. O congelamento existe para isso. |
| Venda trocada de vendedor antes da apuração | Vale o estado atual; o ranking ao vivo recalcula. |
| Vendedor inativado no meio do período | Sai do ranking ao vivo; o que já foi apurado fica. |
| Venda sem `vendedorId` | Ignorada; o gestor vê quantas ficaram de fora, para corrigir a atribuição. |
| Vendedor entrou no meio do período | Concorre em `TODOS_ATIVOS`; `ATINGIMENTO_META` torna isso justo. |
| Cliente fantasma para inflar "novos" | Só conta com primeira compra confirmada (e valor mínimo opcional). |
| Edição de regra com período aberto | Vale para o período aberto; os apurados têm a cópia em `regras`. |
| Apuração refeita | Não existe. Prêmio errado se corrige cancelando a transação no financeiro. |
| Rotina e "apurar agora" ao mesmo tempo | A apuração trava o período (`FOR UPDATE`); a segunda vê `JA_APURADO`. |
| Edição que contradiz rodada apurada | Recusada: recorrência e início ficam travados depois da primeira apuração. |
| Início recuado além de 31 dias | Recusado na criação, na edição (só quem **recua** o início; manter o de uma competição antiga passa) e na publicação de rascunho antigo: cada rodada passada seria apurada de uma vez, com conta a pagar por prêmio. |
| Cancelamento com rodada encerrada ainda não apurada | A rodada é apurada antes de cancelar (e o resultado sai, se no prazo). Só o período em andamento some. |

## 12. Permissões e telas

- Gerenciar competições e apurar: `resolveGoalPermissions` (mesmas permissões das metas — criar,
  editar, excluir; apurar, publicar, cancelar e entregar prêmio = editar). Pagar prêmio que está no
  financeiro exige também `canEditFinances`.
- Um membro vinculado a um vendedor (`usuarioVendedorId`), sem permissão de metas, vê a visão do
  vendedor, anonimizada conforme a competição. Não há entrada na sidebar para ele (a sidebar usa a
  capability `goals`); ele chega pela URL ou pelo link do WhatsApp.
- `/dashboard/management/competitions` (sidebar: Competições): a competição vigente em destaque
  (rodada atual, quanto falta, pódio ao vivo) e todas as competições em cartões; cada cartão abre a
  página dela. O vendedor vinculado vê só o placar da vigente.
- `/dashboard/management/competitions/new`: **construtor** em seis etapas (formato, pontuação,
  prêmios, participantes, visibilidade e envio, revisão), com a tela do vendedor e a imagem do
  WhatsApp ao lado mudando a cada escolha. Nada é gravado antes da revisão, que salva como rascunho
  ou já publica.
- `/dashboard/management/competitions/[id]`: cabeçalho com situação e regras, PUBLICAR e o menu de
  cancelar/excluir (com confirmação que diz o que acontece depois), e três abas:
  - **Ranking:** placar da rodada (`?periodId=`), navegação entre rodadas, "apurar agora".
  - **Rodadas e prêmios:** rodadas apuradas e a entrega de cada prêmio (marcar entregue / pagar).
  - **Cadastro:** editável por seção, com barra de aplicar (o idioma do cadastro de cupom). Cada
    seção envia o rascunho dela por cima do que está gravado (`mergeSellerCompetitionSection`).
    Cancelada, fica só leitura.
- Não há modal de competição: criar é o construtor, editar é a página.
- Os campos do formulário (`components/SellerCompetitions/Form/`) são os mesmos no construtor e no
  cadastro. Escolhas exclusivas são cartões com ícone e frase, não selects; critérios são um
  catálogo que liga e desliga, com a regra escrita como frase e um simulador ("um vendedor que
  vendeu R$ 5.000 faria quantos pontos?") que usa a conta da apuração; o pódio dá a posição pela
  ordem, sem campo para digitar.
- As prévias usam um time de exemplo (`lib/seller-competitions/preview.ts`) pontuado pelas regras
  em edição e passado por `buildStandingsView` como vendedor — o anonimato aparece como vai
  aparecer. A imagem vem de `GET /api/seller-competitions/ranking-preview?regras=<json>`, o mesmo
  `renderSellerRankingHeaderPng` do envio, nas cores da loja.
- Prêmio em dinheiro sem descrição sai com "Bônus em dinheiro" (`CASH_PRIZE_DEFAULT_DESCRIPTION`):
  a descrição não leva o valor, porque o valor é magnitude e o "só pontos" o esconde.
- Ícones e tons por métrica, situação e recorrência vivem em
  `components/SellerCompetitions/competition-visuals.ts` (sem violeta/magenta/laranja, que são dos
  benefícios de cupom; o bronze do pódio é o mesmo das coroas do `Ranking`).
- Rascunho se exclui; publicada se cancela (histórico e prêmios ficam).

## 13. Implementação

| Camada | Onde |
|---|---|
| Migrações | `drizzle/0180_seller_competitions_enums.sql` (enums e origem `PREMIACAO`, fora de transação) e `drizzle/0181_seller_competitions.sql` (tabelas, `btree_gist`, exclusão de vigência, `sellers.recebe_ranking_whatsapp`) |
| Núcleo puro (testado) | `lib/seller-competitions/{calendar,periods,metrics,scoring,visibility,prize-delivery,schedule,form,preview}.ts` — `npm run test:seller-competitions` |
| Banco | `metrics-query.ts`, `standings.ts`, `period-sync.ts`, `settlement.ts`, `prize-accounting.ts`, `board.ts`, `management.ts` |
| WhatsApp | `whatsapp-template.ts`, `ranking-header.tsx`, `notifications.ts`, `seller-link.ts`, `scripts/create-seller-ranking-template.ts` |
| Rotas | `app/api/seller-competitions/{route,publish,cancel,settle,standings,history,prize-delivery,ranking-preview}`, `app/api/cron/seller-competitions` |
| Telas | `app/dashboard/management/competitions/` (lista, `new/` construtor, `[competitionId]/` página), `components/SellerCompetitions/` (placar, cartões, `Form/`), `state-hooks/use-seller-competition-section-editor.tsx`, `app/(external)/seller-ranking/[code]` |

**Antes do deploy:** aplicar 0180 e depois 0181 (`npx tsx scripts/apply-sql-migration.ts <arquivo>`)
e registrar o template na WABA da plataforma. Sem o template aprovado a rotina apura normalmente
e os envios ficam registrados como `FALHOU`.

Próximos passos: modelos prontos de competição na criação, `/api/sellers/stats/ranking` sobre o
catálogo, entrada na sidebar para o vendedor vinculado, métricas v2.

## 14. Riscos a vigiar

- Custo do template MARKETING no número da plataforma cresce com vendedores × lojas × semanas.
- Competição mal calibrada (peso alto em `QUANTIDADE_VENDAS` sem valor mínimo) incentiva
  fracionar venda. Os modelos prontos já vêm com os parâmetros de proteção.
- Atribuição frouxa (`vendedorId` nulo ou errado) vira briga no balcão. O contador de vendas sem
  vendedor fica visível ao gestor desde a fase 1.
