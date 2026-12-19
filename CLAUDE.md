# CLAUDE.md — Codebase Patterns & Conventions

This file documents the architectural patterns, conventions, and "tastes" of this codebase. Follow these patterns when writing new code.

## Tech Stack

- **Package manager**: **npm** (`package-lock.json`). Never pnpm/yarn/bun — Vercel picks the package manager by lockfile, and a foreign one breaks the build on undeclared transitive imports. See *Package Manager* in AGENTS.md.
- **Typecheck**: `npm run typecheck` — [tsrs](https://github.com/oxc-project/tsrs), the Rust port of tsc 7.1 (~5s full check vs ~35s for tsc; same diagnostics). It exits with code 2 on errors and keeps its own cache in `node_modules/.cache/tsrs`. The `typescript` package stays installed for Next.js and is the reference if tsrs ever disagrees.
- **Framework**: Next.js 16 (App Router)
- **Database**: PostgreSQL via Supabase, Drizzle ORM
- **Auth**: Lucia (session-based), `admin: boolean` flag on users for platform admin access
- **UI**: Tailwind CSS v4, Radix UI, shadcn/ui components
- **State**: Custom `useState` + `useCallback` hooks (no react-hook-form)
- **Data fetching**: React Query (`@tanstack/react-query`) + Axios
- **Validation**: Zod
- **Video**: Mux (`@mux/mux-node` server, `@mux/mux-player-react` client)
- **File storage**: Supabase Storage
- **Payments**: Stripe — two accounts for platform billing, see *Platform Billing (Stripe) Conventions*
- **Rich text**: Tiptap v3
- **Toasts**: Sonner
- **Icons**: lucide-react

---

## Database Schema Conventions

**Location**: `/services/drizzle/schema/` (one file per domain)

- Use `newTable` from `./common.ts` (prefixes tables with `ampmais_`)
- Primary keys: `varchar("id", { length: 255 })` with `.$defaultFn(() => crypto.randomUUID())`
- Timestamps: `timestamp("data_insercao").defaultNow().notNull()`
- Portuguese field names in snake_case for DB columns (e.g., `titulo`, `descricao`, `nivel_acesso`)
- camelCase for Drizzle field names (e.g., `nivelAcesso`, `dataInsercao`)
- Foreign keys use `onDelete: "cascade"` where appropriate
- Export `relations`, inferred types (`$inferSelect`, `$inferInsert`), and barrel-export from `schema/index.ts`
- **Enums (Drizzle `pgEnum`)** go in `schema/enums.ts`, not co-located with the table file

---

## Zod Schema Conventions

**Location**: `/schemas/` (one file per domain)

- Every field should have explicit `required_error` and `invalid_type_error` messages
- **Enums (Zod `z.enum`)** go in `/schemas/enums.ts`, not co-located with entity schemas
- Export both the schema and the inferred type: `export const FooEnum = z.enum([...])` + `export type TFooEnum = z.infer<typeof FooEnum>`
- Date fields use `.string().datetime().transform(val => new Date(val))` pattern
- Include `dataInsercao` and computed fields in base schemas, then use `.omit()` in API input schemas to remove them

---

## API Route Conventions

**Location**: `/app/api/` (App Router)

### Migration standard

- New and migrated API routes must live under `/app/api/**/route.ts`; do not add new `pages/api` routes.
- Route files follow four parts in order: input schema, service function, route handler, method export.
- Input/output type names use the operation verb and resource: `TGetSalesInput`, `TCreateSaleOutput`, `TUpdateProductInput`, `TDeleteGoalOutput`.
- Service functions receive typed `input` and `session` when authenticated, do all business/database work, and never read `NextRequest`, cookies, or return `NextResponse`.
- Route handlers read the session with `getCurrentSessionUncached` from `@/lib/authentication/session`, parse query/body input, delegate to the service, and return `NextResponse.json`.
- Export handlers through `appApiHandler`; do not use `apiHandler`, `NextApiRequest`, `NextApiResponse`, or `@/lib/authentication/pages-session` in App Router routes.
- Client query/mutation types must import from `@/app/api/**/route`, never from `@/pages/api/**`.

### GET query params

Parse raw query params as strings in the route handler and transform them in the Zod input schema:

```typescript
const GetFoosInputSchema = z.object({
	page: z
		.string({ invalid_type_error: "Tipo inválido para página." })
		.optional()
		.nullable()
		.transform((v) => (v ? Number(v) : 1)),
	ids: z
		.string({ invalid_type_error: "Tipo inválido para IDs." })
		.optional()
		.nullable()
		.transform((v) => (v ? v.split(",") : [])),
	activeOnly: z
		.string({ invalid_type_error: "Tipo inválido para ativo." })
		.optional()
		.nullable()
		.transform((v) => v === "true"),
	periodAfter: z
		.string({ invalid_type_error: "Tipo inválido para período." })
		.optional()
		.nullable()
		.transform((v) => (v ? new Date(v) : null)),
});
```

Client queries build URLs with `new URLSearchParams()`, omit null/undefined/empty values, join arrays with commas, and serialize dates with `.toISOString()`. Mutation files stay as plain Axios wrappers and do not import React Query hooks.

### Structure

```typescript
// 1. Input schema with explicit type export
const GetFoosInputSchema = z.object({ ... });
export type TGetFoosInput = z.infer<typeof GetFoosInputSchema>;

// 2. Business logic function (pure, no request/auth handling)
async function getFoos({ input }: { input: TGetFoosInput }) {
  // DB queries here
  return { data: { ... }, message: "..." };
}
export type TGetFoosOutput = Awaited<ReturnType<typeof getFoos>>;

// 3. Route handler (auth + parsing + delegation)
async function getFoosRoute(request: NextRequest) {
  const session = await getCurrentSessionUncached();
  if (!session) throw new createHttpError.Unauthorized("...");
  if (!session.user.admin) throw new createHttpError.Forbidden("...");
  const input = GetFoosInputSchema.parse({ ... });
  const result = await getFoos({ input });
  return NextResponse.json(result);
}

// 4. Export via appApiHandler
export const GET = appApiHandler({ GET: getFoosRoute });
```

### Multi-mode GET endpoints

Instead of separate routes, use a single GET with conditional logic:

```typescript
// Response shape: only one field is non-null at a time
return {
	data: {
		byId: singleResult, // when ?id= is provided
		default: listResult, // when listing (with pagination)
	},
	message: "...",
};
```

### Nested payloads for create/update

Parent + children are sent together in one request:

```typescript
const CreateFooInputSchema = z.object({
	foo: FooSchema.omit({ dataInsercao: true, autorId: true }),
	fooChildren: z.array(FooChildSchema.omit({ fooId: true, dataInsercao: true })),
});
```

### Child entity management (insert/update/delete)

Children include optional `id` and `deletar` fields. Use `handleSimpleChildRowsProcessing()` from `/lib/db-utils/` for batch operations in a transaction:

```typescript
await handleSimpleChildRowsProcessing({
	trx: tx,
	table: childTable,
	entities: input.children,
	fatherEntityKey: "parentId",
	fatherEntityId: parentId,
	organizacaoId, // tenancy isolation
});
```

### Response format

Always `{ data: ..., message: "..." }`. Export the return type for client consumption.

---

## Query Hook Conventions

**Location**: `/lib/queries/` (one file per domain)

- Separate fetch functions (private) from hooks (exported)
- Query keys are exposed alongside the hook: `return { ...useQuery({ queryKey, queryFn }), queryKey }`
- Use `byId` suffix for single-entity hooks: `useAdminFooById({ fooId })`
- List hooks include pagination params with debounce: `params`, `updateParams`, `debouncedParams`
- Type the fetch function response using the route's exported output type

```typescript
async function fetchFooById(id: string) {
	const { data } = await axios.get<TGetFoosOutput>(`/api/admin/foos?id=${id}`);
	const result = data.data.byId;
	if (!result) throw new Error("...");
	return result;
}

export function useAdminFooById({ fooId }: { fooId: string }) {
	return {
		...useQuery({ queryKey: ["admin-foo-by-id", fooId], queryFn: () => fetchFooById(fooId) }),
		queryKey: ["admin-foo-by-id", fooId],
	};
}
```

---

## Mutation Conventions

**Location**: `/lib/mutations/` (one file per domain)

- Thin wrappers around Axios calls
- Type inputs/outputs from the API route's exported types
- Functions are named to match the API operation: `createFoo`, `updateFoo`, `deleteFoo`
- No React Query mutation logic here — that goes in the component/modal

---

## State Hook Conventions

**Location**: `/state-hooks/` (one file per entity)

- Named `use-internal-{entity}-state.tsx`
- Define a state schema using Zod (`.omit()` computed fields, `.extend()` with `id` and `deletar`)
- Accept `initialState: Partial<T>` and provide defaults
- Expose: `state`, `updateX`, `addChild`, `removeChild`, `redefineState`, `resetState`
- All updaters wrapped in `useCallback`
- `removeChild` uses soft-delete pattern: if item has `id`, mark `deletar: true`; if new (no `id`), filter out
- Export the return type: `export type TUseInternalFooState = ReturnType<typeof useInternalFooState>`

---

## Modal Conventions

**Location**: `/components/Modals/{Domain}/` for everything the organization's users see (e.g.
`Modals/CustomFields`, `Modals/Coupons`). `/components/Modals/Internal/` is reserved for admin and
platform-internal UI; do not put organization-facing modals there.

