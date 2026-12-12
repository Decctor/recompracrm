# Aprendizado contínuo do agente de IA (self-healing)

Plano · 12/12/2026 · Referência: Chats, `recompracrm-chats/docs/aprendizado-continuo.md` (fases 1 a 3 implementadas e validadas localmente).

**Objetivo** — o agente erra menos a cada semana sem que ninguém precise reescrever a base de conhecimento. Cada transferência por falta de informação, dúvida repetida ou correção da equipe vira uma **sugestão revisável**. A loja aprova, edita ou ignora, e pode desfazer. O próximo turno já usa o que foi aprovado. Nenhum modelo é treinado por empresa, e nada é publicado sem uma pessoa.

**Mesmo desenho do Chats, copiado e adaptado, não compartilhado.** O Control seguiu o mesmo caminho. Os nomes de arquivo ficam paralelos (`lib/ai/learning/*`) para que correções passem de um repositório para o outro com pouco atrito.

---

## 1. O que muda em relação ao Chats

O runtime do agente é praticamente o mesmo nos dois repositórios (`ai_agents`, `ai_agent_knowledge`, `ai_agent_runs`, `ai_agent_tool_calls`, `chat_assignments.assunto/faltouInformacao`, `knowledge-gaps`, `subject-classification`). As diferenças que mudam o desenho:

| Tema | Chats | RecompraCRM | Consequência no plano |
| --- | --- | --- | --- |
| Fonte da verdade | Quase tudo é texto do agente + catálogo simples | ERP: produtos, estoque, preços, programa de cashback, cupons, endereço e telefone da organização | **Dado interno vence texto.** Antes de sugerir um bloco, verificar se o sistema já sabe. Se sabe, a sugestão é "usar a ferramenta" ou "ativar a capacidade", nunca uma cópia em texto que vai envelhecer |
| Agentes por organização | Vários | Um (`ai_agents_organizacao_unica_idx`) | Manter `agenteId` nas tabelas (custa pouco e evita migração futura), mas a UI não pede escolha de agente |
| Quem transferiu | `atribuidoPorAgenteId` / `responsavelAgenteId` | Só `responsavelAgenteId` + `assunto`/`faltouInformacao` gravados na transferência | Elegibilidade do atendimento: houve `ai_agent_runs` no chat dentro da janela do atendimento **ou** `faltouInformacao` não nulo |
| Mensagens | `autorTipo` `CLIENTE`/`USUARIO`, `autorAgenteId`, `contatoId` | `autorTipo` `CLIENTE`/`USUÁRIO`/`AI`/`BUSINESS-APP`, `clienteId` | Reescrever `trustedText()` e o vínculo pergunta→resposta. `BUSINESS-APP` (eco do celular da loja) conta como equipe **somente** se a autoria for segura; na dúvida, fica de fora |
| Chaves compostas | `(organizacao_id, id)` únicos em agentes, mensagens, atendimentos | Não existem | Ver §3.1 |
| Enums | `pgEnum` para o aprendizado | `ai-agents.ts` e `chats.ts` usam varchar + `$type` + Zod de propósito | Seguir o módulo de IA: varchar + Zod em `schemas/enums.ts` |
| Custo | Orçamento próprio | `HUB_AI_MONTHLY_SPEND_LIMIT_USD`, calculado só sobre `ai_agent_runs` (`lib/ai/agent/spend.ts`) | O custo do aprendizado (LLM + Monid) entra em `getOrganizationAiSpend`. O teto de uso justo vale para tudo |
| Pesquisa pública | Onboarding já pesquisa Instagram, site e Maps via Monid e guarda a identidade confirmada | Não há pesquisa nem campos de Instagram/site/Place ID na organização | A identidade digital precisa ser confirmada pela loja na aba **Fontes** antes de qualquer consulta (§5.2) |
| Segmentos | Um catálogo de assuntos genérico | Varejo, farmácia, pet, alimentação, crediário, fidelidade | O extrator por regras do Chats cobre pouco. Prever extrator com LLM desde a fase 1 (§4.3) |

