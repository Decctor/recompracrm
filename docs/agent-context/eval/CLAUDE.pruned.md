# CLAUDE.md

Next.js 16 (App Router), Drizzle on Supabase Postgres, React Query + Axios, Zod, Tailwind v4 + shadcn. npm only.

**Before you finish, run `npm run check`** (route types, typecheck, lint, repository conventions, every test).
A convention failure prints the reason; the rules live in `scripts/checks/conventions.ts`.

Only what the checks cannot decide is written here.

## Code is English, data is Portuguese

Ask: does this name travel as data, or does it only exist inside the code? If it shows up in a `SELECT`, in
`console.log(response.data)` or in a form's state, it is Portuguese (DB columns `snake_case`, Drizzle/Zod
fields `camelCase`, enum values `SCREAMING_CASE`). Function, type, variable, file and folder names are English.

- API envelope keys are code (`{ data, message, pagination }`, `orgId`, `customFieldAnswers`); entity-shaped
  values nested inside keep their Portuguese fields.
- A block the API attaches to an entity extends it, so it is Portuguese too (`valores.custoTotal`, not
  `valuation.totalCost`).
- Don't translate fields when they enter a signature: `TPricedItem = { produtoId }`. A mapper must compute
  something, not rename. Reference: `lib/productions/valuation.ts` + `app/api/productions/route.ts`.
- Everything the user reads (UI, API messages, Zod errors) is Brazilian Portuguese with accents.

## Shape of a feature

- Route file order: input schema → service function (typed `input`/`session`, no `NextRequest`, no
  `NextResponse`) → route handler → `appApiHandler` export. Responses are `{ data, message }`.
- One GET serves list and detail: `{ data: { byId, default } }`, one of them null.
- Parent and children travel in one payload. Children carry optional `id` and `deletar`; persist them with
  `handleSimpleChildRowsProcessing` (`lib/db-utils`), scoped by `organizacaoId`.
- Create is `NewFoo`, edit is `ControlFoo` (loads, then `redefineState`). No inline editing on pages: CRUD goes
  through modals.

## Dashboard hub (`app/dashboard/_hub/`)

- An attention hub, not analytics: no filters. The band stays above the tabs; a tab the organization lacks is
  not rendered (not disabled, not empty).
- Each block is gated by `canAccessDashboardCapability` and its query carries `enabled`, so an organization
  without the module never calls the endpoint. Each block owns its query.
- A cell with no data prints "—", never 0. RFM movement is "novos" (arrivals), never "±": there is no history.
- The frame is `components/ui/section.tsx`; `panel.tsx` only adds presets. Do not create another shell.

## Exports, help guides, POS

- Spreadsheet export: one field catalog per entity, screens only pick presets. The selection reaches the server
  (fields declare `sources`, the route computes only those). A field without permission is absent; a cell with
  no data is empty, never 0. Reference: `lib/products/export-*` + `app/api/products/export/route.ts`.
- Help guides: screens point at a guide id in `app/_content/help-guides.ts`. PDFs come from
  `recompracrm-studio`, never an upload screen. No tours, beacons or hover-only icons (counter tablets have no
  hover); `HelpGuideCallout` only before a decision that is costly to undo.
- Barcode scanners are keyboard wedges: detect by key timing (`createBarcodeScanDetector`), never by focus.
  Resolution is server-side. Duplicate barcodes are a warning, not a constraint.
- The checkout scale is read in the browser over Web Serial (never the desktop agent or the server). It belongs
  to the computer (localStorage profile), not the organization; nothing shows until a scale has answered. A
  weighing is always a new cart line. A new scale brand is a new frame test, not a new parser.
- A POI sale is marked by `sales.idExterno` starting with `"POI-"` (no column, on purpose).

## WhatsApp

- The Meta callback never renders JSON: it redirects with `whatsapp=…` or `whatsappErro=…`. Reconnecting reuses
  the connection matched by Meta phone ID (`planWhatsappConnectionUpsert`).
- The store pays Meta directly; we never rebill. Payment is proven only by a delivered test message.
- Extra Meta phone fields are fetched apart from `?fields=status` and never throw: a refused field would fail
  the health check and email the store to reconnect a working number.
- "Connected" comes from the health check (`lib/whatsapp/meta-access.ts`), not `dataExpiracao`.
- A number the store stopped using is deactivated (`dataDesativacao`), never deleted. Anything that sends,
  checks or shows "the channel" filters `isNull(dataDesativacao)`.
- QR (internal gateway) is not offered in onboarding.

## Platform billing (Stripe)

- Two accounts, nothing migrates: `SYNCRONIZA` (legacy) and `RECOMPRACRM` (new sales). The row's
  `stripeConta` names the account for every existing customer, subscription, session or price:
  `getStripeClient(resolveStripeAccount(row.stripeConta))`. Only creating a customer uses
  `getStripeSalesAccount()`, and writes `stripeConta` in the same update as `stripeCustomerId`.
- Unprefixed `STRIPE_*` env vars are `SYNCRONIZA`; `STRIPE_RECOMPRACRM_*` the other. `NEXT_PUBLIC_STRIPE_*_PRICE_ID`
  are the sales account's prices and are inlined at build.
- Invoice lines carry the price in `line.pricing.price_details.price` (API 2025-03-31+); read both shapes and
  include the legacy account's price IDs in comparisons.
- What is sold: base plans `CRM` / `CRM_ERP`, add-ons `HUB_ATENDIMENTOS` / `CONSULTORIA`. Flat, per store,
  never a tier or a usage cap. `ESSENCIAL`/`CRESCIMENTO`/`ESCALA` are legacy: kept, not sold.
- Capabilities come from `resolveSubscriptionEntitlements`; the Stripe subscription is the source of truth, and
  only subscriptions with `metadata.pricingModel = "MODULAR"` are synced. A stored plan is not a paying store
  (trials have one too): use `assinaturaEmTeste` or `hasChargeableStripeSubscription`.
- Access is decided only by `resolveOrganizationSubscriptionAccess(row)`. Exemption/courtesy fields are
  admin-only, out of `OrganizationSchema`. `assinaturaManualPagoFim` is derived: never write it.
- Add-ons are bought in the app, not the billing portal (its default configuration is shared with
  `recompracrm-chats`). The Hub's Stripe product must not use the `chats_` prefix.

## Syncroniza Control

RecompraCRM decides the lifecycle state; Control decides the conversation. Messages, tasks and alerts are
Control workflows, never a messaging engine here. Sync hooks run in `waitUntil` and never throw. A custom field
is sent only if it exists in Control.

## Onboarding

"Primeiros passos" decides the segment by where sales actually come from, never by
`poiConfiguracao.vendas.registroAtivo` (every org is born with it). Design: `docs/onboarding/activation-by-segment.md`.

Commits: `feat:` / `fix:` / `refactor:`.