### Naming

- **`NewFoo.tsx`** — Create modal. Uses blank initial state.
- **`ControlFoo.tsx`** — Edit modal. Fetches existing data via query hook, hydrates state with `redefineState` in `useEffect`.

### Structure

```typescript
type NewFooProps = {
  closeModal: () => void;
  callbacks?: {
    onMutate?: (variables: TInput) => void;
    onSuccess?: () => void;
    onError?: (error: Error) => void;
    onSettled?: () => void;
  };
};

export function NewFoo({ closeModal, callbacks }: NewFooProps) {
  const { state, updateFoo, ... } = useInternalFooState({ initialState: {} });

  const { mutate, isPending } = useMutation({
    mutationKey: ["create-foo"],
    mutationFn: createFoo,
    onMutate: (vars) => callbacks?.onMutate?.(vars),
    onSuccess: (data) => { callbacks?.onSuccess?.(); toast.success(data.message); closeModal(); },
    onError: (err) => { callbacks?.onError?.(err); toast.error(getErrorMessage(err)); },
    onSettled: () => callbacks?.onSettled?.(),
  });

  return (
    <ResponsiveMenu
      menuTitle="NOVO FOO"
      menuActionButtonText="CRIAR"
      menuCancelButtonText="CANCELAR"
      actionFunction={() => mutate(state)}
      actionIsLoading={isPending}
      stateIsLoading={false}
      stateError={null}
      closeMenu={closeModal}
    >
      <FooGeneralBlock foo={state.foo} updateFoo={updateFoo} />
    </ResponsiveMenu>
  );
}
```

### Form Blocks

- Located in `Blocks/` subdirectory within the modal folder
- Each block is a logical group of fields (General, Contact, Content, etc.)
- Receive state slice + updater function as props
- Use `ResponsiveMenuSection` for visual grouping inside modals

---

## Admin Page Conventions

**Location**: `/app/(admin)/admin-dashboard/`

- **Server component** (`page.tsx`): Auth check, redirect if not admin, renders client component
- **Client component** (`{name}-page.tsx`): Main page logic with hooks and state
- Admin dashboard has its own sidebar layout (`layout.tsx` + `AdminSidebar.tsx`)
- Pages render lists/cards with action buttons that open `New*` or `Control*` modals
- No inline editing — all edits happen through modals

---

## Dashboard Hub Conventions

**Location**: `/app/dashboard/_hub/`

- `/dashboard` is an attention hub, not an analytics page. Deep analysis lives in each module (Vendas > Resultados, Financeiro > Visão geral, Campanhas > Estatísticas). Never add filters to the hub.
- **One band, three tabs.** `hero-band.tsx` sits on top and does not change with the tab: today's sales, the active goal as a ring, and the value at risk. Below it, `tab-bar.tsx` switches only the detail area — Relacionamento (default), Operação, Equipe, one file each under `_hub/tabs/`. The band stays put on purpose: splitting the whole dashboard into tabs would make half the users click before seeing any number.
- **A tab the organization does not have is not rendered** — not disabled, not empty. Operação exists only when `erp.acesso` is true, so a CRM-only organization (most of the base) sees two tabs and no dead space. Relacionamento is the default because it is the only tab every organization has.
- Inside a tab, every block is governed by its capability through `canAccessDashboardCapability`, the same check the sidebar and command palette use, and the block's query carries `enabled` so an organization without the module never calls the endpoint.
- **"Primeiros passos" sits above the band** (`_hub/activation-panel.tsx`), tab-independent like the band. It renders `lib/onboarding/activation.ts`: the store's segment (integration, counter, ERP by channel, CRM + ERP, no source — decided by where sales actually come from, never by `poiConfiguracao.vendas.registroAtivo`, which every org is born with), one milestone ladder, **one** next action. Steps waiting on Meta or an import show "em andamento" and the action moves to the next step the store can take. It disappears once the store is activated and comes back with a single action on regression (channel lost, no delivery in 14 days, no ERP channel sale in 7). While it is hidden, the slot belongs to `WhatsappChannelNotice`. Only members with `empresa.editar` see it. Design and data: `docs/onboarding/activation-by-segment.md`.
- **Brand marks come from the model, art from a map.** A milestone that belongs to someone carries `marca` (Meta, the connected integrations, RecompraCRM, the ERP channel) and `activation-track.tsx` draws it: glyphs in the marker, integration logos as a chip under the label (they are wide wordmarks). The isometric scene beside the action comes from `activation-art.ts`; DESIGN.md, "Ilustrações isométricas", says how a new one is made. The highlighted step is the one the next action resolves, not the first unfinished one.
- **Every org gets the hub, sales or not.** Empty blocks before activation point to the action that fills them (`resolveHubEmptyHints`, `Panel.Empty` with `action`); after activation an empty block keeps its plain text. Never bring back a separate "registre sua primeira venda" page in place of the hub.
- **The frame is `components/ui/section.tsx`, never a new one.** `panel.tsx` holds only what `Section` lacks — the hub's header preset, the list row, the stat tile and the loading/error/empty states — and `Panel` *is* `Section.Root`. This file already went the other way once: it reimplemented border, radius and header, and the single-line header with `truncate` turned into "COMO A ..." on a phone, which is exactly what `Section.Header` (`flex-wrap`) and `Section.Actions` (drops to the next line) solve. `Section` itself exists because two competing shells had to be merged; do not open a third.
- Content goes in `Panel.Body` (with padding) or `Panel.Bleed` (edge to edge: divided lists and tables). `Bleed` cancels `Section.Root`'s padding and `gap-6`, so don't retune the root's gap when you use it.
- Tables use `hub-table.tsx`, which stops being a table below `sm`: the header disappears, the first column becomes the row title and the rest become labelled pairs. A four-column grid does not fit 400px — the uppercase headers collide — and a dashboard glanced at on a phone shouldn't need a horizontal gesture or lose columns.
- Each block owns its query, so one failing endpoint blanks only that block.
- Every hub grid declares `grid-cols-1` at the base breakpoint. A grid with no template gets an implicit `auto` column, whose minimum is the widest nowrap line inside it (a `truncate` client name), so the page scrolled sideways on phones. `minmax(0,1fr)` lets `truncate` do its job.
- **A cell with no data prints "—", never 0.** `useOperationsPending` composes the pendências table out of the per-module queries and leaves `null` where the source does not answer (stock has no "valor parado"; the finance totals route has no count). A zero there would be a claim the data cannot make.
- Same rule for movement between RFM segments: there is no segmentation history, so `/api/segmentations/distribution` reports **arrivals** into a segment, never a net delta. Label it "novos", never "±".
- Prefer an existing query hook. When the hub needs a shape no module exposes, add a small GET route under the owning resource (e.g. `/api/clients/stats/relationship-pulse`) and its hook in `lib/queries/dashboard-hub.ts`.
- "Today" comes from `useDayKey()` plus `resolveTodayRange()`, never from module-level date constants: the page stays open all day on a counter tablet.
- The band paints the organization's own primary, darkened until white text passes 4.5:1 (`darkenUntilReadableWithWhite`). Org colors come from the database with no contrast guarantee and the band's caption line is 13px — without the adjustment a light brand color makes it unreadable.

## Supabase Realtime Conventions