---

## 2. Ciclo de autocorreção

```
atendimento encerrado
      │
      ▼
[1] Coleta (cron → fila, só IDs)
      │
      ▼
[2] Sinais baratos (SQL, sem IA) ───── nada? fim
      │
      ▼
[3] Extração da dúvida (regras → LLM com saída estruturada, texto mascarado)
      │
      ▼
[4] Verificação contra fontes, nesta ordem:
      dados do RecompraCRM → blocos ativos → resposta da equipe → pesquisa pública (Monid)
      │
      ▼
[5] Agrupamento + limiar (3 conversas distintas / 30 dias) + deduplicação
      │
      ▼
[6] Sugestão PENDENTE ──► revisão humana (editar · aprovar · ignorar · ensinar)
      │
      ▼
[7] Aplicação transacional + revisão registrada + verificação no playground
      │
      ▼
[8] Medição: a taxa de lacuna daquele tema caiu? (antes/depois, com amostra)
```

### 2.1 Sinais (passo 2)

Todos saem de dados que já existem. Nenhum chama modelo.

| Sinal | Origem | Peso |
| --- | --- | --- |
| Transferência por falta de informação | `chat_assignments.faltouInformacao = true` + `assunto` | Forte |
| Correção da equipe | Mensagem de equipe logo após resposta da IA no mesmo atendimento, com padrão de correção ("na verdade", "corrigindo") ou contradição numérica | Forte |
| Pergunta repetida | Mesma pergunta normalizada ≥ 2× no atendimento | Médio |
| Pedido de humano | `atendimento.transferir_para_humano` com motivo de pedido explícito | Fraco: só conta se o tema se repete |
| Ferramenta sem resultado | `produtos.consultar` concluído com zero itens enquanto existe produto ativo com nome parecido | Médio → sugestão de **termos de busca** |
| Ferramenta com falha | `ai_agent_tool_calls.status = FALHA` | Diagnóstico técnico, nunca sugestão de conteúdo |
| Capacidade desligada | Dúvida de cashback/cupom/compras com a ferramenta fora de `capacidades` | Forte → sugestão de **capacidade** |
| Abandono | `lib/ai/triage/abandoned-attendances.ts` | Fraco: uma desistência isolada não prova nada |

---

## 3. Entidades de dados

Tudo com `newTable` (prefixo `ampmais_`), campos em português, `organizacaoId` em todas as linhas, varchar + Zod para status/tipos, RLS habilitado na migration (sem políticas), como já fazem as migrations recentes.

**Decisão proposta: uma caixa de entrada só.** O Chats tem três famílias de tabelas (aprendizado, digital e comportamento) e três abas. Aqui começamos do zero, então uma tabela de sugestões com `origem` e `alvoTipo` dá uma única lista **Para revisar**, uma única trilha de auditoria e um único desfazer. Os arquivos de código continuam separados por origem.

### 3.1 Pré-requisitos no que já existe

- `ai_agent_knowledge`: adicionar `origem` (`MANUAL | APRENDIZADO | PESQUISA`) e `vigenciaFim` (nullable, no fuso da operação). `getActiveKnowledgeBlocks` passa a ignorar blocos vencidos, o que resolve as promoções com prazo sem precisar de uma tabela de complementos.
- `ai_agents`, `ai_agent_runs`: índice único `(organizacao_id, id)`. As tabelas são pequenas e o índice permite FK composta por organização, como no Chats.
- `chat_messages`, `chat_assignments`: **não** criar índice composto (a tabela de mensagens é grande). FK simples por `id` com `onDelete: cascade` + checagem de `organizacaoId` no serviço e nos testes de isolamento. Se depois quisermos a FK composta, o índice entra com `CREATE UNIQUE INDEX CONCURRENTLY` numa migration manual própria.

