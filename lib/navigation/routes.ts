/**
 * Canonical dashboard route builders.
 *
 * Keep dashboard URLs in one place so route moves do not turn into a repository-wide string
 * replacement exercise. These helpers deliberately return paths only, making them safe for both
 * server and client components.
 */
export const appRoutes = {
	dashboard: () => "/dashboard",
	sales: {
		root: () => "/dashboard/sales",
		results: () => "/dashboard/sales/results",
		orders: () => "/dashboard/sales/orders",
		new: () => "/dashboard/sales/new",
		import: () => "/dashboard/sales/import",
		details: (saleId: string) => `/dashboard/sales/${saleId}`,
		edit: (saleId: string) => `/dashboard/sales/edit/${saleId}`,
		checkout: (saleId: string) => `/dashboard/sales/checkout/${saleId}`,
		cashSessions: () => "/dashboard/sales/cash-sessions",
		serviceAccounts: () => "/dashboard/sales/service-accounts",
		pointOfInteraction: () => "/dashboard/sales/point-of-interaction",
		/** O hub do ponto com o painel "Regras do ponto" já aberto. */
		pointOfInteractionRules: () => "/dashboard/sales/point-of-interaction?view=rules",
	},
	operations: {
		preparation: () => "/dashboard/operations/preparation",
	},
	approvals: () => "/dashboard/approvals",
	agentApprovals: () => "/dashboard/agent-approvals",
	purchases: () => "/dashboard/purchases",
	newPurchase: () => "/dashboard/purchases/new",
	newPurchaseFromInbound: (inboundId: string) => `/dashboard/purchases/new?inboundId=${encodeURIComponent(inboundId)}`,
	purchase: (purchaseId: string) => `/dashboard/purchases/${purchaseId}`,
	production: () => "/dashboard/production",
	productions: {
		history: () => "/dashboard/production",
		/** Construtor de produção; com `recipeId`, abre já com a receita escolhida ("PRODUZIR" no card). */
		new: (recipeId?: string | null) => (recipeId ? `/dashboard/production/new?recipeId=${encodeURIComponent(recipeId)}` : "/dashboard/production/new"),
		detail: (productionId: string) => `/dashboard/production/${productionId}`,
		recipes: () => "/dashboard/production/recipes",
		stats: () => "/dashboard/production/stats",
	},
	inventory: {
		root: () => "/dashboard/inventory",
		movements: () => "/dashboard/inventory/movements",
		/** Fluxo de movimentação manual; com `productId` (e `productVariantId`), abre com o item escolhido. */
		newMovement: ({
			direction,
			productId,
			productVariantId,
		}: {
			direction: "inbound" | "outbound";
			productId?: string | null;
			productVariantId?: string | null;
		}) => {
			const params = new URLSearchParams({ direction });
			if (productId) params.set("productId", productId);
			if (productVariantId) params.set("productVariantId", productVariantId);
			return `/dashboard/inventory/movements/new?${params.toString()}`;
		},
		recount: () => "/dashboard/inventory/recount",
		lots: () => "/dashboard/inventory/lots",
		reports: () => "/dashboard/inventory/reports",
		lot: (lotId: string) => `/dashboard/inventory/lots/${lotId}`,
		lotLabelsPreview: () => "/dashboard/inventory/lots/labels/preview",
	},
	finance: {
		root: () => "/dashboard/finance",
		entries: () => "/dashboard/finance/entries",
		/** Abre a listagem já com o menu de edição do lançamento aberto (query state via nuqs). */
		entry: (entryId: string) => `/dashboard/finance/entries?entryId=${encodeURIComponent(entryId)}`,
		transactions: () => "/dashboard/finance/transactions",
		/** Abre a listagem com a edição da movimentação financeira indicada. */
		transaction: (transactionId: string) => `/dashboard/finance/transactions?transactionId=${encodeURIComponent(transactionId)}`,
		accounts: () => "/dashboard/finance/accounts",
		/** Fiados: acompanhamento e recebimento das vendas a prazo, agregadas por cliente. */
		storeCredit: () => "/dashboard/finance/store-credit",
		creditCards: () => "/dashboard/finance/credit-cards",
		reconciliation: () => "/dashboard/finance/reconciliation",
		reports: {
			root: () => "/dashboard/finance/reports",
			incomeStatement: () => "/dashboard/finance/reports/income-statement",
			cashFlow: () => "/dashboard/finance/reports/cash-flow",
			receivablesPayables: () => "/dashboard/finance/reports/receivables-payables",
		},
	},
	fiscal: {
		root: () => "/dashboard/fiscal",
		/** Página do documento fiscal: identificação, venda vinculada, tributos, payload e histórico. */
		document: (documentId: string) => `/dashboard/fiscal/documents/${encodeURIComponent(documentId)}`,
		/** Aba de pendências: trabalho fiscal agrupado por causa, prazos expirando e produtos sem perfil. */
		pending: () => "/dashboard/fiscal?view=pending",
		/** Aba de configuração; `section` rola até o bloco (empresa, series, operation-profiles, tax-groups, certificate). */
		configuration: (section?: "company" | "series" | "operation-profiles" | "tax-groups" | "certificate") =>
			section ? `/dashboard/fiscal?view=configuration&section=${section}` : "/dashboard/fiscal?view=configuration",
	},
	catalog: {
		products: () => "/dashboard/catalog/products",
		product: (productId: string) => `/dashboard/catalog/products/${productId}`,
		store: () => "/dashboard/catalog/store",
	},
	customers: {
		root: () => "/dashboard/customers",
		details: (customerId: string) => `/dashboard/customers/${customerId}`,
		import: () => "/dashboard/customers/import",
		portfolios: () => "/dashboard/customers/portfolios",
		segments: () => "/dashboard/customers/segments",
	},
	growth: {
		campaigns: () => "/dashboard/growth/campaigns",
		newCampaign: () => "/dashboard/growth/campaigns/new",
		campaign: (campaignId: string) => `/dashboard/growth/campaigns/${campaignId}`,
		audiences: () => "/dashboard/growth/audiences",
		cashback: () => "/dashboard/growth/cashback",
		coupons: () => "/dashboard/growth/coupons",
		coupon: (couponId: string) => `/dashboard/growth/coupons/${couponId}`,
		newCoupon: () => "/dashboard/growth/coupons/new",
	},
	management: {
		goals: () => "/dashboard/management/goals",
		competitions: () => "/dashboard/management/competitions",
		competition: (competitionId: string) => `/dashboard/management/competitions/${competitionId}`,
		newCompetition: () => "/dashboard/management/competitions/new",
		sellers: () => "/dashboard/management/sellers",
		seller: (sellerId: string) => `/dashboard/management/sellers/${sellerId}`,
		partners: () => "/dashboard/management/partners",
	},
	conversations: {
		inbox: () => "/dashboard/conversations",
		/** Abre a caixa de entrada já na conversa indicada (ex.: clique num card do quadro). */
		chat: (chatId: string) => `/dashboard/conversations?chat=${encodeURIComponent(chatId)}`,
		board: () => "/dashboard/conversations/board",
		stats: () => "/dashboard/conversations/stats",
	},
	channels: {
		whatsapp: () => "/dashboard/channels/whatsapp",
		aiAgent: () => "/dashboard/channels/ai-agent",
		paidMedia: () => "/dashboard/channels/paid-media",
		visualKits: () => "/dashboard/channels/visual-kits",
		newVisualKit: () => "/dashboard/channels/visual-kits/new",
		visualKit: (kitId: string) => `/dashboard/channels/visual-kits/${kitId}`,
	},
	integrations: () => "/dashboard/integrations",
	settings: () => "/dashboard/settings",
} as const;