**Location**: `services/supabase/index.ts` (`realtimeClient`, `subscribeRealtimeChannel`, `removeRealtimeChannel`), `lib/realtime/token.ts` (pure, tested by `npm run test:realtime-token`), `app/api/realtime/token/route.ts`, `drizzle/0184_chats_realtime_rls.sql`.

- **The anon key reads nothing.** Every `ampmais_` table has RLS, and anon has no SELECT. The browser joins `postgres_changes` with a token from `GET /api/realtime/token`: HS256, signed with `SUPABASE_JWT_SECRET`, role `authenticated`, 1 hour, carrying `organizacao_id` and `atendimentos` (Hub + `atendimentos.visualizar`, the rule of `assertChatAccess`). Policies read those claims.
- **Channels go through the helpers.** `createRealtimeChannel` → `subscribeRealtimeChannel(channel, callback)` → `removeRealtimeChannel` in the cleanup. The helper subscribes only after the token is set (a join with the anon key gets no events and no error) and reports `CHANNEL_ERROR` when there is no token, so the screen falls back to polling. Never call `channel.subscribe()` directly or use `supabaseClient` for channels; `supabaseClient` stays anon for storage.
- **A table added to the `supabase_realtime` publication needs a SELECT policy for `authenticated`** keyed on `organizacao_id = (select auth.jwt() ->> 'organizacao_id')`, plus a claim if the module has its own permission. Without it the channel is silent. Never grant anon to make it work.

## Spreadsheet Export Conventions

**Location**: `lib/exportations/` (generic), `lib/products/export-{fields,data,metrics,sheets}.ts` + `app/api/products/export/route.ts` (reference implementation, tested by `npm run test:product-export`), `components/Modals/Exportation/ExportFieldPicker.tsx`.

- **The user picks the columns.** An entity declares one field catalog (label = column header, group, `requires` permission, `periodic`, `sources`); each screen only names a preset of keys. Never build a second export of the same entity per screen: the Produtos and Estoque tabs share catalog, route and modal, and differ only in preset, filters and row shape (`scope`).
- **The selection reaches the server.** Each field declares the `sources` it needs and the route computes only those. Filtering columns on the client would still pay for every join on every page.
- **Columns follow catalog order, never click order**, and identity columns (ID, code, name) are always in, locked. People build PROCV on top of these files.
- **A field without permission is absent** — not in the picker, not computed, not in the payload. The route normalizes requested keys against permissions and ignores the rest (the browser-stored selection may come from another access level).
- **A section not requested is absent; a section that doesn't apply is `null`; a cell with no data is empty, never 0.** Stock value with an unknown cost is empty, not undercounted.
- The last selection is remembered per screen in `localStorage` (`field-selection-storage.ts`) with a "padrão da aba" reset; it's a convenience, never trusted.

## Help Guides Conventions

**Location**: `app/_content/help-guides.ts` (catalog), `lib/help/guides.ts` (pure, tested by `npm run test:help-guides`), `components/HelpGuides/`, `components/Help/HelpGuidesLibrary.tsx` (the "Guias" section of `/help`).

