# Onboarding with business research (CRM journey)

Goal: the person types four things — CNPJ, name, city/UF and phone — and everything else arrives
found: segment, logo, colors, address, Instagram, each value with its source. The search runs in the
background while they answer the next stage, so nobody waits on it. The **Vendas** stage then points
at the integration the store already uses. The person confirms; they do not type from scratch.

The research engine is copied from `recompracrm-chats` (`docs/organization-research.md` there).
Nothing is shared at runtime: own tables, own Monid key, own cache. Scope: the **CRM** journey.
ERP (catalog, store look) and the Hub agent's knowledge come later on the same engine.

## Principles

1. **Suggest, never decide.** Research fills the form; only the person's "Continuar" writes to
   `organizations`. Readiness keeps reading the real tables (`lib/onboarding/readiness.ts`), never
   the research. "Primeiros passos" still decides the store's segment by where sales come from.
2. **Every value has a source.** A badge (Google Maps, Instagram, site, Receita) next to each
   prefilled field. A field the research did not find stays empty — never a guess, never 0.
3. **Never block.** The research runs in the background. If it fails, finds nothing or is
   ambiguous, the stage is exactly today's form. Without `MONID_API_KEY` the search UI is hidden.
4. **Pay once per business.** Two Postgres caches (below) make a repeated or concurrent request free.

## Flow

| Stage | Change |
| --- | --- |
| **Empresa** (1) | CNPJ first: the Receita record fills name (trade name, else legal name), state and city. Then phone ("Telefone ou WhatsApp da loja"). All four are required. An optional "Instagram da loja" (@ or site) follows; with it, the profile is read alongside Maps instead of after it, so a slow or empty Maps still brings the logo, bio and posts. "Continuar" creates the organization with `atuacaoNicho = "NÃO INFORMADO"`, starts the research and moves on. |
| **Negócio** (2, new) | "Sua loja": the research progress, then the match ("<name>, <category>. É a sua loja?") with the address, logo and Instagram it brought. "Não é a minha loja" opens the Maps candidates in the city plus a field for the @ or site. Below: the segment (preselected, with its source), "o que mais te incomoda" and the trial goal. |
| **Vendas** (fonte-dados) | When the store's links show a platform we integrate with, a banner above the choice: Nuvemshop gets a "Conectar" (OAuth); iFood and Cardápio Web say they connect later in Integrações. The mode is not preselected. |
| Cashback, Campanhas | Unchanged. They already follow the segment, which now arrives right more often. |

ERP keeps its one-step Empresa form (segment included) and runs no research.

**"NÃO INFORMADO"** (`NICHE_NOT_INFORMED`, `lib/onboarding/organization-niche.ts`) is not a picker
option. It only lets the organization exist after step 1. Test with `isNicheInformed()`, never
`!!atuacaoNicho`: the Negócio stage is complete only with a real segment, so a person who stops
after step 1 resumes there. Control receives the value as is.

Findings never overwrite what the person typed: a field is filled only while it is empty or still
holds the previous research value. The street address enters on its own only when the found city
is the typed city and the organization has none; the update sends it only when the research filled
it — never a null over what Settings already has.

### Matching the store

`selectPlace` (`research-places.ts`) decides, in order:

1. Places closed or outside the typed city are dropped; with a UF, the address's UF must match
   (Farteza Alimentos/Ituiutaba-MG returned wholesalers in Fortaleza-CE and SC).
2. **Exactly one place with the typed phone** is the store, whatever its Google title says.
   Many owners type their personal WhatsApp, so this often does not fire; it is a tiebreak, not
   the main path.
3. Otherwise by name: one place carrying the whole name is the store; places carrying part of it
   are candidates. Sharing only a trade word ("Alimentos", "Loja", "Padaria") does not count, unless
   the name is made only of trade words.

Two branches of the same brand without a phone to tell them apart stay ambiguous: the person picks.

### Maps sources race

One Maps provider is a single point of failure: on 2026-12-09 the same "Trezz" search took 3 min 13 s
on Litescrape, 4 s on AnyAPI and 3 s on SerpApi, all returning the same Google place. So
`mapsSearch` (`sources/maps.ts`) runs a staggered race (`sources/hedge.ts`, `firstAnswer`):