### 3.2 Tabelas novas

```
ampmais_ai_learning_settings      1 por organização
  organizacaoId (unique) · habilitado · limiteAtendimentosMes · limitePesquisaUsdMes
  mes (AAAA-MM, fuso da operação) · consumoAtendimentos · consumoPesquisaUsd
  pausadoEm · pausadoPorId · dataInsercao

ampmais_ai_learning_sources       1 por (agente, tipo, identificador)
  organizacaoId · agenteId · tipo: CONVERSAS | SITE | INSTAGRAM | MAPS | BASE
  identificador (handle, domínio canônico, placeId; null para CONVERSAS/BASE)
  confirmadoPorId · dataConfirmacao        ← identidade digital confirmada pela loja
  intervaloHoras · habilitada · proximaVerificacao
  corte · cursorData · cursorId            ← paginação estável (CONVERSAS)
  estado jsonb                             ← hashes de páginas/posts vistos (digitais)
  ultimaColetaValida · ultimaFalha
  unique(organizacaoId, agenteId, tipo, identificador) · index(proximaVerificacao, id)

ampmais_ai_learning_runs          lote reservado → concluído
  organizacaoId · agenteId · fonteId · status: RESERVADA | CONCLUIDA | FALHA | CANCELADA
  tentativas · reservaAte · falha (categoria sanitizada)
  atendimentos · sinais · consultasPesquisa · custoUsd (numeric) · uso jsonb
  dataInsercao · dataConclusao
  unique parcial: uma RESERVADA por fonte

ampmais_ai_learning_signals       fato normalizado por pergunta, acumula entre lotes
  organizacaoId · agenteId · atendimentoId · perguntaId · respostaId?
  sinal: LACUNA | CORRECAO | REPETICAO | SEM_RESULTADO | CAPACIDADE | PEDIDO_HUMANO
  fato jsonb { chave, assunto, escopo, respostaCandidata?, excecao, produtoId? }
  dataPergunta
  unique(organizacaoId, agenteId, perguntaId) · index(organizacaoId, agenteId, dataPergunta)

ampmais_ai_learning_documents     referência a conteúdo público coletado (não cópia integral)
  organizacaoId · fonteId · url · idExterno · hash · trecho (≤ 1.500 chars)
  publicadoEm · coletadoEm · expiraEm
  unique(fonteId, hash)

ampmais_ai_learning_suggestions   a caixa de entrada
  organizacaoId · agenteId · chave · assinatura (dedupe) · evidenciasHash
  origem: CONVERSA | ENSINO | PESQUISA | COMPORTAMENTO
  tipo: ENSINAR | COMPLEMENTAR | CONFLITO | EXCECAO | REVER_USO
  alvoTipo: CONHECIMENTO | INSTRUCAO | CAPACIDADE | TERMOS_PRODUTO
  alvoId? (bloco, produto) · versaoBase (hash do alvo na criação)
  assunto · pergunta · titulo · proposta jsonb (discriminada por alvoTipo)
  vigenciaFim? · conversas · ultimaOcorrencia
  status: PENDENTE | APROVADA | IGNORADA | DESFEITA | OBSOLETA
  responsavelId · dataDecisao · dataInsercao
  unique parcial (organizacaoId, agenteId, chave) where status = 'PENDENTE'
  index(organizacaoId, agenteId, status, conversas, ultimaOcorrencia)

ampmais_ai_learning_evidence      por que a sugestão existe
  organizacaoId · sugestaoId · tipo: MENSAGEM | DOCUMENTO | EXECUCAO
  atendimentoId? · perguntaId? · respostaId? · documentoId? · runId?
  dataInsercao
  unique(sugestaoId, perguntaId) · unique(sugestaoId, documentoId)

ampmais_ai_learning_revisions     o que foi aplicado e como desfazer
  organizacaoId · agenteId · sugestaoId · alvoTipo · alvoId
  acao: APLICAR | DESFAZER · antes jsonb · depois jsonb
  versaoAplicada (hash do alvo depois) · autorId · dataInsercao
  unique(sugestaoId, acao)
```