- **A guide is a subject, not a file.** `HELP_GUIDES` keys a guide ("estoque-recontagem") to its materials: `PDF`, `VIDEO` (Mux `playbackId` or a direct file) and `PAGINA` (a `/help/<slug>` tutorial or an external page). Screens point at the guide id; adding a video to a guide is one more material in the catalog, no screen changes.
- **The catalog lives in code**, like `HELP_ARTICLES`. No table, no admin screen until someone outside development publishes guides.
- **PDFs come from the studio, never from an upload screen.** `recompracrm-studio/productions/guides/`: `build.mjs <set>` prints, `publish.mjs <set>` uploads to the public `files` bucket at `public/guides/<set>/<guide>-<edition>.pdf` (same path forever, overwritten) and prints URL and page count. A new version = publish + bump `atualizadoEm`, which is also the `?v=` that keeps the CDN from serving the old file.
- **Editions follow the program.** A material with `terminologia` serves only organizations whose cashback program uses it (the POI guides in reais vs. pontos); a guide left with no material for the org is not shown. Unknown program = the edition in reais. Pass the terminology from the data the screen already has (the POI hub's summary), never a new query.
- **Three surfaces, quietest first.** `HelpGuidesMenu` is the GUIA button of a screen (toolbar or the VOLTAR row of a detail page), never dismissed; it opens a popover that states format and size before anything opens. `HelpGuideLink` goes in an `EmptyContent` or a confirmation dialog, where the task is about to happen, and disappears with the empty state on its own. `HelpGuideCallout` is only for a decision that is costly to undo (turning on stock tracking); dismissing it is per browser (localStorage), since the GUIA button stays. No tours, beacons, toasts or hover-only "?" icons — the counter tablet has no hover.
- Keep `HelpGuidesMenu` out of `ActionToolbar`: on mobile the toolbar keeps only `Primary`/`Action` children and would drop it.
- A screen offers only the guides for operations the organization has (the POI hub drops "venda com desconto" without `modalidadeDescontosPermitida` and the free-form reward guides without the free-form modality). The screen itself is already gated by capability, so a guide needs no gating of its own.
- PDFs and pages open in a new tab (the browser's PDF viewer beats an embedded one, especially on phones); videos open in a dialog with the player loaded on demand. Every open or download fires `help_guide_opened` with `guide_id`, `material`, `action` and `location`. Read it before adding more callouts.

## Order Questions Conventions

**Location**: `lib/custom-fields/order-fields.ts` (pure, tested by `npm run test:custom-fields`), `lib/custom-fields/order-fields-shared.ts` (the browser-safe part), `lib/custom-fields/sale-values.ts`, `app/shop/[slug]/_components/checkout/OrderFieldsSection.tsx`, `app/dashboard/catalog/store/components/ShopOrderFieldsSection.tsx`.

- **A question about the order is a custom field of `VENDA`**, not an add-on and not a new feature. Where an answer belongs decides the primitive: it describes the item and changes price or stock → add-on; it describes the person and holds until it changes → `CLIENTE` field; it describes this order only ("precisa de descartáveis?", "mensagem do cartão") → `VENDA` field. Never model an order question as an add-on linked to every product: it repeats per item and leaks into the iFood catalog sync.
- **Three parts, three places**, the same split as client fields: definition in `custom_fields` (title, type, options); placement per surface (`shop_settings.configuracoes.camposPedido`: `campoId`, `obrigatorio`, `modalidades`, array order = question order); answer in `sale_custom_field_values`. Requiredness belongs to the placement, never to the field.
- **The answer is a historical fact**: it stores `campoTitulo`/`valorTitulo`/`ordem` as they were, and `campo_id` is `SET NULL`. Screens read the snapshot, never the live definition. (Client values are current state and don't snapshot.)
- **An order question never touches money.** Anything that costs or consumes stock is a product or an add-on.
- Answers are validated in the order route **before** anything is written (`resolveOrderFieldAnswers`): a missing required answer refuses the whole order. Answers to questions that don't apply to the chosen modality are ignored, not refused.
- Narrow surfaces (preparation ticket, board) print one line per answer via `summarizeOrderFieldAnswer`: the native catalog's `resumos` ("SEM DESCARTÁVEIS") when the field is native, otherwise "Pergunta: resposta".
- Native fields carry their `entidade`; offer only the entity's own natives (`listNativeCustomFields`). Managing `VENDA` fields needs `vendas.configurar`, `CLIENTE` fields `clientes.gerenciarBase` (`assertCanManageCustomFieldEntity`).
- Next surfaces reuse the same placement shape (PDV, QR ordering, AI agent orders). Free text per item ("escrever no bolo") is a future `ITEM_VENDA` entity, not a stretch of this one.

## WhatsApp Connection Activation Conventions

**Location**: `lib/whatsapp/meta-connect.ts`, `lib/whatsapp/channel-activation.ts` (both pure, tested), `lib/whatsapp/channel-status.ts`, `lib/whatsapp/connection-test.ts`, `components/WhatsappConnections/`. Design: `docs/onboarding/whatsapp-connection-activation.md`.

- **The Meta callback never renders JSON.** Every exit redirects back to where the flow started, with `whatsapp=conectado|reconectado` or `whatsappErro=<slug>`; `WhatsappConnectResultNotice` reads the params once and strips them. The `state` is verified against an httpOnly cookie. Reconnecting goes through `planWhatsappConnectionUpsert` (match by Meta phone ID, reuse the org's connection) — never insert a second row for a known phone.
- **"Connected" is five steps**, from `resolveWhatsappChannelSteps`: number, display name, payment on Meta, templates, first delivery. Screens read them through `GET /api/whatsapp-connections/channel-status` and render `WhatsappChannelSteps`; don't rebuild the checklist per screen.
- **The store pays Meta directly; we never rebill.** No Meta field proves a payment method, so payment is verified by a charged message: the connection test (`recompracrm_teste_conexao`, UTILITY, on the store's WABA, sent to the user's own WhatsApp, never to the connected number). Delivered → `VERIFICADO`; `131042` on the send call or the status webhook → `PENDENTE`. A user's "já cadastrei" stays "in progress" until a delivery proves it.
- **Extra Meta phone fields are fetched apart from `?fields=status` and never throw** (`refreshWhatsappPhoneMetaState`): a field Meta refuses would fail the health check and email the store to reconnect a working number. The messaging limit is `whatsapp_business_manager_messaging_limit`; `messaging_limit_tier` is deprecated and read only as fallback.
- **QR (internal gateway) is discontinued.** No screen or route creates one; an org that still has one sees a notice on the channel page that disconnects it. Don't bring the option back.
- **The channel has its own page, `/dashboard/channels/whatsapp`** (`app/dashboard/channels/whatsapp/`, capability `whatsappChannel` = `empresa.visualizar`; editing needs `empresa.editar`, AI/deactivate/disconnect `integracoes.gerenciar`). One page, no tabs: empty state with the Meta walkthrough, or the numbers table (more than one) plus the selected number (`?phoneId=`). Settings → WhatsApp only redirects there; links to the channel use `appRoutes.channels.whatsapp()`. The `/dashboard/channels/whatsapp?chat=` redirect to Conversas in `next.config.mjs` is for old links only.
- **The business profile lives on Meta, never copied here.** `GET/PUT /api/whatsapp-connections/business-profile` reads and writes `/{phone-id}/whatsapp_business_profile` through `lib/whatsapp/business-profile.ts` (limits, vertical labels, payload: empty `about` and `UNDEFINED` vertical are omitted). The photo goes through `POST …/business-profile/photo`: the browser crops it to a 640×640 JPEG, the route sends it through Meta's resumable upload (`uploadTemplateMediaToMeta`) and sets `profile_picture_handle`.
- **Coexistence numbers change profile, photo and name in the app, never through the API** (Meta does not support it). The GET reports `coexistencia` (`is_on_biz_app`, via `lib/whatsapp/phone-profile-meta.ts`, never throws); every write route refuses with 409 when it is true, and the page shows the profile read-only with the path in the app.
- **A display-name change has no protocol number; track it by state.** `lib/whatsapp/display-name.ts` (pure, tested) resolves the stage from Meta's `new_display_name`/`new_name_status` first and from `metadados.pedidoNome` (who asked, when, rejection reason, conclusion) only when Meta is silent. Request: `POST /api/whatsapp-connections/display-name` (`new_display_name`). Decision: webhook `phone_number_name_update` (WABA + `display_phone_number`, matched with `isSameWhatsappNumber`; the field must be subscribed in the Meta app dashboard). The approved name only takes effect after `POST …/display-name/registration` re-registers the number with its two-step PIN within 14 days; the PIN is passed through, never stored.
- **A number the store no longer uses is deactivated, not deleted** (`whatsapp_connection_phones.dataDesativacao`, `POST/DELETE /api/whatsapp-connections/phone-deactivation`, Meta numbers only). The row stays so chats keep their number; deleting the connection would drop every number in it. Anything that picks a number to send, check or show as "the channel" filters `isNull(dataDesativacao)` — the health check (no alert e-mails), channel status, readiness, template sync, onboarding. `GET /api/whatsapp-connections` returns only active numbers in `telefones` and the rest in `telefonesDesativados`, which only the Settings page and the hub's filters read. Deactivating is refused while an active campaign uses the number; reconnecting it through Meta reactivates it.
- The hub shows `WhatsappChannelNotice` only when the next step is the store's to take (pending or failed), never while Meta reviews, and only to members with `empresa.editar`; before activation the "Primeiros passos" block takes its place.
- **"Connected" comes from the health check, not `dataExpiracao`.** The callback stores `expires_in`, or a 60-day guess when Meta omits it; a health check newer than that date wins (`lib/whatsapp/meta-access.ts`). Read number state through it everywhere (readiness, channel steps, reconcile).
- Failures, a pending payment and "quero ajuda" are Control events (`lib/control/notices.ts`: `whatsapp_conexao_falhou`, `whatsapp_pagamento_pendente`, `whatsapp_ajuda_pedida`, daily keys); the conversation is Control's.

## Point of Interaction Hub Conventions

**Location**: `app/dashboard/sales/point-of-interaction/`, `components/PointOfInteraction/Hub/`, `app/api/point-of-interaction/hub/{summary,client,history}`, `lib/point-of-interaction/hub-{history,client,access}.ts` (history and client are pure, tested by `npm run test:poi-hub`).

- **Full-width bands, in this order:** actions, Acessos (links with the QR **on demand**, never always-open), Configurar (one shortcut per module stating its current state), Solicitações (the existing card, laid out as one row per request), Consultar cliente, Histórico, Operadores.
- **The point's own rules live in the hub, not in Settings.** "Regras do ponto" opens `components/PointOfInteraction/Rules/PoiRulesSheet.tsx` in place (`?view=rules` opens it from a link; Settings > Integrações only shows the sales-registration state and links here). It edits one draft and saves `poiConfiguracao` whole through `lib/point-of-interaction/rules.ts` (`resolvePoiRules` → `buildPoiConfigurationPayload`): the column is written as a whole jsonb, so per-toggle saves overwrite each other. Choices are `ChoiceTiles` (icon + consequence per option), not switches or checkboxes. The value confirmation (`poiConfirmacaoValorObrigatoria`, its own column) is part of the same draft and saved in the same request (`buildPoiRulesUpdate`). What belongs to another module is shown read-only with a link: the cashback program's accrual/redemption via POI.
- **Who sees what lives in `resolvePoiHubAccess`**, read by the page and by every hub route. A shortcut or band follows its module's capability (`canAccessDashboardCapability`, same as the sidebar); editing operators follows `PUT /api/sellers` (`usuarios.editar`); the summary route never computes a block the member can't see.
- **The POI origin marker is `sales.idExterno` starting with `"POI-"`**, set by `processPointOfInteractionTransaction`. There is no column for it on purpose (decided against a migration); the free-form reward, which has no sale, is a `RESGATE` with no `vendaId`, no `resgateRecompensaId` and a `resgateRecompensaDescricao`.
- **A sale and its accumulation are one event.** The history joins sale, `ACÚMULO`, `RESGATE`s and coupon redemption by `vendaId`; the kind is prize > balance discount > coupon > points only. Points-only sales of the same client on the same day (operation timezone) collapse into a group. The day summary is the whole day's, whatever the filter.
- History filters are `InteractiveFilter`s; the kind filter shows each kind's color and icon from `Hub/event-kinds.tsx`, which reuses the operation colors of `operation-kinds.tsx`. The period is capped at 31 days by the route.
- Quick signup goes through `POST /api/point-of-interaction/new-client` (same identity rule and club balance as the kiosk); "nova transação" for a looked-up client opens `NewTransaction` with `initialClient`.

## POS Barcode Scanning Conventions

**Location**: `lib/pos/barcode-*.ts`, `lib/hooks/use-barcode-scanner.ts`, `lib/hooks/use-pos-barcode-scan.ts`

- Scanners are keyboard wedges: the code arrives as keystrokes a few milliseconds apart, closed by Enter or Tab. The only reliable signal is timing, so `createBarcodeScanDetector` (pure, tested) decides from inter-key intervals. Never key it on focus or on a dedicated "scan here" input — focus is stolen by every click.
- `useBarcodeScanner` listens on `window` in the capture phase, `preventDefault`s the terminator (so Enter never commits the search or clicks a focused button) and strips the scanned text from whatever text field received it. With a dialog open, a scan only counts when the dialog contains the hook's `ownerRef`; otherwise it is refused with a toast, never silently dropped.
- Resolution lives server-side in `GET /api/pos/products/barcode` (`lookupPOSProductsByBarcode`): variant `codigoBarras` → product `codigoBarras` → variant `codigo` → product `codigo`, compared through `barcodeLookupForms` (GTIN normalization plus UPC-A/EAN-13 equivalence). Results come hydrated through `hydratePOSProducts`, so the scan and the grid show the same price and the same add-on rules for the channel.
- Every screen that builds a cart from the grid mounts `usePOSBarcodeScan` and renders `BarcodeMatchPicker` for duplicates. The action mirrors the click: variants or add-ons open the builder (with the matched variant preselected via `initialVariantId`); a plain item goes straight to the cart through `addItemOrIncrement`, so scanning the same item three times is quantity 3, not three lines.
- Duplicate barcodes are a warning (`ProductBarcodeConflictHint`, `GET /api/products/barcode-usage`), not a constraint — the POS resolves them with the picker.

## POS Checkout Scale Conventions

**Location**: `lib/pos/serial-scale-protocol.ts` (pure, tested), `lib/pos/serial-scale-connection.ts`, `lib/hooks/use-serial-scale.ts`, `lib/hooks/use-pos-scale-weighing.ts`

- The checkout scale is read **from the browser through Web Serial**, never through the desktop agent or the server: the agent's 2 s polling and a CRM round trip would add seconds to every weighing. Chrome/Edge desktop only.
- **Brand-generic, not Toledo-only.** The parser accepts both families the Brazilian retail scales speak (reference: ACBr's scale drivers): `STX…ETX/CR` frames (Toledo, Filizola, Digitron, Elgin, the Prix "protocolo A") and text lines with `kg` (Urano, Magna, LucasTec, generic `ST,GS,…kg` indicators). The weight command is a setting: `ENQ`, `W` (Magellan), `P` (Magna) or none (continuous mode). Frames are found by delimiters, never by fixed offsets. A new brand means a new frame test, not a new parser.
- **The scale belongs to the computer, not the organization.** `preferencias.balancaCaixa` is only the org toggle. Pairing (Settings → Módulos → Balança do caixa) picks the port and **detects** the framing, baud rate and command, then stores the profile in localStorage, next to the browser's own port permission. Two checkouts in the same store can have different scales.
- **Nothing shows without a detected scale.** The POS pill appears only on a computer with a paired scale, and the weigh buttons only once that scale has answered since the port opened (`isDetected`). An org with the module on still sees its usual grid on a computer without a scale, on a tablet, or in a browser without Web Serial.
- One connection per tab (`serialScale` singleton): the port is exclusive, and the POS screens share it across navigation. Live weight lives in its own store (`useSerialScaleLiveReading`) so that only the pill re-renders four times per second, not the POS page.
- A weighing is accepted only as the same stable weight twice in a row, read **after** the click. A stale reading never counts, and the pill shows "SEM RESPOSTA" after 2 s without a frame.
- A weighing reaches the cart through the same `onAddDirect` as a scale label (`scaleReading` with `tipoValor: "PESO"`): a new line every time, priced by the system, never summed into an existing line.
- Sold by weight = `unidade` normalized to KG (`isSoldByWeight`; the column is free text). Products with variants are not weighed from the grid.

## Seller Competitions Conventions

**Location**: `lib/seller-competitions/` (calendar, periods, metrics, scoring, visibility, schedule, ranking-access, form, preview are pure, tested by `npm run test:seller-competitions`), `app/api/seller-competitions/`, `app/api/cron/seller-competitions/`, `app/dashboard/management/competitions/`, `app/(external)/seller-ranking/[code]`. Design: `docs/seller-competitions-design.md`.

- **No competition modal.** Creating is the builder (`/competitions/new`, six stages with the seller's screen and the WhatsApp image beside it); editing is the competition's page (`/competitions/[id]`, Cadastro tab, one apply bar per section, each sending its draft over the saved record through `mergeSellerCompetitionSection`). Both render the same fields from `components/SellerCompetitions/Form/`, and validation per section lives in `lib/seller-competitions/form.ts`.
- **Previews run the real math.** `buildSampleStandingRows` scores a sample team with the rules being edited and the view goes through `buildStandingsView` as a seller, so anonymity shows as it will; the image comes from `/api/seller-competitions/ranking-preview`, the same renderer as the send. The WhatsApp preview is the whole message (image, body, footer, button), and its body comes from `buildSellerRankingMessageValues` + `renderSellerRankingMessageBody`, the same values the send passes to Meta. Never draw a fixed mock.

- **Metrics are code, not tables.** `SELLER_COMPETITION_METRICS` is the catalog; a competition stores only the key, points per unit and parameters (`criterios` jsonb). A new metric is a catalog entry plus its aggregate in `metrics-query.ts`. Credit goes to `sales.vendedorId`, never `operadorVendedorId`.
- **The live ranking is never stored.** It is recomputed from sales on every read. Only settlement freezes results (`seller_competition_results`) together with the rules that applied (`periods.regras`). Settlement is never redone; a wrong cash prize is corrected by cancelling its finance transaction.
- **Status is derived** (`resolveCompetitionLifecycle`) from dates plus `dataPublicacao`/`dataCancelamento`. Don't add a status column.
- **One published, non-cancelled competition per org at any instant**, enforced by the `seller_competitions_uma_vigente` exclusion constraint (`btree_gist`). Check overlap for a friendly message, but rely on the constraint (23P01) for the race.
- **Periods are local days** in `OPERATION_TIMEZONE`, `[inicio, fim)` at local midnight, built only by `lib/seller-competitions/calendar.ts`/`periods.ts`. Never `dayjs().startOf("day")`.
- **Anonymity happens on the server.** `buildStandingsView` nulls name, avatar, id and metrics the viewer can't see; screens and the WhatsApp image draw a fixed-size placeholder. Never send hidden data to the client and blur it there. The manager (goal permissions) always sees everything.
- **Ties share the position and each gets its prize; zero points never wins.** A cash prize becomes a payable (`PREMIACAO` entry + pending PIX transaction) only when the org has ERP; otherwise delivery is `dataEntregaPremio`. One source of "delivered" per result.
- **Messages go through the platform number, claim-first.** `seller_competition_notifications` is unique on (period, seller, reference) and the row is inserted before sending, so the cron and "apurar agora" never double-send. The header image only shows points, never money, and is uploaded as media (`id`).
- **The seller's page needs the link code and the operator password.** The code (`RANKING_VENDEDOR` in `lib/links`, one per competition × seller) says who; the operator password, asked once per device, proves it, so a forwarded link opens nothing. The device gets a signed httpOnly cookie per link that embeds a fingerprint of the password (changing it logs every device out). Only a strong password opens it (`isSellerRankingPasswordUsable` → `isWeakOperatorPassword`): not 5 digits, below `01000` (the old invite sequence), repeated digits or a run like `12345` is weak. Every seller is born with a drawn password (`generateOperatorPassword` in `lib/sellers/operator-access/`, used by invite, org creation, manual signup left blank, integration sync and bulk sales); a typed one must be strong and unique in the org. Old weak passwords are replaced **on demand** ("GERAR NOVA SENHA E ENVIAR" in the seller modal, `POST /api/sellers/operator-password`), never in bulk — the password is also what the operator types at the POS, and it identifies them there. Failures are rate-limited **per link** (5/hour), not only per IP, and the attempt is reserved (recorded as a failure) before the password is checked, so a parallel burst can't slip past the count. `GET /api/sellers` never returns `senhaOperador` in lists, and in `byId` only to `usuarios.editar`. The link opens until 30 local days after the competition ends, derived, never stored. Page and unlock route both go through `loadSellerRankingAccessContext`.

---

## Platform Billing (Stripe) Conventions

**Location**: `services/stripe/index.ts`, `lib/subscriptions/`, `app/api/integrations/stripe/`

- **Two Stripe accounts bill the platform, and nothing migrates between them.** `SYNCRONIZA` is the original MEI account; the first subscriptions were born there and keep renewing there. `RECOMPRACRM` is the CNPJ account and takes every new sale. A customer, its prices and its subscription live in one account forever.
- **The row says which account.** `organizations.stripeConta` and `deals.stripeConta` record the account that owns `stripeCustomerId`. Every Stripe call about an existing customer, subscription, checkout session or price uses `getStripeClient(resolveStripeAccount(row.stripeConta))`. There is no exported default client on purpose: a single client is how a legacy subscriber's portal or cancellation would hit the wrong account.
- `resolveStripeAccount(null)` is `SYNCRONIZA`, never the sales account. A null with a customer only exists from before the column (migration 0149 backfilled them). The sales account changes, the customer does not.
- **Only creating a new customer reads the sales account** (`getStripeSalesAccount()`, from `STRIPE_SALES_ACCOUNT`, default `SYNCRONIZA`). Write `stripeConta` in the same update as `stripeCustomerId`. A customer from another account with no chargeable subscription is replaced by a new one in the sales account, and the old one is abandoned. A deal's dedicated price is recreated too, because prices do not cross accounts.
- **No second subscription.** While `hasChargeableStripeSubscription` holds (`active`, `trialing`, `past_due`, `unpaid`), checkout is refused. Plan and payment changes go through the billing portal, in the account where the subscription lives.
- **One checkout builder.** The app's button (`generate-checkout`) and the subscription link both call `createOrganizationSubscriptionCheckout` (`lib/subscriptions/checkout.ts`), which expires the customer's other open sessions before creating one. Never build a subscription checkout session elsewhere.
- **Send the store our link, not Stripe's.** `/assinar/[token]` (`lib/subscriptions/checkout-links.ts`, issued in the admin's ACESSO E COBRANÇA) never expires and stores the selection, never a price. The session is created on the click, never on page load (WhatsApp opens links for previews), and reused while open. What the page offers comes from `resolveSubscriptionCheckoutLinkSituation` (pure, tested): an active, past-due or boleto-pending subscription never gets a checkout, and the billing portal is never opened from the public link.
- **One webhook URL, two senders.** Both accounts deliver to `/api/integrations/stripe/webhook`. `constructStripeWebhookEvent` tries each signing secret, and the one that validates names the account. The handler calls Stripe back with that account's client. Local lookups go by customer ID alone, which is unique across Stripe.
- **Env vars:** unprefixed `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SIGNATURE_SECRET` belong to `SYNCRONIZA`; `STRIPE_RECOMPRACRM_SECRET_KEY` / `STRIPE_RECOMPRACRM_WEBHOOK_SIGNATURE_SECRET` to `RECOMPRACRM`. The `NEXT_PUBLIC_STRIPE_*_PRICE_ID` vars are the **sales account's** prices, so they differ per Vercel environment: Production uses the RecompraCRM prices, while Preview and Development stay on Syncroniza with no `STRIPE_SALES_ACCOUNT`. Changing the sales account means changing its price IDs in the same deploy; they are inlined at build.
- **Invoice lines no longer carry `price`** (API 2025-03-31+). The price ID is in `line.pricing.price_details.price`, and each webhook endpoint renders events in its own API version, so read both shapes. Yearly is detected by the billed period, not `price.recurring`. Price-ID comparisons must include the legacy account's IDs (`SYNCRONIZA_CONSULTORIA_PRICE_ID` in the webhook), or old invoices are misread.
- The `RECOMPRACRM` account is shared with the `recompracrm-chats` app (`chats_*` products, its own portal configuration). This app's portal sessions use the account's **default** configuration; don't make another one default.

### What is sold: base plans + add-ons

**Location**: `config/index.ts` (`AppSubscriptionPlans`, `SUBSCRIPTION_ADDONS`), `lib/subscriptions/entitlements.ts` (pure, tested), `lib/subscriptions/entitlements-sync.ts`, `app/api/organizations/subscription/addons/`. Full reasoning in `docs/dev-planning/pricing-model-redesign-plan.md`.

- **Two base plans and two add-ons, flat, per store, with no usage limits.** `CRM` and `CRM_ERP` are the base plans; `HUB_ATENDIMENTOS` (inbox + AI agent) and `CONSULTORIA` (a service, monthly only) are add-ons. Never reintroduce a tier or a cap on campaigns, customers, users or attendants. The one ceiling is `HUB_AI_MONTHLY_SPEND_LIMIT_USD`, an internal fair-use guard on AI spend that is never shown as a tier.
- **`ESSENCIAL`, `CRESCIMENTO` and `ESCALA` are legacy.** They stay in `AppSubscriptionPlans` because existing organizations and deals carry them, and they keep their price. They are not sold and no route accepts them as input.
- **Capabilities are a function of base plan + add-ons** (`resolveSubscriptionEntitlements`). The trial, the deals and the webhook all go through it; don't copy a capability block by hand.
- **The Stripe subscription is the source of truth.** The checkout and the add-on route only change the subscription; `customer.subscription.created/updated` reads the items and writes `assinaturaPlano`, `assinaturaAdicionais` and `configuracao.recursos`. Nothing about the plan is written before payment.
- **The checkout suggests by use, never by capability.** Every trial unlocks the ERP and the Hub, so `erp.acesso` and the trial's `assinaturaPlano` say nothing about what the store needs. For non-subscribers, `resolvePlanSuggestion` preselects `CRM_ERP` only for ERP segments and the Hub only for stores whose team or AI agent replied to conversations, each with its reason on screen. The user's first change wins.
- **A stored plan is not a paying store.** Trials carry `assinaturaPlano` too. Tell trial from paid by the origin of access (`session…organizacao.assinaturaEmTeste`, from `isTrialSubscriptionAccess`) or by `hasChargeableStripeSubscription`, never by `!!assinaturaPlano`.
- **Only marked subscriptions are synced.** The checkout stamps `metadata.pricingModel = "MODULAR"`. Without the mark the webhook leaves capabilities alone — that is how a legacy subscriber keeps what they have, and why the `CRM` plan can reuse the old `CRESCIMENTO` price ID.
- **Capabilities are rewritten only when plan or add-ons change**, so a manual grant in the admin modal survives renewals and status events.
- **Add-ons are bought in the app, not in the billing portal** (`SubscriptionManagementMenu`). Adding charges the prorated amount now and fails cleanly if the charge fails; removing takes effect now and leaves a credit. The portal's default configuration is shared with `recompracrm-chats` and stays for payment method and cancellation.
- **`HUB_ATENDIMENTOS` is this app's own module**, not the `recompracrm-chats` app. Its Stripe product must not use the `chats_` prefix.
- **Partner commission:** the bonus rule applies to the base plan only; the Hub pays a flat rate (`PLATFORM_PARTNER_ADDON_INVOICE_BPS`); consulting pays nothing. The invoice number that decides the bonus counts only invoices with a base-plan line (`lib/platform-partnerships/commission.ts`).
- **Public prices come from the config** through `app/_content/pricing.ts` (`PRICING`, `PRICE_LABELS`). Don't hardcode a price in page copy.

### Access grants and manual billing

**Location**: `resolveSubscriptionAccess` in `config/index.ts` (tested by `lib/subscriptions/access-grants.test.ts`), `lib/subscriptions/manual-billing.ts`, `app/api/admin/organizations/{subscription-access,manual-payments}/`, admin modal `components/Modals/Organizations/AdminControlOrganizationSubscriptionAccess.tsx`.

- **One access decision.** Session, paywall, Control sync, admin list and the platform tool all go through `resolveOrganizationSubscriptionAccess(row)` with `SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS`. Never decide access from `stripeSubscriptionStatus` or `periodoTesteFim` alone — a cancelled subscription with a courtesy, or a store billed by boleto, is in.
- **Order:** exemption (`assinaturaIsenta`, never expires) → paid (Stripe `active`, Stripe paid period, or manual paid period) → courtesy (`assinaturaCortesiaFim`) → manual billing (15-day grace after the manual paid period, then blocked; before the first payment, the trial) → the Stripe flow. Editing the trial does nothing for a `canceled` subscription; that is what the courtesy is for.
- **Exemption and courtesy require a reason** and record author and date (`assinaturaConcessao*`). They are admin-only fields, kept out of `OrganizationSchema` as a second guard: the store's own `PUT /api/organizations` requires `empresa.editar` and accepts only the fields `OrganizationStoreEditableSchema` picks (identity, address, profile, colors, POI rules); subscription, add-ons, consulting, integration and fiscal columns go through their own routes.
- **Manual billing (`assinaturaCobranca = "MANUAL"`)** refuses the Stripe checkout, ignores a leftover Stripe status, and shows the store a "falar com o suporte" panel instead of the plan picker. Switching to it is refused while a Stripe subscription is still chargeable.
- **`assinaturaManualPagoFim` is derived**, recomputed as `max(periodoFim)` of `organization_manual_payments` in the same transaction as every insert or delete (`recomputeManualPaidPeriodEnd`). It is separate from the Stripe `assinaturaPeriodoPagoFim` so that deleting a wrong payment moves it back. Never write it directly.

---

## Syncroniza Control Lifecycle Sync Conventions

**Location**: `services/control/` (API client), `lib/control/lifecycle.ts` (pure, tested), `lib/control/sync.ts`, `app/api/cron/control-lifecycle/`

- **RecompraCRM decides the state; Control decides the conversation.** Each organization is an opportunity in the Syncroniza Control (`ref:recompracrm:org_<id>`) that advances on the "SUCESSO DO CLIENTE" board as milestones happen here. Activation messages, CS tasks and alerts are Control workflows — don't build a second messaging engine here.
- **Off without `CONTROL_API_KEY`** (server-only; `CONTROL_API_URL` defaults to `https://control.syncroniza.com.br`). Preview and Development stay out of the production CRM.
- **Forward only, hands off manual stages.** The card moves to the furthest milestone reached and never back; a card in a stage that is not a milestone (NPS, follow-up) is never moved. Milestone order and stage names live in `CONTROL_SUCCESS_MILESTONES`; compared case- and space-insensitively.
- **Send only what changed.** `control_lifecycle_syncs` remembers delivered milestones and the custom-field hash; each milestone becomes one event (`eventId` = `<ref>:<chave>`) and one interaction, both idempotent on Control's side.
- **Silent backfill.** The first sync of an organization older than two days records its past milestones as delivered without sending events, so celebration workflows don't fire months late.
- **Trial-ending notice is an event, not a milestone.** `resolveTrialEndingNotice` sends `teste_terminando` once per trial end date, in the last 3 days, unless the Stripe status is paying. It never moves the card, and it is sent even during the silent backfill because it concerns the trial ending now. Control's date trigger does not apply to opportunities, so the date lives here.
- **Custom fields go only if they exist in Control** (`GET /api/v1/custom-fields`); an unknown key would reject the whole PATCH. Create the field in Control with the key used in `lib/control/sync.ts` to turn it on.
- **"Stuck" nudges are events by current state, not stage entries.** A card placed by the backfill, or a store that sells before connecting WhatsApp, never enters the stage a nudge listens to. `resolveStuckNotices` sends `whatsapp_pendente` (onboarding done ≥ 1 day, campaigns prepared, no official WhatsApp and no campaign ever delivered — a delivered campaign proves another working connection) and `vendendo_sem_campanha` (first sale ≥ 5 days, WhatsApp connected, no delivered campaign) once per organization (`aviso:<evento>` in `marcos_enviados`), also during the silent backfill, and only for live accounts (in trial or paying). They never move the card; the Control workflows "Conectar WhatsApp" and "Vendendo sem campanha" listen to them.
- **Episode notices carry the hub's reading.** `resolveEpisodeNotices` sends `onboarding_parado` (org ≥ 1 day old, onboarding not concluded, once), one event per regression episode from `resolveActivation().regressao` (`canal_whatsapp_perdido`, `campanhas_pararam`, `erp_sem_venda`; key `aviso:<evento>:<yyyy-mm-dd the use stopped>`, so recovering and stopping again is a new episode) and `pagante_sem_uso` (paying, not exempt, ≥ 14 days, not activated; once). Every event's `propriedades` carry `segmento`, `ativado` and `proximaAcao` so a workflow can branch by segment without asking the app.
- **NPS is periodic, counted from the last one sent.** The first-month NPS is Control's workflow 9, answering `primeiro_mes_de_uso`; when that event goes out the sync also records `nps_primeiro_mes:<yyyy-mm-dd>`. `resolvePeriodicNpsNotice` sends `nps_periodico` (key `aviso:nps_periodico:<yyyy-mm-dd>`) to a live account past the `primeiro_mes` milestone when the latest of those dates is 90 days old or more, or right away when there is none (a `primeiro_mes` from the silent backfill never got an NPS). Control's workflow 21 sends `rcrm_nps_periodico` with resend allowed (the interval lives here) and workflow 22 opens a CS task on "Precisa melhorar".
- **"Live" includes the trial grace.** `isAccountLive` takes `accessActive` from `resolveOrganizationSubscriptionAccess`: a store in its 15-day grace still gets nudges; a blocked one gets none.
- **The commercial board follows the subscription, conservatively.** `resolveCommercialStanding` maps the access decision to `FECHADO` (paid, exempt, past-due/manual grace, or manual billing), `EM_TESTE` or `EXPIRADO`; `resolveCommercialStageMove` moves "Teste grátis" → "Nutrição" when expired, "Nutrição" → "Teste grátis" when access returns, and never moves a card out of "Fechado" or out of a stage the team chose (Negociação). Control is only asked when the standing changes (`comercial:<SITUACAO>` in `marcosEnviados`), so a card the team drags stays where they put it.
- **Payment never moves the card to "Fechado".** A final stage in Control is reached only through its "nova venda" flow, which records the win (an automation does not close a deal); the API refuses the move. So `FECHADO` sends `assinatura_ativa` instead (`resolveClosedStandingNotice`: once per day the standing is entered, never for exempt stores, not when the card is already in "Fechado"), and the Control workflow asks the team to register the sale. `moveStage` never calls the API for a stage marked `final`, and a 409/412 refusal is an `ESTAGIO_RECUSADO` action, not a failed sync: one refused move must not stop the custom fields and the other events.
- **Retention notices come from the access decision.** `resolveSubscriptionNotices` sends `pagamento_falhando` once per grace episode (`aviso:pagamento_falhando:<start>`: `stripeSubscriptionStatusUltimaAlteracao` for `past_due`, `assinaturaManualPagoFim` for manual billing) and `assinatura_cancelada` when the last standing sent was `FECHADO` and the current one is not (key by day). It reads the previous standing from `marcosEnviados` before the commercial step replaces it, so it never fires on a first sync. The card is never moved out of "Fechado" for it; Control's workflows open the CS task.
- **A deleted organization's card is marked lost**, never left orphan: both deletion paths (`DELETE /api/admin/organizations`, `scripts/delete-organization.ts`) call `markControlOrganizationLostSafely` after the commit. It finds the card by `ref:recompracrm:org_<id>` (the sync row is deleted with the org) and the loss reason by title, `CONTROL_DELETED_ORGANIZATION_LOSS_REASON`, which must exist in Control's catalog. 404/409 are normal; it never throws.
- **Attribution is the first touch, sent as custom fields.** `components/Marketing/AcquisitionCapture.tsx` writes the cookie `recompra_aquisicao` on public pages (`shouldTrackPath`), `POST /api/organizations` stores it in `organizations.aquisicao` (self-serve creation only, never edited, out of `OrganizationSchema`), and the sync sends `aquisicao_canal`, `_origem`, `_midia`, `_campanha`, `_referenciador`, `_pagina_entrada` plus `canalAquisicao` in every event. The channel comes from `resolveAcquisitionChannel` (`lib/acquisition/first-touch.ts`, pure, tested by `npm run test:acquisition`): paid click > partner `ref` > declared `utm_source` > referrer > direct. `fbclid` alone is social, not paid. The first touch wins; only a direct one is replaced.
- **A browser that has signed in is not a lead.** `MarketingTrackingScriptClient` marks it (`recompra_usuario_conhecido` in localStorage) and `captureClientEvent` keeps its `lead` events out of Control, which counts them as leads and feeds them to ad optimization. PostHog still gets them.
- **Simulate before changing the rules.** `syncControlLifecycle({ dryRun: true })` reads the org, the saved state and Control (boards, current stage, fields) exactly like a real sync, sends and persists nothing, and returns `acoes`. `npm run control:dry-run [-- --org=<id> | --all | --json]` runs it over every organization with the production database and `CONTROL_API_KEY`; run it before deploying a change to this module.
- **No WhatsApp from the app about onboarding.** The owner welcome and the founders' notice over the internal QR gateway are gone; welcome, "retomar" and the team notification are Control workflows on `organizacao_criada` / `onboarding_parado`.
- Product hooks (`waitUntil(syncControlLifecycleSafely(orgId))`) run after organization creation (self-serve and admin), onboarding progress/conclusion and the WhatsApp connect callback (after the health check); they never throw. The hourly cron catches time-based milestones (first sale, first delivered campaign, first redemption, first month) and retries failures.

---

## Public Page Conventions

**Location**: `/app/(external)/`

- No authentication required (session is optional, used for conditional rendering)
- Use `layout.tsx` for shared header/footer
- Server components can read params via `params: Promise<{ id: string }>`
- Access-level enforcement happens at the API layer, not the page layer

---

## Component Conventions

- `components/ui/` — shadcn/ui primitives (don't modify unless necessary)
- `components/Inputs/` — Custom input components (TextInput, VideoInput, etc.)
- `components/Layouts/` — Layout utilities (LoadingComponent, ErrorComponent, HeaderApp)
- `components/Utils/` — Utilities (ResponsiveMenu, ResponsiveMenuSection)
- `components/Sidebar/` — Sidebar components (AppSidebar, AdminSidebar)
- `components/Brand/` — Brand assets (BrandLogo)

---

## Brand Logo Conventions

**Never import a logo file directly.** Use `<BrandLogo>` from `components/Brand/BrandLogo.tsx`:

```tsx
<BrandLogo lockup="horizontal" tone="color-on-dark" fill className="object-contain" />
```

Two axes, named after the industry standard (`utils/svgs/logos/{lockup}-{tone}.svg`):

| `lockup`           | What it shows            | Available `tone`s                       |
| ------------------ | ------------------------ | --------------------------------------- |
| `icon`             | bare symbol              | `color-on-dark`, `black`, `white`, `blue` |
| `icon-badge`       | symbol in blue capsule   | `color`                                 |
| `wordmark`         | text only                | `black`, `white`, `blue`                |
| `horizontal`       | symbol + text, side by side | `color-on-dark`, `black`, `white`, `blue` |
| `horizontal-badge` | capsule + text           | `color-on-light`, `color-on-dark`       |
| `stacked`          | symbol above text        | `color-on-dark`, `black`, `white`, `blue` |

Valid `lockup`/`tone` pairs are enforced by the type — `<BrandLogo lockup="icon-badge" tone="black" />` won't compile.

**The trap the naming exists to prevent:** two of the symbol's five bars are white, so every `color-on-dark` variant partially disappears on a light background. On light backgrounds use a `*-badge` lockup (the blue capsule restores contrast) or a monochrome tone.

The `on-dark`/`on-light` qualifier appears exactly when the asset contains an element whose contrast depends on the background. `*-badge` lockups carry their own background, which is why `icon-badge` is plain `color` — it works on any surface. **Never rebuild a badge by wrapping `icon` in a colored `div`; use `icon-badge` so the radius and blue stay consistent.**

For a dynamic `src` (e.g. `org.logoUrl ?? …`), a raw `<img>` in a satori template (needs `.src`), or passing the asset to another component, use `brandLogoSource(lockup, tone)` instead.

Server-side templates in `lib/brand/` use the parallel `BRAND_LOGOS` registry in `lib/brand/assets.ts` — same axes, same files. Keep the two in sync.

PNG exports exist only where a raster is genuinely required; `public/logo.png` is referenced by absolute URL in JSON-LD, so it must keep that path.

---

## Naming Conventions

- **Files**: PascalCase for components, kebab-case for hooks/utils
- **DB columns**: Portuguese, snake_case (`nivel_acesso`, `data_insercao`)
- **Drizzle fields**: Portuguese, camelCase (`nivelAcesso`, `dataInsercao`)
- **API messages**: Portuguese ("Curso criado com sucesso.", "Acesso restrito a administradores.")
- **UI labels**: Portuguese
- **Types**: Prefix with `T` (e.g., `TCommunityCourseEntity`)
- **Enums**: Suffix with `Enum` (e.g., `CommunityCourseStatusEnum`)
- **State hooks**: Prefix with `useInternal` (e.g., `useInternalCommunityCourseState`)

---

## Portuguese vs. English

English is the language of the code. Portuguese is the language of the data and of everything the
user reads. One question decides every case:

> **Does this name travel as data, or does it only exist inside the code?**

If the name shows up in a `SELECT`, in `console.log(response.data)`, or in a form's state object, it
is **Portuguese**. If it only exists in the implementation, it is **English**.

### 1. Data is Portuguese

DB columns, Drizzle fields, Zod entity schemas, entity-shaped values nested in request/response
bodies, and form state.

```typescript
custoTotal: doublePrecision("custo_total"),            // Drizzle
custoTotal: z.number({ ... }).optional().nullable(),   // Zod entity schema
{ data: { producoes: [{ titulo, entradas, saidas }] } } // API payload
```

### 2. Code is English

Function, component, hook, and type **names**; variables, parameters, files, folders.

```typescript
export function getProductPricingMap({ organizationId, items }) { ... }
const pricingMap = await getProductPricingMap({ ... });
let costedQuantity = 0;
export function ValuationChips({ valores }: ValuationChipsProps) { ... }  // valuation-chips.tsx
```

### 3. API envelope keys are code; nested entity fields are data

Top-level and structural keys that organize an API operation are part of the code contract, so
name them in English. A nested object or array validated by an entity schema keeps that schema's
Portuguese fields. Do not make the whole request body Portuguese merely because it carries data.

```typescript
// Correct — English operation envelope, Portuguese fields inside entity-shaped values
const CreateClientInputSchema = z.object({
	orgId: z.string(),
	client: ClientSchema.pick({ nome: true, telefone: true }),
	customFieldAnswers: z.array(CustomFieldValueInputSchema), // [{ campoId, valor }]
	marketingConsent: z.boolean(),
});

// Wrong — structural keys translated as though they were entity fields
const CreateClientInputSchema = z.object({
	cliente: ClientSchema,
	respostasCampos: z.array(CustomFieldValueInputSchema),
	consentimentoMarketing: z.boolean(),
});
```

The same rule applies to response envelopes: `data`, `pagination`, and operation-specific grouping
keys are English; entities inside them retain their Portuguese fields.

### 4. Whatever extends the entity is data too

A computed block that the API attaches to an entity does not open a new namespace — it extends the
entity, and travels beside `titulo`, `entradas`, `saidas`. Name it in Portuguese.

```typescript
// Correct — extends the returned production
valores: resolveProductionValuation({ production, pricingMap });
// { custoTotal, retornoEsperado, margem, margemPercentual, origemValores }

// Wrong — an English island inside a Portuguese payload
valuation: { totalCost, expectedReturn, margin, marginPercentage, valuationOrigin }
```

### 5. Do not translate a field just because it entered a signature

When a parameter, prop, or internal type carries entity fields, it keeps the entity's names. The
**type name** is English; its **fields** follow the data. Translating buys nothing and forces a
mapping layer that exists only to rename things.

```typescript
// Correct — English type name, Portuguese fields; entity rows go straight in
export type TPricedItem = { produtoId: string; produtoVarianteId?: string | null };
const pricingMap = await getProductPricingMap({ organizationId, items: recipe.insumos });

// Wrong — forces a mapper whose only job is renaming
export type TPricedItem = { productId: string; productVariantId?: string | null };
const items = recipe.insumos.map((i) => ({ productId: i.produtoId, productVariantId: i.produtoVarianteId }));
```

A mapper is only justified when it computes something. `toValuationItem` in
`/lib/productions/valuation.ts` earns its place because it collapses `quantidadeReal ??
quantidadePrevista` into a single `quantidade` — it is not a translation.

### Enum values

Enum values travel as data, so they are Portuguese and SCREAMING_CASE, matching the existing
`pgEnum`/`z.enum` sets: `"RASCUNHO"`, `"CONCLUIDA"`, `"MANUAL"`, `"SNAPSHOT" | "PROJECAO" | "CATALOGO"`.

### Reference implementation

`/lib/productions/valuation.ts` plus `/app/api/productions/route.ts` show these rules together:
English functions and type names, Portuguese fields and payload, no renaming mappers.

---

## Git Conventions

- Commit messages: `feat:`, `fix:`, `refactor:` prefixes
- Keep commits focused on a single concern
- Pushes that change only documentation don't deploy. `scripts/vercel-ignore-build.sh` (the `ignoreCommand` in `vercel.json`) skips the Vercel build when everything changed since the last successful deploy is Markdown outside `public/`, or lives under `docs/`, `.claude/`, `.agents/` or `.cursor/`. `public/*.md` is served by the site, so it still builds. It compares against the last deploy (`VERCEL_GIT_PREVIOUS_SHA`), not `HEAD^`, so a docs commit on top of unbuilt code still builds. When in doubt, it builds.
