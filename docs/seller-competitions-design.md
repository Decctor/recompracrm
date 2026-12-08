# Competições de Vendedores — Modelo, Apuração e Ranking por WhatsApp

> Status: **v1 — proposta com decisões de produto fechadas; nada implementado.**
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

**Empate:** mesma pontuação, mesma posição. Prêmio de posição empatado é decidido pelo gestor
na apuração; o sistema não divide prêmio sozinho.

## 7. Catálogo de métricas v1

`lib/seller-competitions/metrics.ts` — registro em código, puro onde der, testado
(`npm run test:seller-competitions`). Base comum: `statusVenda = 'CONFIRMADA'`,
`vendedorId IS NOT NULL`, `dataVenda` no período.

| Métrica | Definição | Parâmetro de proteção |
|---|---|---|
| `VALOR_VENDIDO` | Σ `valorTotal` | `canaisIds` |
| `QUANTIDADE_VENDAS` | contagem | `valorMinimoVenda` (senão uma venda vira três) |
| `TICKET_MEDIO` | Σ valor ÷ contagem | `minimoVendas` (senão uma venda grande sozinha vence) |
| `NOVOS_CLIENTES` | clientes cuja `primeiraCompraId` é venda do vendedor no período | `valorMinimoVenda` da primeira compra |
| `VENDAS_IDENTIFICADAS` | vendas com `clienteId` | — |
| `ATINGIMENTO_META` | % de `goals_sellers.objetivoValor` rateada ao período | — |

`VENDAS_IDENTIFICADAS` é a métrica estratégica: faz o balcão cadastrar o cliente, e é com cliente
identificado que cashback, campanhas e RFM funcionam. O modelo pronto "Ranking semanal" vem com
faturamento + novos clientes + vendas identificadas.

v2: produtos em foco (`sale_items`), reativações (cliente em segmento de risco que comprou),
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
3. `financial_transactions` `SAIDA`, pendente, `dataPrevisao` escolhida pelo gestor na apuração
   (padrão: 5 dias), método padrão PIX.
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

- Template novo no número da plataforma, `recompracrm_ranking_vendedor`, categoria esperada
  MARKETING. Cabeçalho: imagem na identidade da loja (logo e cores, como o acesso de operador).
  Corpo: nome, loja, posição, pontos e **distância para a próxima posição** ("faltam 120 pts
  para o 2º lugar"). Precisa ser aprovado na WABA da plataforma antes do deploy.
- Imagem enviada como **mídia (`id`)**, nunca URL pública: é dado de desempenho de uma pessoa
  (mesmo motivo da senha).
- **Quando:** no `diaSemana`/`hora` configurados (padrão segunda, 9h no fuso da operação), com a
  semana fechada anterior. Em competição mais longa que a semana, a mensagem é **parcial**; o
  resultado final só sai na apuração.
- **Apuração:** automática 48 h depois do fim do período (integrações sincronizam com atraso).
  Se houver prêmio, o cron prepara e o gestor confirma "apurar e divulgar"; sem prêmio, o cron
  apura sozinho. A mensagem de resultado (`referencia = RESULTADO`) sai após a apuração.
- **Pula** (registra `PULADA` com motivo): sem telefone discável, vendedor inativo,
  `recebeRankingWhatsapp = false`, ou o time inteiro sem venda no período (como `shouldSkipReport`).
- **Idempotência:** unique `(periodoId, vendedorId, referencia)`.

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
| Apuração refeita | Não existe. Erro de apuração se corrige cancelando o lançamento e ajustando o resultado à mão, com autor. |

## 12. Permissões e telas

- Gerenciar competições e apurar: `resolveGoalPermissions` (mesmas permissões das metas — criar,
  editar, excluir; apurar = editar). Vendedores vinculados a um membro
  veem a visão do vendedor (anonimizada conforme a competição).
- Tela em Equipe: competição vigente com ranking ao vivo, próximas agendadas, histórico de períodos
  apurados com status de entrega dos prêmios.
- Criação a partir de modelos ("Ranking semanal", "Campanha do mês"), editáveis.

## 13. Fases

1. **Núcleo** — schema e invariante, catálogo de métricas testado, CRUD, ranking ao vivo,
   apuração. `/api/sellers/stats/ranking` passa a usar o catálogo.
2. **Envio semanal** — template, imagem personalizada, anonimato, log de envios.
3. **Prêmios no Financeiro** — origem `PREMIACAO`, bloco padrão `premiacoes`, entrega pela
   efetivação.
4. **Visão do vendedor** — no app para o membro vinculado; para o vendedor que não é usuário
   (a maioria no POI), página por link no botão da mensagem.
5. **Métricas v2.**

## 14. Riscos a vigiar

- Custo do template MARKETING no número da plataforma cresce com vendedores × lojas × semanas.
- Competição mal calibrada (peso alto em `QUANTIDADE_VENDAS` sem valor mínimo) incentiva
  fracionar venda. Os modelos prontos já vêm com os parâmetros de proteção.
- Atribuição frouxa (`vendedorId` nulo ou errado) vira briga no balcão. O contador de vendas sem
  vendedor fica visível ao gestor desde a fase 1.