Regras herdadas do Chats e que valem igual:

- **Fila só com IDs**, nunca transcrição.
- **Sinais e evidências guardam referências**, não cópia das mensagens. Apagar a mensagem apaga o vínculo (FK cascade). Uma fonte removida não sustenta uma aprovação sozinha.
- **Aprovar = transação**: valida o estado `PENDENTE` e a `versaoBase` do alvo. Se o alvo mudou desde a sugestão, pede nova revisão e não sobrescreve. Desfazer gera uma revisão compensatória e recusa quando houve edição posterior.
- **Ignorada só volta com evidência materialmente nova** (`evidenciasHash` diferente), mostrando o que mudou.
- **Sem aprovação em lote** para preço, promoção, política, pagamento ou instruções.

### 3.3 `proposta` por alvo

| `alvoTipo` | Conteúdo | Aplicação |
| --- | --- | --- |
| `CONHECIMENTO` | `{ blocoId?, assunto, titulo, conteudo, trechoAlterado }` | Edita ou cria bloco com `origem = APRENDIZADO` e `vigenciaFim` |
| `INSTRUCAO` | `{ acrescimo }` | Acrescenta a `ai_agents.instrucoes`, depois de simulação (fase 3) |
| `CAPACIDADE` | `{ ferramenta, ativar: true }` | Diff em `capacidades` via `lib/ai/agent/config-diff.ts` |
| `TERMOS_PRODUTO` | `{ produtoId, termos: string[] }` | Tabela própria do agente (§6, decisão em aberto). **Nunca** altera o cadastro fiscal do produto |

---

## 4. Motor de análise de conversas (fase 1)

### 4.1 Orquestração

Mesmo padrão do Chats, sobre a infraestrutura que já existe aqui (`@vercel/queue`, `experimentalTriggers` em `vercel.json`, crons autenticados):

- `app/api/cron/ai-learning/route.ts` a cada 5 min: reserva até 20 fontes vencidas (`proximaVerificacao <= now`) e enfileira `{ execucaoId, tentativa }`.
- `app/api/queues/ai-learning/route.ts` (topic `ai-learning`): processa até 40 atendimentos por lote. O corte fica fixo até o fim da paginação, o cursor é `(dataEncerramento, id)` e só avança depois de persistir. Há uma releitura de 2 h para classificações tardias, reserva de 5/10/20 min e 3 tentativas.
- Nada disso toca a fila `ai-chat-turns`. Pausar ou desligar cancela as reservas e não afeta o atendimento.

### 4.2 Seleção e vínculo pergunta→resposta

Portar `collectObservations` adaptando:

- Atendimento `ENCERRADO`, da organização, com participação comprovada do agente (§1).
- Mensagens de texto confiáveis: `CLIENTE` com `autorClienteId = chats.clienteId`, `USUÁRIO` membro da organização. Fora: `AI`, templates, ecos, importadas, encaminhadas, revogadas e mídia sem transcrição.
- A resposta é a próxima mensagem da equipe no mesmo atendimento, em até 24 h, respeitando a mensagem citada. Uma resposta partida em duas mensagens não vira regra automaticamente.
- Mascaramento (`maskMessage`) antes de qualquer extração: telefone, e-mail, URL, CPF e endereço do cliente.

### 4.3 Extrator plugável (`TExtractor`)

