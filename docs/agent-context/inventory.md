# Agent-facing text: inventory and claim classification

Snapshot of `6b1459a` (before this work). Classes:

- **R** restates code or types → delete (an agent reads the neighbouring file anyway)
- **E** mechanically enforceable → converted into a check, then the prose is deleted
- **J** irreducible judgment call → kept only if concise (`docs/agent-context/eval/CLAUDE.pruned.md`)
- **X** stale or contradicted by the code → delete

## 1. Files and how they reach an agent

| File | Bytes | Reaches Claude Code how | Notes |
|---|---:|---|---|
| `CLAUDE.md` | 51,784 | system prompt, every session (~13k tokens) | 43 sections, 177 bullets |
| `AGENTS.md` | 12,902 | **not loaded** when `CLAUDE.md` exists (verified by canary); Codex/Cursor read it | duplicates CLAUDE.md; contradicts it on `Modals/Internal` |
| `CONTEXT.md` | 10,233 | on demand | domain glossary (Portuguese) |
| `DESIGN.md` | 24,814 | on demand (impeccable skill) | design system |
| `PRODUCT.md` | 4,994 | on demand (impeccable skill) | product overview |
| `README.md` | 1,764 | on demand | human readme, out of scope |
| `.claude/skills/*` (13 skills, 248 files) | 1,575,300 | descriptions in system prompt (7,406 chars ≈ 1.9k tokens); bodies on `Skill` call | vendored from 6 upstreams (`skills-lock.json`) |
| `.agents/skills/*` | 1,575,300 | never (Codex copy) | byte-identical duplicate of `.claude/skills` |
| `.cursor/skills/web-design-guidelines` | 1,229 | never (Cursor) | |
| `.impeccable/design.json` | 18,692 | impeccable skill only | |
| `skills-lock.json` | 2,962 | never | install manifest |
| `docs/**` (115 files) | 2,318,584 | on demand; 3 files linked from CLAUDE.md, ~60 cited in code comments | see §4 |
| `lib/**/README.md` (7) | 88,987 | on demand | module docs next to code |
| `scripts/audit-cardapio-web-sales.md` | 4,727 | on demand | one-off audit notes |

Skill descriptions (chars in system prompt): impeccable 1005, social 960, ai-seo 780, copywriting 669,
content-strategy 659, ai-sdk 606, copy-editing 595, shadcn 540, frontend-design 399, vercel-react-best-practices
329, vercel-composition-patterns 318, improve-codebase-architecture 290, migrate-radix-to-base 256.

## 2. CLAUDE.md, claim by claim

