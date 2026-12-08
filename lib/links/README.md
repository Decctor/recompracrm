# lib/links — primitivo de links

Um **link** é um código curto (`/redirects?link=ab3xk9mq2p`) que a plataforma resolve em URL no
momento do clique. É o intermediário para tudo o que sai do nosso controle e precisa continuar
funcionando depois: QR impresso, botão de mensagem do WhatsApp, link mandado por e-mail.

## Regras

1. **O `destino` guarda ids e dados, nunca a URL final.** A URL nasce no clique, pelo `buildUrl` do
   tipo em `registry.ts`. Se a rota do perfil mudar amanhã, todo QR já impresso continua levando ao
   lugar certo. É a mesma regra do `resolveFileUrl` em `lib/files`.
2. **O código não é credencial de ação.** Ele é aleatório (~49 bits, `codes.ts`) e fica em claro
   no banco, porque precisa ser reexibido (o QR do mesmo cliente é sempre o mesmo). Isso basta para
   destinos de leitura de baixo risco, como o extrato do clube. Um tipo que dê acesso privilegiado
   (agir como o cliente, pagar, aprovar) **não** usa este primitivo: segue o padrão de token com
   hash (`uploads`, cobranças, comandas).
3. **Link estável é chave de reuso, não tabela nova.** `getOrCreateLink({ chaveReuso })` devolve
   sempre o mesmo código para (organização, tipo, chave) enquanto o link estiver vivo. Sem chave,
   cada chamada cria um link novo (ex.: um link por envio, para atribuição).
4. **Revogar é preencher `data_revogacao`.** O índice único da chave só cobre links vivos, então o
   próximo `getOrCreateLink` gera outro código. Um link vencido é revogado no caminho.
5. **Contagem de acesso é best-effort.** A rota redireciona primeiro e soma `acessos` /
   `data_ultimo_acesso` depois da resposta (`waitUntil`). Não há tabela de cliques por acesso.

## Arquivos

| Arquivo          | Responsabilidade                                                              |
| ---------------- | ----------------------------------------------------------------------------- |
| `codes.ts`       | Gerador do código (sem viés de módulo) e normalização do que veio na URL.     |
| `registry.ts`    | `LINK_TYPES`: rótulo e `buildUrl` de cada tipo; `buildPublicLinkUrl`.         |
| `service.ts`     | `createLink`, `getOrCreateLink`, `resolveLink`, `revokeLink`, `recordLinkAccess`. |
| `client-club.ts` | `getClientClubLink`: o link estável do perfil do cliente no clube.            |

## Como adicionar um tipo

1. Membro novo em `LinkTypeEnum` (`schemas/enums.ts`).
2. Membro novo na união de `LinkDestinationSchema` (`schemas/links.ts`), com o literal do tipo.
3. Entrada em `LINK_TYPES` (`registry.ts`) com o `buildUrl`.

O banco não muda: `tipo` é varchar e o `destino` é jsonb validado pelo Zod.

`buildUrl` recebe também o `codigo` do link. Um destino que se autoriza pelo próprio código usa
isso: `RANKING_VENDEDOR` leva a `/seller-ranking/<codigo>`, e a página resolve o código para saber
qual vendedor está vendo (`lib/seller-competitions/seller-link.ts`). Revogar o link fecha a página.
O código não é a única credencial ali: a página pede a senha de operador do vendedor uma vez por
aparelho, porque um link de WhatsApp é encaminhável.

## A rota

`GET /redirects?link=<codigo>` resolve pelo primitivo e responde **302** (nunca 301: o navegador
guarda o 301 para sempre e uma revogação não teria efeito). Código desconhecido, vencido ou
revogado vai para `/redirects/unavailable`. Sem `link`, a rota mantém o formato legado `?type=`,
porque templates já aprovados pela Meta têm essa URL gravada.