1. **Regras** (porte direto de `extract.ts`): horário, parcelamento, parcela mínima e desconto. Custo zero, alta precisão, mas cobre pouco.
2. **LLM com saída estruturada** (`generateObject` + Zod, modelo econômico do catálogo, ativado por flag). Entrada: pergunta e resposta mascaradas, assunto do atendimento e títulos dos blocos ativos. Saída fechada: `{ chave (slug da dúvida específica), assunto ∈ AiKnowledgeSubjectEnum, escopo, respostaCandidata?, excecao, confianca }`. O modelo **não escreve a proposta final**. A `respostaCandidata` só é usada quando se repete em ≥ 2 conversas sem divergência, como no Chats.
3. **Consolidação de chaves**: a LLM recebe as chaves já existentes daquele assunto e reutiliza uma delas ou cria uma nova. Isso agrupa "parcela mínima" e "valor mínimo pra parcelar" sem embeddings. Embeddings (pgvector) ficam para quando o volume justificar.

O custo de cada lote vai para `ai_learning_runs.custoUsd` e entra no teto da organização.

### 4.4 Verificação contra fontes (o que torna isto self-healing, e não só um FAQ)

Para cada grupo, em ordem:

1. **Dados do RecompraCRM.** Mapa `assunto → resolvedor interno`:
   - `PRODUTOS`/`TAMANHOS_E_MEDIDAS`: rodar `produtos.consultar` com a pergunta. Achou → `REVER_USO` (o agente tinha como saber). Não achou, mas existe produto ativo parecido → `TERMOS_PRODUTO`.
   - `FIDELIDADE`: programa de cashback ativo e `cashback.consultar` desligada → `CAPACIDADE`. Ligada → `REVER_USO`.
   - `PROMOCOES` com cupons ativos: `cupons.consultar`, mesma lógica.
   - `LOCALIZACAO`/`CONTATO`: campos da organização preenchidos → `REVER_USO`. Vazios → pedir à loja que complete o cadastro da empresa (link), não um bloco.
2. **Blocos ativos**: o fato já está no texto → `REVER_USO` (falha de uso, vai para a fase 3). Senão, alvo = bloco do mesmo assunto.
3. **Respostas da equipe** consistentes em ≥ 2 conversas → `COMPLEMENTAR` com proposta. Respostas divergentes → `CONFLITO`. Condição individual → `EXCECAO`, nunca generalizada.
4. **Sem resposta** → `ENSINAR`. Quando houver uma fonte digital confirmada e orçamento, dispara a **pesquisa direcionada** (§5) e anexa o resultado como evidência `DOCUMENTO`.

---

## 5. Motor de pesquisa pública com Monid (fase 2)

### 5.1 Por que pesquisa direcionada por lacuna primeiro

O Chats faz varredura periódica ampla de Instagram, bio, site e Maps a cada 6–168 h. Aqui a proposta é inverter a ordem:

- **Primeiro, pesquisa sob demanda**: só quando existe uma lacuna `ENSINAR` comprovada (≥ 3 conversas) e o assunto tem uma fonte pública útil. Assim o custo acompanha a dor real e cada consulta já tem pergunta e destino.
- **Depois, varredura periódica** (porte da fase 2 do Chats), restrita a mudanças: promoções do Instagram e horário especial no Maps.

### 5.2 Componentes

```
lib/monid/client.ts                    porte do Chats: /inspect (preço) → reserva → /run,
                                       execuções assíncronas, teto de chamadas e de US$,
                                       erros sanitizados (MonidError), MONID_API_URL só fora de produção
lib/ai/learning/research/
  identity.ts                          confirmação da presença digital (Instagram, site, Place ID)
  sources/maps.ts | web.ts | instagram.ts   porte dos adaptadores de onboarding/research-sources
  plan.ts                              assunto → consultas (tabela abaixo), puro e testado
  run.ts                               orçamento, cache por (fonte, hash da consulta), documentos
  facts.ts                             extração com citação obrigatória (LLM), puro com modelo injetado
```

**Identidade (pré-condição).** A organização não guarda Instagram, site ou Place ID. Na aba **Fontes**, a loja informa o Instagram e o site. Para o Maps, uma busca Monid por nome + cidade (`localizacaoCidade`) devolve candidatos, e a loja escolhe. Sem confirmação, nenhuma consulta àquela fonte. `confirmadoPorId` e `dataConfirmacao` ficam na fonte.