| Source | Starts | Price | Notes |
| --- | --- | --- | --- |
| Litescrape `/google/maps` | at once | US$ 0.00015 | cheapest; the shape the parser was written for |
| AnyAPI `/maps.search` | at once | ≤ US$ 0.0015 | no pinned `route`: AnyAPI fails over between its sources; `max_cost_usd` caps it and is what we reserve |
| SerpApi `/google/maps` | after 20 s (`MAPS_PREMIUM_AFTER_MS`), or at once when the other two are done without an answer | US$ 0.015 | at most once per research; searched by text (name + city + UF), since its `location` only takes its own names |

The first non-empty answer wins and the other calls are abandoned (their signal aborts; the cost
already reserved stays). Two empty answers mean "not on Maps", without paying SerpApi. A failure or
empty answer brings the next source forward only when nothing else is running.

Details (`mapsPlace`, the owner's description) race Litescrape against SerpApi the same way. They
never sink a place already found: with hours in hand the research waits 20 s for them
(`PLACE_DETAILS_WAIT_MS`), then goes on with what the search brought.

Every `/run` carries an `Idempotency-Key`. A request cut short (our 120 s limit, CloudFront's 504,
409 "key in use", 429) is repeated with the same key, which returns — or waits on — the same run
instead of starting and paying for another.

## The setup agent

Two parts, both server-side:

1. **Collection** (the copied engine, `analise: false`, `visionModel: null`): Google Maps place,
   Instagram profile, site / link pages, Maps menu. Usually 30–90 s, ≈ US$ 0.01 per business
   (up to ≈ US$ 0.03 when the SerpApi backup runs; the budget is US$ 0.07). Since
   nobody waits on it, Monid gets 120 s per request and 240 s per research
   (`RESEARCH_TIME_LIMIT_MS`; the route's `maxDuration` is 300).
2. **Mapping** (`lib/onboarding/research/setup-proposal.ts`, pure, tested): research result (+
   Receita record when there is a CNPJ) → `TOnboardingSetupProposal`, the shape of the form:
   `nome`, `telefone`, `nicho`, `endereco` (CEP, UF, city, neighborhood, street, number), `logo`,
   `instagram`, `site`, `plataformas` (detected integrations). Each field is `{ valor, fonte }`
   or null.

The **AI SDK** is used where rules cannot decide: the segment. This app has 20 retail niches
(`OrganizationNicheOptions`), not chats' 7 segments.

- First, the main CNAE → niche (`nicheFromCnae`). It is what the store declared, and it is known
  from step 1, before the research ends. In the local test against 10 real stores it matched the
  segment the store had chosen more often than Google did: Google files a bakery as "Restaurant",
  children's clothing as a toy store.
- When the CNAE says nothing about the store (a Correios franchise, an unmapped activity),
  deterministic rules over the Google categories ("Pharmacy", "Pet store", "Shoe store"…) and the
  Instagram business category.
- Only when both fail, one structured-output call through `gateway()`
  (`ONBOARDING_RESEARCH_NICHE_MODEL`, default `google/gemini-2.5-flash-lite`) chooses among the 20
  values (or none) from name, categories, description and bio. The result is stored on the
  research row (`nicho_sugerido`, `nicho_origem = MODELO`), so it runs once per business.

The model never writes configuration and never sees tenant data; its output is one enum value
validated by Zod.

**Brand colors** come from the logo, not from a model: when the person keeps the found logo,
`POST /api/onboarding/research/logo` re-hosts it to Storage (Instagram URLs expire) and extracts the
dominant non-neutral color with `sharp` → `corPrimaria`, and white/black → `corPrimariaForeground`
by contrast. The hub band already darkens the primary until white text passes 4.5:1.

## Caching

| Layer | Table | Holds | Validity |
| --- | --- | --- | --- |
| Business | `ampmais_researched_businesses` | One row per business: identity key, lease, ordered progress events, collected result, suggested niche | 30 days; a new `RESEARCH_PIPELINE_VERSION` re-runs |
| Request | `ampmais_lookups` | Cleaned provider answers: `RECEITA_CNPJ` (180 d / 7 d not found), `MAPS_LUGAR`, `MAPS_CARDAPIO`, `PAGINA_LINKS`… | per type |
| Abuse | `ampmais_rate_limit_counters` | Fixed-window counters, atomic upsert, valid across instances | per window |

- Identity: `google:<placeId>` → `instagram:<@>` → `site:<host>` → `cnpj:<14 digits>` →
  `nome:<name>|<city>|<country>`.
  A run started by name adopts the place it finds.
- The 5-minute lease (`bloqueado_ate`) makes two requests for the same business start one run.
- Lookups never store a provider's raw answer (reviewers, partners, share capital); a sole
  trader's legal name loses the CPF the Receita appends.
- **The proposal is not cached.** It is computed from the research row on every read, so changing
  the mapper needs no migration. What the person confirms goes to the real tables.
- The journey points at its research with `respostas.negocioPesquisadoId` (jsonb, no column).
- Images are never cached; the logo is copied per organization when the person keeps it.
- Polling, not realtime: the progress GET is one primary-key select, polled every 1.5 s, every 4 s
  after 20 polls, never in a background tab.

## Routes

| Route | Session | Does |
| --- | --- | --- |
| `GET /api/onboarding/research/candidates?nome=&cidade=&pais=` | signed in, org not required | Maps search (≈ US$ 0.0003); 30 / 10 min per user |
| `POST /api/onboarding/research` `{ research }` | signed in | start or reuse; runs in `after()`; 202; 20 / hour per user |
| `GET /api/onboarding/research?id=` | signed in | progress + result + proposal |
| `GET /api/onboarding/cnpj?cnpj=` | signed in | Receita through `lookups`: BrasilAPI (free, ≈ 0.3 s), Strale via Monid (US$ 0.054) only when BrasilAPI fails or does not have it; 20 / hour per user |
| `POST /api/onboarding/research/logo` `{ researchId }` | signed in | re-host the found logo, return URL + colors |

## Code layout

- `lib/monid/` — transport (price check, run/poll, call + cost budget, neutral errors) and Receita.
- `lib/onboarding/research/` — the copied engine (`research-organization`, `-places`, `-result`,
  `-monid`, `-vision`, `-media`, `-cache`, `sources/`), `cnpj`, plus this app's `niche` (rules,
  CNAE, model), `address` (Brazilian address parser), `logo-colors` and `setup-proposal`.
- `lib/lookups/`, `lib/rate-limit/` — copied as is.
- `app/onboarding/_components/crm/use-setup-proposal.ts` (`useCnpjPrefill` for step 1;
  `useSetupProposal`: research + CNPJ → proposal → segment), `CompanyStage.tsx` (step 1),
  `BusinessStage.tsx` (step 2) and `CompanyResearch.tsx` (`StoreMatch`, `CnpjLookupLine`,
  `ResearchFindings`, `SourceHint`, `companyResearchInput`).
  `page.tsx` passes `researchAvailable` (`MONID_API_KEY` set); the research id is saved in the CRM
  journey answers (`negocioPesquisadoId`) so the Vendas stage and a resume read it back.
- Migration: `drizzle/0184_onboarding_business_research.sql` (three new tables, four enums; nothing
  existing changes). Apply before deploying the code.
- Deviations from chats: the analysis model goes through `gateway()` (no `AI_ANTHROPIC_KEY`);
  `segmentoSugerido` became `nichoSugerido` (this app's niches); `research-apply` is not copied (the
  Empresa form is the apply step).

## Configuration

- `MONID_API_KEY` — required; without it the search UI does not render. **Keep its workspace
  wallet funded.** An empty wallet does not fail the research: Monid refuses each run priced above
  the balance (`BLOCKED`), so cheap Maps searches still pass while site, Instagram, menu and the
  Strale CNPJ fallback all fail, and the searches quietly get worse. The transport logs
  `[MONID] chamada recusada pelo workspace` with Monid's reason.
- BrasilAPI needs no key, but its firewall answers 403 to Node's default user agent: the request
  sends its own `User-Agent`.
- `ONBOARDING_RESEARCH_NICHE_MODEL` — optional, default `google/gemini-2.5-flash-lite`. Needs the
  AI Gateway (`AI_GATEWAY_API_KEY` or Vercel OIDC); without it, rules only.

## Tests

`npm run test:business-research` — the copied engine tests (Monid wire format, hours/links/phone
parsing, place selection, stage order, budgets, error redaction, media SSRF guards), lookups, plus
niche rules, CNAE, address parsing, color extraction and the proposal mapper. No network, no
database, no paid request.

## Later

- ERP journey: Maps menu → "Seus primeiros produtos"; logo, colors, hours → store look.
- Hub de Atendimentos: knowledge blocks → `ai_agent_knowledge` (turn `analise` on).
- Control: Instagram, rating and site as custom fields.