| Section | Claim | Class | Now |
|---|---|---|---|
| Tech Stack | npm only; foreign lockfile breaks Vercel | E | `npm-only`, `declared-dependencies` |
| | typecheck is tsrs, exits 2, own cache | R | `package.json` script |
| | framework/DB/auth/UI/state/fetching/validation/video/storage/rich text/toasts/icons list | R | `package.json` |
| | Stripe two accounts | J | pruned §Stripe |
| Schema | tables via `newTable` (ampmais_ prefix) | E | `drizzle-new-table` |
| | PK `varchar(255)` + `randomUUID`; `data_insercao` default now | R | every schema file |
| | Portuguese snake_case columns / camelCase fields | J | pruned §Code is English |
| | FK cascade "where appropriate" | R | vague; neighbours show it |
| | export relations, inferred types | R | |
| | barrel-export from `schema/index.ts` | E | `schema-barrel` |
| | pgEnums in `schema/enums.ts` | E | `pg-enum-location` |
| Zod | `required_error` + `invalid_type_error` everywhere | E | `zod-error-messages` (ratchet, 47 files) |
| | `z.enum` in `schemas/enums.ts` | E | `zod-enum-location` (ratchet, 22 files) |
| | export schema + `T` type; date transform; `.omit()` computed fields | R | |
| API routes | new routes only under `app/api/**/route.ts` | E | `no-pages-api` |
| | four-part file order; service has no `NextRequest`/`NextResponse` | J | pruned §Shape of a feature |
| | `TGetSalesInput` naming | E | `route-type-names` |
| | session via `getCurrentSessionUncached`; export via `appApiHandler`; no `apiHandler`/`NextApi*` | E | `app-route-handler` (ratchet, 42 routes) |
| | client types never from `@/pages/api` | E | `no-pages-api-imports` |
| | GET query-param transform recipes (35 lines of code) | R | every route |
| | `URLSearchParams` in client queries; mutations plain Axios | E/R | `mutations-are-plain` |
| | multi-mode GET `{ byId, default }` | J | pruned |
| | nested parent+children payloads; `handleSimpleChildRowsProcessing` with `deletar` | J | pruned |
| | `{ data, message }` response | J | pruned |
| Query hooks | private fetch fn, `queryKey` exposed, `byId` suffix, debounce params | R | `lib/queries/*` |
| Mutations | thin Axios wrappers, no React Query | E | `mutations-are-plain` |
| State hooks | `use-internal-{entity}-state.tsx` | E | `state-hook-naming` (ratchet: 44 of 74 files don't follow it) |
| | expose state/updaters/redefineState; `useCallback` | R | |
| | soft-delete `deletar` | J | pruned |
| Modals | org-facing modals in `Modals/{Domain}`, `Internal` for admin | E | `internal-modals-admin-only` (ratchet, 15 importers) |
| | `NewFoo` / `ControlFoo` | J | pruned |
| | 40-line `ResponsiveMenu` example; Blocks folder | R | |
| Admin pages | server `page.tsx` + client `-page.tsx`; sidebar | R | |
| | no inline editing | J | pruned |
| Hub (14 bullets) | attention hub, no filters; band + tabs; absent tab not rendered | J | pruned |
| | capability gating + `enabled` | J | pruned |
| | activation panel, segments, milestones, regression rules (2 bullets, 1.6 KB) | R | `lib/onboarding/activation.ts` + its tests; one J line kept (segment by real sales source) |
| | brand marks from model, art from map | R | |
| | every org gets the hub; empty hints | R | `resolveHubEmptyHints` |
| | frame is `Section`, don't open a third | J | pruned (history paragraph dropped) |
| | `Panel.Body`/`Bleed`; `hub-table` responsive | R | |
| | each block owns its query | J | pruned |
| | `grid-cols-1` at base | E | `hub-grid-base-column` |
| | "—" never 0; "novos" never "±" | J | pruned |
| | prefer existing hook; small GET under owning resource | R | |
| | today from `useDayKey()` | E | `hub-today-from-hook` |
| | band colour darkened for contrast | R | `darkenUntilReadableWithWhite` |
| Spreadsheet export (6) | catalog per entity; selection reaches server; absent vs null vs empty | J | pruned |
| | catalog order, locked identity cols, localStorage | R | `lib/products/export-*`, tested |
| Help guides (8) | guide = subject; catalog in code | R | |
| | PDFs from studio, versioning via `atualizadoEm` | J | pruned (studio is outside this repo) |
| | editions follow program | R | `lib/help/guides.ts`, tested |
| | three surfaces, no tours/hover | J | pruned |
| | `HelpGuidesMenu` outside `ActionToolbar` | E | `help-guides-menu-placement` |
| | gating; new tab vs dialog; analytics event | R | |
| WhatsApp (8) | callback never renders JSON; `planWhatsappConnectionUpsert` | J | pruned |
| | five steps; `WhatsappChannelSteps` | R | `resolveWhatsappChannelSteps`, tested |
| | store pays Meta, proven by delivered test | J | pruned |
| | extra fields fetched apart, never throw | J | pruned |
| | QR not in onboarding | J | pruned |
| | deactivate not delete; filter `isNull(dataDesativacao)` | J | pruned |
| | hub notice visibility; Control events | R | |
| | connected from health check | J | pruned |
| POI hub (5) | band order; history filters; quick signup | R | |
| | `resolvePoiHubAccess` | R | |
| | `"POI-"` marker, no column on purpose | J | pruned |
| | sale + accumulation one event | R | `hub-history.ts`, tested |
| POS barcode (5) | timing not focus | J | pruned |
| | capture-phase listener, dialog ownership | R | `useBarcodeScanner` |
| | server-side resolution order | R | `lookupPOSProductsByBarcode`, tested |
| | every cart screen mounts `usePOSBarcodeScan` | J | dropped: not checkable, low value |
| | duplicates are a warning | J | pruned |
| POS scale (7) | Web Serial in browser; brand-generic parser; belongs to computer; nothing without detection; new line | J | pruned (one bullet) |
| | singleton, live store, stable twice, KG | R | tested in `serial-scale-*` |
| Stripe accounts (8) | two accounts, `stripeConta`, `getStripeClient(resolveStripeAccount())` | J/E | pruned + `stripe-client` |
| | `resolveStripeAccount(null)` = SYNCRONIZA | R | `services/stripe/index.test.ts` |
| | only new customers read sales account | J | pruned |
| | no second subscription; one webhook, two secrets | R | code + tests |
| | env var mapping; price IDs inlined | J | pruned |
| | invoice `pricing.price_details.price` | J | pruned |
| | account shared with chats app | J | pruned |
| Plans + add-ons (11) | flat, no tiers/caps; legacy plans | J | pruned |
| | capabilities from `resolveSubscriptionEntitlements`; Stripe source of truth; MODULAR mark; stored plan ≠ paying | J | pruned |
| | suggest by use | R | `resolvePlanSuggestion`, tested |
| | rewrite only on change; partner commission | R | tested |
| | add-ons in app; no `chats_` prefix | J | pruned |
| | public prices from config | J | dropped: one grep away |
| Access grants (5) | one access decision | J | pruned |
| | evaluation order | R | `access-grants.test.ts` |
| | exemption/courtesy reason + admin-only | J | pruned |
| | manual billing behaviour | R | |
| | `assinaturaManualPagoFim` derived | J | pruned |
| Control (9) | RecompraCRM decides state, Control the conversation | J | pruned |
| | off without key; forward only; send only changes; silent backfill; trial-ending; stuck nudges | R | `lib/control/lifecycle.ts`, tested |
| | custom fields must exist | J | pruned |
| | hooks never throw; hourly cron | J/R | pruned (first half) |
| Public pages | no auth, layout, params Promise, access at API layer | R | |
| Components | directory map | R | |
| Brand logo (whole section) | never import logo files; lockup/tone; on-dark trap | E | `brand-logo-import` + the `BrandLogo` types |
| Naming | PascalCase/kebab files; `T` prefix; `Enum` suffix; `useInternal` | R/E | neighbours; `route-type-names`, `state-hook-naming` |
| | messages in Portuguese | J | pruned |
| Portuguese vs English (5 rules + examples, 4.6 KB) | the one question; envelope vs entity; computed blocks; don't translate in signatures | J | pruned, ~1 KB |
| Git | commit prefixes | J | pruned |
| | docs-only pushes don't build | R | `scripts/vercel-ignore-build.sh` |

Totals for CLAUDE.md: R ≈ 55%, E ≈ 20%, J ≈ 25% of claims; J text compresses from ~17 KB to ~7 KB.

## 3. AGENTS.md

| Claim | Class | Now |
|---|---|---|
| npm only + table of 3 hoisted imports + `git stash` warning | E | packages declared; `npm-only`, `declared-dependencies` |
| "Before writing code" (read patterns, check enums, db-utils, Internal modals) | R / **X** | points new modals at `Modals/Internal`, which CLAUDE.md reserves for admin |
| App Router pattern | E/R | duplicate of CLAUDE.md |
| New-feature checklist (7 steps) | R / **X** | step 6 contradicts CLAUDE.md on modal location |
| Common mistakes (12) | E/R/J | enforced (enums, mutations, routes, Stripe) or restated; pricing rule already enforced by `test:product-pricing` |
| Key utility functions / UI components tables | R | grep |
| Language & messaging | J | pruned §Code is English |
| Next.js managed block | — | written back by `next dev`; kept verbatim |

## 4. docs/ (115 files, 2.3 MB)

| Group | Files | Bytes | What it is | Class |
|---|---:|---:|---|---|
| `docs/dev-planning/` | 66 | 1,466,102 | implementation plans for shipped features | R (history; the code is the current truth) |
| `docs/` root designs | 31 | 446,061 | feature designs, integration specs | R/J mixed; 17 cited from code comments |
| `docs/onboarding/` | 7 | 198,052 | activation and onboarding design | J (2 linked from CLAUDE.md) |
| `docs/tabs/`, `benefits-clubs/`, `domain/`, `adr/` | 6 | 135,686 | domain design, one ADR | J |
| `docs/reviews/`, `landing/`, `security/` | 5 | 72,683 | reviews, prompts, classification | R |

Whether any of it earns its place is what the ablation measures (conditions A/B include it, C does not).

## 5. Conflicts and drift found while auditing

- `AGENTS.md` checklist puts new modals in `components/Modals/Internal/`; `CLAUDE.md` reserves that folder for
  admin UI; 15 organization-facing files already import from it.
- `state-hooks/use-internal-*-state.tsx` is followed by 30 of 74 files.
- 42 App Router routes don't use `appApiHandler` (payment terminal, queues, webhooks, OAuth callbacks).
- 69 of 307 test files ran in no script; `lib/access/capabilities.test.ts` had been failing since
  `bcb0cd8` because nothing ran it.
- `npm run typecheck` fails on a fresh clone (58 errors) until `next typegen` runs; `npm run check` does it first.