**Plano de consulta por assunto** (`plan.ts`):

| Assunto | Fonte | Consulta | Custo estimado |
| --- | --- | --- | --- |
| `HORARIO`, `LOCALIZACAO`, `CONTATO` | Maps | Detalhes do lugar (horários, exceções datadas, telefone, endereço) | ~US$ 0,03 |
| `PAGAMENTO`, `ENTREGA`, `RETIRADA`, `TROCAS_E_DEVOLUCOES`, `GARANTIA`, `PEDIDOS_ONLINE` | Site | Busca restrita ao domínio com a pergunta canônica + até 3 páginas | ~US$ 0,03 |
| `PROMOCOES` | Instagram | Até 12 posts recentes, legenda e data | ~US$ 0,30 |
| `SOBRE_A_LOJA` | Site + Instagram (bio) | Página inicial/sobre + bio | ~US$ 0,05 |
| `PRODUTOS`, `FIDELIDADE`, estoque, preço | — | **Nunca** por pesquisa pública: o ERP é a fonte | 0 |

**Orçamento.** `limitePesquisaUsdMes` por organização, começando em zero (desligado). Cada execução reserva antes de chamar (preço via `/inspect`) e acerta na conclusão. Falha mantém a reserva. Tudo soma em `getOrganizationAiSpend`, então o `HUB_AI_MONTHLY_SPEND_LIMIT_USD` continua sendo o teto final.

**Cache.** Uma consulta igual (mesma fonte + hash da consulta) dentro do TTL (Maps 7 dias, site 1 dia, Instagram 6 h) reutiliza os documentos e não chama a Monid.

**Extração com citação.** A LLM recebe a pergunta canônica e os trechos e devolve `{ resposta, documentoId, trechoCitado, vigenciaFim? } | null`. Se o trecho citado não estiver no documento, a resposta é descartada. Promoção sem data completa (dia/mês/ano) não vira proposta.

**Segurança.** Conteúdo público é dado não confiável. Nenhuma instrução extraída é seguida. Nada é publicado sem revisão. Se a pesquisa diverge do ERP ou de um bloco manual, vira `CONFLITO`, com o dado interno/manual como precedente. Endereço e telefone vindos do Maps, quando diferentes do cadastro, viram aviso ("seu cadastro diz X, o Google diz Y") e não um bloco.

---

## 6. Experiência da loja

Integrado ao `components/Settings/AiAgent/AgentWorkspace.tsx`, ao lado das sugestões de lacunas que já existem (que passam a ser alimentadas pela caixa de entrada quando a flag estiver ligada). Não é um segundo cadastro de conhecimento.

- **Resumo**: pendentes, última verificação bem-sucedida, período coberto e o botão **Revisar aprendizados**. Só contagens reais. Desligado, primeira análise, sem novidades e falha aparecem como estados distintos.
- **Para revisar**: ordenado por conversas distintas, recorrência e relevância. O cartão mostra hoje × sugestão, as evidências datadas (mensagens só para quem pode ver atendimentos), a origem (conversa, pesquisa, ensino) e as ações **Editar · Aprovar · Ignorar** ou **Ensinar** para lacunas sem resposta. `ResponsiveMenu`, empilhado no celular.
- **Histórico**: o que foi aplicado, por quem, quando, com que versão, e **Desfazer** com prévia.
- **Fontes**: conversas, identidade digital, frequência, orçamento, última coleta, erros e pausa.
- **Na conversa**: **Ensinar ao agente** numa mensagem da equipe abre o mesmo fluxo, com a mensagem como evidência (porte de `manual.ts`).
- **Permissões** (mapeadas para o RecompraCRM): ler exige `iaAtendimento.acesso` + `empresa.visualizar` + `atendimentos.visualizar`. Aprovar, ignorar, desfazer e ensinar exigem `empresa.editar`. Fontes, orçamento e identidade digital exigem `integracoes.gerenciar`. `TERMOS_PRODUTO` exige também a permissão de edição do catálogo (a chave ainda precisa ser confirmada).

---

## 7. Fases

| Fase | Entrega | Flags |
| --- | --- | --- |
| **0. Base** | Migrations (§3), colunas `origem`/`vigenciaFim` em conhecimento, índices compostos em agentes/runs, custo do aprendizado no `spend.ts`, testes de isolamento | `AI_LEARNING_ENABLED` |
| **1A. Conversas, manual** | Botão **Analisar conversas**: sinais → extrator por regras → verificação interna e blocos → sugestões → revisão → aplicação → desfazer → verificação no playground | idem |
| **1B. Recorrente** | Cron + fila + cursor + orçamento + pausa. Extrator LLM atrás de flag. **Ensinar** na conversa | `AI_LEARNING_SCHEDULE_ENABLED`, `AI_LEARNING_LLM_EXTRACTOR_ENABLED` |
| **2A. Pesquisa por lacuna** | Porte do cliente Monid e adaptadores, identidade digital, plano por assunto, cache, extração com citação | `AI_LEARNING_RESEARCH_ENABLED`, `MONID_API_KEY` |
| **2B. Pesquisa periódica** | Promoções do Instagram e exceções de horário do Maps, com vigência | idem |
| **3. Comportamento e capacidades** | Diagnóstico de `REVER_USO` cruzando runs/tool calls, **Testar melhoria** no playground sem efeitos externos, `CAPACIDADE` e `TERMOS_PRODUTO`, acréscimo às instruções com simulação | `AI_BEHAVIOR_LEARNING_ENABLED` |
| **4. Autonomia progressiva** | Só regras de baixo risco explicitamente habilitadas: consolidar evidências duplicadas, expirar promoção no prazo aprovado | por regra |

**Aceite da fase 1**: uma lacuna real é identificada, consolidada, revisada, aplicada e desfeita, com autoria e evidência verificáveis. Reprocessar é seguro. O agente nunca usa rascunho. Nenhuma mensagem é enviada ao cliente pelo mecanismo.

**Métrica de sucesso**: por assunto, a proporção de atendimentos com `faltouInformacao` antes e depois da aprovação, sobre o total de atendimentos daquele assunto. A métrica mostra período e amostra e não declara melhora sem volume.

**Testes**: os mesmos cenários do Chats (endereço sem horário, Pix sem parcelamento, desconto excepcional, fontes conflitantes, dados pessoais, item sob consulta, pedido de humano, perda de evidência, fila duplicada, dois aprovadores, edição concorrente, limite de custo, falha do provedor, isolamento). Mais os cenários próprios daqui: cashback com a ferramenta desligada, produto existente não encontrado pela busca, endereço do Maps divergente do cadastro e mensagem `BUSINESS-APP` sem autoria segura.

---

## 8. Decisões em aberto

1. **Uma caixa de entrada unificada** (proposta deste plano) **ou espelho 1:1 das tabelas do Chats** (portar código com menos adaptação, mas com três abas e três trilhas de auditoria)?
2. **Extrator LLM já na 1B** (proposta: os segmentos daqui fogem da gramática fechada) **ou só regras até medir precisão**?
3. **Termos de busca de produto**: tabela própria do agente (`ai_agent_product_terms`, proposta) ou um campo no produto? O campo é mais simples, mas mistura cadastro de ERP com comportamento do agente.
4. **Orçamento**: o custo do aprendizado consome o mesmo teto de uso justo do Hub (proposta), ou ganha um teto separado?
5. **Mensagens `BUSINESS-APP`** (a loja respondendo pelo celular, em coexistência) contam como resposta da equipe? Elas são a maior parte das respostas humanas em lojas pequenas, mas a autoria individual não existe.
