import { getStorageDriver } from "@/lib/files/drivers";
import type { DBTransaction } from "@/services/drizzle";
import {
	accessCredentials,
	accessEnrollmentChallenges,
	accessEvents,
	accessGrants,
	accessOauthAuthorizationCodes,
	accessPrincipals,
	agentPrinters,
	aiAgentFollowUps,
	authSessions,
	campaignEvents,
	catalogLinks,
	clientCustomFieldValues,
	saleCustomFieldValues,
	clientDuplicateCandidates,
	clientMergeLogs,
	clientSellerReferences,
	controlLifecycleSyncs,
	customFields,
	financialRecurringRules,
	fiscalCreditRates,
	mediaAds,
	organizationOnboardings,
	paymentAttemptEvents,
	paymentAttempts,
	platformPartnerCommissions,
	poiTransactionIdempotencyRequests,
	preparationStationRules,
	preparationStations,
	printJobs,
	productAddOnOptionChannelSettings,
	productChannelSettings,
	salesChannels,
	segmentCadences,
	tabPayments,
	accountingEntries,
	accountingEntryLines,
	accountsCharts,
	actionApprovalRequests,
	aiAgentKnowledge,
	aiAgentOperations,
	aiAgentRuns,
	aiAgentToolCalls,
	aiAgents,
	audienceDestinationMembers,
	audienceDestinations,
	audiences,
	campaignConversions,
	campaignDispatchRecipients,
	campaignDispatches,
	campaignSegmentations,
	campaigns,
	sendCounters,
	cashbackProgramBalances,
	cashbackProgramPrizes,
	cashbackProgramTransactions,
	cashbackPrograms,
	chatMessages,
	chatAssignments,
	chatServices,
	chats,
	clientLocations,
	clientTagReferences,
	clientTags,
	clients,
	couponAudiences,
	couponGrants,
	couponRedemptions,
	couponTargets,
	coupons,
	externalEvents,
	files,
	financialAccounts,
	financialOpenFinanceConnections,
	financialReconciliationMatches,
	financialReconciliationRules,
	financialStatementImports,
	financialStatementTransactions,
	financialTransactions,
	paymentCharges,
	paymentChargeOrders,
	paymentChargeEvents,
	fiscalDocumentEvents,
	fiscalInboundDocuments,
	fiscalInboundSyncStates,
	fiscalOperationProfiles,
	fiscalOutboundDocuments,
	fiscalSeries,
	fiscalTaxGroupRules,
	fiscalTaxGroups,
	goals,
	goalsSellers,
	integrations,
	links,
	integrationImportJobs,
	interactions,
	messageTemplates,
	organizationManualPayments,
	subscriptionCheckoutLinks,
	organizationMembers,
	organizationMembershipInvitations,
	organizations,
	partners,
	platformPartnerReferrals,
	poiTransactionRequests,
	productAddOnOptions,
	productAddOnReferences,
	productAddOns,
	productClientReferences,
	productFiscalProfiles,
	productOptionValues,
	productOptions,
	productStockLots,
	productStockTransactions,
	productVariantOptionValues,
	productVariants,
	productionInputs,
	productionOutputs,
	productionRecipeInputs,
	productionRecipeOutputs,
	productionRecipes,
	productions,
	products,
	purchaseItems,
	purchases,
	saleItemModifiers,
	saleItems,
	sales,
	salesSessionReconciliations,
	salesSessions,
	sellers,
	shopOrderRequests,
	shopSettings,
	supplierProductMappings,
	suppliers,
	uploads,
	utils,
	visualKitItems,
	visualKitPieceFiles,
	visualKitPieces,
	visualKits,
	whatsappConnectionPhones,
	whatsappConnections,
	serviceCards,
	servicePoints,
	serviceSettings,
	tabOrderRequests,
	tabOrders,
	tabs,
	type TFileEntity,
} from "@/services/drizzle/schema";
import { type SQL, and, eq, getTableName, inArray, isNotNull, or, sql } from "drizzle-orm";
import { type PgColumn, type PgTable, QueryBuilder } from "drizzle-orm/pg-core";

// Statuses do Stripe que indicam assinatura "viva" — bloqueiam a exclusão da organização.
export const BLOCKING_STRIPE_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due", "unpaid", "incomplete"];

export function organizationHasBlockingSubscription(stripeSubscriptionStatus: string | null | undefined) {
	return !!stripeSubscriptionStatus && BLOCKING_STRIPE_SUBSCRIPTION_STATUSES.includes(stripeSubscriptionStatus);
}

export type TOrganizationStoredObject = Pick<TFileEntity, "provedor" | "bucket" | "caminho">;

/**
 * Remove do provedor os bytes dos arquivos que `deleteAllOrganizationData` tirou do catálogo.
 * Chamar SÓ depois do commit: com a transação revertida as linhas voltariam apontando para bytes
 * apagados. Best-effort — uma falha deixa um objeto órfão no bucket (varrível), e a exclusão da
 * organização já está feita.
 */
export async function removeOrganizationStoredObjects(
	objects: TOrganizationStoredObject[],
	onProgress?: (progress: { done: number; total: number; failed: number }) => void,
) {
	let failed = 0;
	for (const [index, object] of objects.entries()) {
		try {
			await getStorageDriver(object.provedor).remove({ bucket: object.bucket, caminho: object.caminho });
		} catch (error) {
			failed++;
			console.error("[DELETE ORGANIZATION] Falha ao remover arquivo do armazenamento:", object.bucket, object.caminho, error);
		}
		onProgress?.({ done: index + 1, total: objects.length, failed });
	}
	return { failed };
}

// Monta subqueries sem conexão: o SQL é embutido no comando de quem executa a etapa.
const subquery = new QueryBuilder();

export type TOrganizationDeletionContext = { organizationName: string };

export type TOrganizationDeletionStep = {
	/** Rótulo do grupo, para logs ("Vendas", "Fiscal"...). */
	group: string;
	table: PgTable;
	where: (organizationId: string) => SQL;
	/**
	 * Em vez de apagar, anula estas colunas nas linhas do `where` (um UPDATE só). Serve a linhas
	 * que ficam (histórico de parceria, sessão de usuário) e a ciclos de FK: anular um lado antes
	 * deixa apagar os dois em ordem, sem SET NULL linha a linha.
	 */
	detach?: { columns: PgColumn[]; extraSet?: (context: TOrganizationDeletionContext) => SQL };
};

function byOrganization(group: string, table: PgTable & { organizacaoId: PgColumn }): TOrganizationDeletionStep {
	return { group, table, where: (organizationId) => eq(table.organizacaoId, organizationId) };
}

function audienceIdsOf(organizationId: string) {
	return subquery.select({ id: audiences.id }).from(audiences).where(eq(audiences.organizacaoId, organizationId));
}

function accessPrincipalIdsOf(organizationId: string) {
	return subquery.select({ id: accessPrincipals.id }).from(accessPrincipals).where(eq(accessPrincipals.organizacaoId, organizationId));
}

/**
 * Ordem de exclusão dos dados de uma organização: comandos explícitos e set-based, sempre de filhos
 * para pais. Nenhuma linha deve sair por cascade nem ser anulada por SET NULL de FK: essas ações
 * rodam por linha (um comando por linha apagada na mãe) e já sobrecarregaram o banco. O
 * onDelete das FKs fica só como rede de segurança.
 *
 * Toda tabela com dados da organização entra aqui, depois de todas as que a referenciam.
 * `scripts/delete-organization.ts` confere o plano contra as FKs reais do banco (tabela de fora,
 * filha depois da mãe, FK sem índice) — rode a simulação depois de mexer nesta lista.
 */
export const ORGANIZATION_DELETION_STEPS: TOrganizationDeletionStep[] = [
	// --- Desvínculos (antes de tudo) ---
	// Sessões de login são do usuário: só perdem a organização ativa.
	{
		group: "Desvínculos",
		table: authSessions,
		where: (organizationId) => eq(authSessions.organizacaoAtivaId, organizationId),
		detach: { columns: [authSessions.organizacaoAtivaId] },
	},
	// Parcerias: preservam o histórico de indicação e comissão, com o nome da organização.
	{
		group: "Desvínculos",
		table: platformPartnerReferrals,
		where: (organizationId) => eq(platformPartnerReferrals.organizacaoId, organizationId),
		detach: {
			columns: [platformPartnerReferrals.organizacaoId],
			extraSet: ({ organizationName }) => sql`${sql.identifier(platformPartnerReferrals.organizacaoNomeSnapshot.name)} = ${organizationName}`,
		},
	},
	{
		group: "Desvínculos",
		table: platformPartnerCommissions,
		where: (organizationId) => eq(platformPartnerCommissions.organizacaoId, organizationId),
		detach: { columns: [platformPartnerCommissions.organizacaoId] },
	},
	// Ciclos: lançamento ↔ compra, lançamento ↔ regra de recorrência; e o lançamento aponta para o
	// lote, que sai antes dele.
	{
		group: "Desvínculos",
		table: accountingEntries,
		where: (organizationId) =>
			and(
				eq(accountingEntries.organizacaoId, organizationId),
				or(isNotNull(accountingEntries.loteId), isNotNull(accountingEntries.compraId), isNotNull(accountingEntries.recorrenciaRegraId)),
			) as SQL,
		detach: { columns: [accountingEntries.loteId, accountingEntries.compraId, accountingEntries.recorrenciaRegraId] },
	},
	// Ciclos: transação financeira ↔ tentativa de pagamento, transação financeira ↔ cobrança.
	{
		group: "Desvínculos",
		table: financialTransactions,
		where: (organizationId) =>
			and(
				eq(financialTransactions.organizacaoId, organizationId),
				or(isNotNull(financialTransactions.tentativaPagamentoId), isNotNull(financialTransactions.cobrancaId)),
			) as SQL,
		detach: { columns: [financialTransactions.tentativaPagamentoId, financialTransactions.cobrancaId] },
	},

	// --- Vínculos sem organizacao_id próprio (via subquery no pai) ---
	{
		group: "Vínculos sem organização",
		table: saleItemModifiers,
		where: (organizationId) =>
			inArray(saleItemModifiers.itemVendaId, subquery.select({ id: saleItems.id }).from(saleItems).where(eq(saleItems.organizacaoId, organizationId))),
	},
	{
		group: "Vínculos sem organização",
		table: fiscalDocumentEvents,
		where: (organizationId) =>
			inArray(
				fiscalDocumentEvents.documentoFiscalId,
				subquery
					.select({ id: fiscalOutboundDocuments.id })
					.from(fiscalOutboundDocuments)
					.where(eq(fiscalOutboundDocuments.organizacaoId, organizationId)),
			),
	},
	{
		group: "Vínculos sem organização",
		table: audienceDestinationMembers,
		where: (organizationId) =>
			inArray(
				audienceDestinationMembers.destinoId,
				subquery
					.select({ id: audienceDestinations.id })
					.from(audienceDestinations)
					.where(inArray(audienceDestinations.audienciaId, audienceIdsOf(organizationId))),
			),
	},
	{
		group: "Vínculos sem organização",
		table: audienceDestinations,
		where: (organizationId) => inArray(audienceDestinations.audienciaId, audienceIdsOf(organizationId)),
	},
	{
		group: "Vínculos sem organização",
		table: productAddOnReferences,
		where: (organizationId) =>
			inArray(
				productAddOnReferences.produtoAddOnId,
				subquery.select({ id: productAddOns.id }).from(productAddOns).where(eq(productAddOns.organizacaoId, organizationId)),
			),
	},

	// --- Agentes de IA ---
	// Antes das conversas: `ai_agent_runs` e `ai_agent_follow_ups` referenciam chats e atendimentos.
	byOrganization("Agentes de IA", aiAgentFollowUps),
	byOrganization("Agentes de IA", aiAgentToolCalls),
	byOrganization("Agentes de IA", aiAgentOperations),
	byOrganization("Agentes de IA", aiAgentRuns),
	byOrganization("Agentes de IA", aiAgentKnowledge),
	byOrganization("Agentes de IA", aiAgents),

	// --- Atendimento / conversas ---
	byOrganization("Atendimento", chatMessages),
	byOrganization("Atendimento", chatAssignments),
	byOrganization("Atendimento", chatServices),

	// --- Inbox de eventos externos (webhooks) ---
	// Payloads contêm dados pessoais (telefone, nome, conteúdo de mensagem). Só as linhas
	// carimbadas com a organização saem aqui; as com organizacao_id null (ownership ambíguo)
	// caem na retenção de 30 dias do cron retention-cleanup.
	byOrganization("Eventos externos", externalEvents),

	// --- Marketing / campanhas (vínculos) ---
	byOrganization("Campanhas", campaignConversions),
	byOrganization("Campanhas", campaignSegmentations),
	// Pipeline de disparos: destinatários → disparos → eventos que os geraram; contadores de quota por último.
	byOrganization("Campanhas", campaignDispatchRecipients),
	byOrganization("Campanhas", campaignDispatches),
	byOrganization("Campanhas", campaignEvents),
	byOrganization("Campanhas", sendCounters),

	// --- Cashback (movimentações) ---
	byOrganization("Cashback", cashbackProgramTransactions),
	byOrganization("Cashback", cashbackProgramBalances),

	// --- Cupons (vínculos e usos) ---
	byOrganization("Cupons", couponRedemptions),
	byOrganization("Cupons", couponGrants),
	byOrganization("Cupons", couponTargets),
	byOrganization("Cupons", couponAudiences),

	// --- POI / loja ---
	byOrganization("Ponto de interação e loja", poiTransactionRequests),
	byOrganization("Ponto de interação e loja", poiTransactionIdempotencyRequests),
	byOrganization("Ponto de interação e loja", shopOrderRequests),

	// --- Estoque / produção (movimentos → insumos/saídas → lotes; lotes antes de produções) ---
	byOrganization("Estoque e produção", productStockTransactions),
	byOrganization("Estoque e produção", productionInputs),
	byOrganization("Estoque e produção", productionOutputs),
	byOrganization("Estoque e produção", productStockLots),
	byOrganization("Estoque e produção", productionRecipeInputs),
	byOrganization("Estoque e produção", productionRecipeOutputs),

	// --- Metas / vínculos diversos ---
	byOrganization("Vínculos diversos", goalsSellers),
	byOrganization("Vínculos diversos", supplierProductMappings),
	byOrganization("Vínculos diversos", productFiscalProfiles),
	byOrganization("Vínculos diversos", fiscalTaxGroupRules),
	byOrganization("Vínculos diversos", clientTagReferences),
	byOrganization("Vínculos diversos", clientSellerReferences),
	byOrganization("Vínculos diversos", clientDuplicateCandidates),
	byOrganization("Vínculos diversos", clientMergeLogs),
	byOrganization("Vínculos diversos", clientCustomFieldValues),
	// Respostas do pedido: referenciam vendas e campos; saem antes dos dois.
	byOrganization("Vínculos diversos", saleCustomFieldValues),
	byOrganization("Vínculos diversos", productClientReferences),

	// --- Produções (referenciam vendas/itens; deletar antes das vendas) ---
	byOrganization("Produções", productions),
	byOrganization("Produções", productionRecipes),

	// --- Fiscal (documentos referenciam compras/vendas/lançamentos; deletar antes deles) ---
	byOrganization("Documentos fiscais", fiscalOutboundDocuments),
	byOrganization("Documentos fiscais", fiscalInboundDocuments),
	byOrganization("Documentos fiscais", fiscalInboundSyncStates),

	// --- Compras (itens referenciam produtos; compras referenciam lançamentos/fornecedores) ---
	byOrganization("Compras", purchaseItems),
	byOrganization("Compras", purchases),

	// --- Conciliação bancária (matches → linhas de extrato → importações → conexões/regras) ---
	byOrganization("Conciliação bancária", financialReconciliationMatches),
	byOrganization("Conciliação bancária", financialStatementTransactions),
	byOrganization("Conciliação bancária", financialStatementImports),
	byOrganization("Conciliação bancária", financialOpenFinanceConnections),
	byOrganization("Conciliação bancária", financialReconciliationRules),

	// Cobranças: referenciam a transação que as quitou; eventos e registros antes da cobrança e das
	// integrações (FK restrict).
	byOrganization("Cobranças", paymentChargeEvents),
	byOrganization("Cobranças", paymentChargeOrders),
	byOrganization("Cobranças", paymentCharges),

	// --- Pagamentos (referenciam vendas, contas, sessões de caixa e transações) ---
	byOrganization("Pagamentos", tabPayments),
	byOrganization("Pagamentos", paymentAttemptEvents),
	byOrganization("Pagamentos", paymentAttempts),

	// --- Financeiro (transações → lançamentos → contas → plano de contas) ---
	byOrganization("Financeiro", financialTransactions),
	byOrganization("Financeiro", accountingEntryLines),
	// A regra aponta para o lançamento que a originou.
	byOrganization("Financeiro", financialRecurringRules),
	byOrganization("Financeiro", accountingEntries),

	// --- Vendas (itens antes; vendas referenciam clientes/vendedores/campanhas/sessões) ---
	byOrganization("Vendas", saleItems),
	byOrganization("Vendas", sales),
	// Mesas e comandas: depois das vendas (sales.tab_id) e itens (sale_items.tab_order_id).
	byOrganization("Vendas", tabOrderRequests),
	byOrganization("Vendas", tabOrders),
	byOrganization("Vendas", tabs),
	byOrganization("Vendas", serviceCards),
	byOrganization("Vendas", servicePoints),
	byOrganization("Vendas", serviceSettings),
	byOrganization("Vendas", interactions),
	byOrganization("Vendas", salesSessionReconciliations),
	byOrganization("Vendas", salesSessions),
	byOrganization("Vendas", financialAccounts),
	byOrganization("Vendas", accountsCharts),

	// --- Fiscal (configurações) ---
	byOrganization("Configurações fiscais", fiscalOperationProfiles),
	byOrganization("Configurações fiscais", fiscalSeries),
	byOrganization("Configurações fiscais", fiscalCreditRates),
	byOrganization("Configurações fiscais", fiscalTaxGroups),

	// --- Conversas / campanhas / programas (pais) ---
	byOrganization("Conversas, campanhas e programas", chats),
	byOrganization("Conversas, campanhas e programas", campaigns),
	// Depois das campanhas: campaigns.gatilho_pesquisa_campo_id é RESTRICT.
	byOrganization("Conversas, campanhas e programas", customFields),
	byOrganization("Conversas, campanhas e programas", segmentCadences),
	byOrganization("Conversas, campanhas e programas", cashbackProgramPrizes),
	byOrganization("Conversas, campanhas e programas", cashbackPrograms),
	byOrganization("Conversas, campanhas e programas", coupons),

	// --- Catálogo e canais de venda (antes de integrações, produtos e arquivos) ---
	// catalog_links.integracao_id é RESTRICT; canais pertencem à integração.
	byOrganization("Catálogo e canais de venda", catalogLinks),
	byOrganization("Catálogo e canais de venda", productAddOnOptionChannelSettings),
	byOrganization("Catálogo e canais de venda", productChannelSettings),
	// Kits de comunicação visual apontam para o canal, produtos/variantes e arquivos.
	byOrganization("Catálogo e canais de venda", visualKitPieceFiles),
	byOrganization("Catálogo e canais de venda", visualKitItems),
	byOrganization("Catálogo e canais de venda", visualKitPieces),
	byOrganization("Catálogo e canais de venda", visualKits),
	byOrganization("Catálogo e canais de venda", salesChannels),
	byOrganization("Catálogo e canais de venda", mediaAds),

	// --- Templates / WhatsApp / integrações ---
	byOrganization("Templates, WhatsApp e integrações", messageTemplates),
	{
		group: "Templates, WhatsApp e integrações",
		table: whatsappConnectionPhones,
		where: (organizationId) =>
			inArray(
				whatsappConnectionPhones.conexaoId,
				subquery.select({ id: whatsappConnections.id }).from(whatsappConnections).where(eq(whatsappConnections.organizacaoId, organizationId)),
			),
	},
	byOrganization("Templates, WhatsApp e integrações", whatsappConnections),
	byOrganization("Templates, WhatsApp e integrações", audiences),
	// A FK integracao_id usa RESTRICT: os jobs precisam sair antes das integrações.
	byOrganization("Templates, WhatsApp e integrações", integrationImportJobs),
	byOrganization("Templates, WhatsApp e integrações", integrations),
	byOrganization("Templates, WhatsApp e integrações", actionApprovalRequests),
	byOrganization("Templates, WhatsApp e integrações", links),

	// --- Impressão e dispositivos (agente desktop, estações, credenciais de acesso) ---
	// Depois das tentativas de pagamento (dispositivo_id é RESTRICT) e dos pedidos de aprovação.
	byOrganization("Impressão e dispositivos", printJobs),
	byOrganization("Impressão e dispositivos", agentPrinters),
	byOrganization("Impressão e dispositivos", preparationStationRules),
	byOrganization("Impressão e dispositivos", preparationStations),
	byOrganization("Impressão e dispositivos", accessEvents),
	{
		group: "Impressão e dispositivos",
		table: accessCredentials,
		where: (organizationId) => inArray(accessCredentials.principalId, accessPrincipalIdsOf(organizationId)),
	},
	{
		group: "Impressão e dispositivos",
		table: accessGrants,
		where: (organizationId) => inArray(accessGrants.principalId, accessPrincipalIdsOf(organizationId)),
	},
	byOrganization("Impressão e dispositivos", accessEnrollmentChallenges),
	byOrganization("Impressão e dispositivos", accessOauthAuthorizationCodes),
	byOrganization("Impressão e dispositivos", accessPrincipals),

	// --- Clientes / parceiros / metas ---
	byOrganization("Clientes, parceiros e metas", clientLocations),
	byOrganization("Clientes, parceiros e metas", clientTags),
	byOrganization("Clientes, parceiros e metas", partners),
	byOrganization("Clientes, parceiros e metas", clients),
	byOrganization("Clientes, parceiros e metas", goals),

	// --- Arquivos (uploads referenciam files; os bytes saem do provedor após o commit) ---
	byOrganization("Arquivos", uploads),
	byOrganization("Arquivos", files),

	// --- Produtos (variantes/opções/complementos antes dos produtos) ---
	byOrganization("Produtos", productVariantOptionValues),
	byOrganization("Produtos", productOptionValues),
	byOrganization("Produtos", productOptions),
	byOrganization("Produtos", productAddOnOptions),
	byOrganization("Produtos", productAddOns),
	byOrganization("Produtos", productVariants),
	byOrganization("Produtos", products),

	// --- Pessoas / base da organização ---
	byOrganization("Pessoas e base da organização", organizationMembershipInvitations),
	byOrganization("Pessoas e base da organização", organizationMembers),
	byOrganization("Pessoas e base da organização", sellers),
	byOrganization("Pessoas e base da organização", suppliers),
	byOrganization("Pessoas e base da organização", shopSettings),
	byOrganization("Pessoas e base da organização", utils),
	byOrganization("Pessoas e base da organização", organizationManualPayments),
	byOrganization("Pessoas e base da organização", subscriptionCheckoutLinks),
	byOrganization("Pessoas e base da organização", organizationOnboardings),
	byOrganization("Pessoas e base da organização", controlLifecycleSyncs),

	// --- Organização (por último; o cascade das FKs cobre só o que faltar nesta lista) ---
	{ group: "Organização", table: organizations, where: (organizationId) => eq(organizations.id, organizationId) },
];

export type TOrganizationDeletionAction = "DELETE" | "DETACH";

export type TOrganizationDeletionStepResult = {
	/** Posição da etapa, a partir de 1. */
	index: number;
	total: number;
	group: string;
	tableName: string;
	action: TOrganizationDeletionAction;
	/** Linhas apagadas (DELETE) ou desvinculadas (DETACH). */
	affected: number;
	durationMs: number;
};

function buildDetachSet(detach: NonNullable<TOrganizationDeletionStep["detach"]>, context: TOrganizationDeletionContext) {
	const assignments = detach.columns.map((column) => sql`${sql.identifier(column.name)} = null`);
	if (detach.extraSet) assignments.push(detach.extraSet(context));
	return sql.join(assignments, sql`, `);
}

/**
 * Exclui todos os dados de uma organização percorrendo `ORGANIZATION_DELETION_STEPS` na mesma
 * transação. `onStepStart`/`onStepDone` recebem cada etapa, para quem quiser relatar progresso.
 */
export async function deleteAllOrganizationData({
	trx,
	organizationId,
	organizationName,
	onStepStart,
	onStepDone,
}: {
	trx: DBTransaction;
	organizationId: string;
	organizationName: string;
	onStepStart?: (step: { index: number; total: number; group: string; tableName: string; action: TOrganizationDeletionAction }) => void;
	onStepDone?: (result: TOrganizationDeletionStepResult) => void;
}): Promise<{ storedObjects: TOrganizationStoredObject[] }> {
	let storedObjects: TOrganizationStoredObject[] = [];
	const total = ORGANIZATION_DELETION_STEPS.length;
	for (const [position, step] of ORGANIZATION_DELETION_STEPS.entries()) {
		const index = position + 1;
		const tableName = getTableName(step.table);
		const action: TOrganizationDeletionAction = step.detach ? "DETACH" : "DELETE";
		onStepStart?.({ index, total, group: step.group, tableName, action });
		const startedAt = performance.now();
		const where = step.where(organizationId);

		let affected: number;
		if (step.detach) {
			const result = await trx.execute(sql`update ${step.table} set ${buildDetachSet(step.detach, { organizationName })} where ${where}`);
			affected = result.count;
		} else {
			// Os bytes saem do provedor só depois do commit; aqui guardamos onde estão.
			if (step.table === files) {
				storedObjects = await trx.select({ provedor: files.provedor, bucket: files.bucket, caminho: files.caminho }).from(files).where(where);
			}
			const result = await trx.delete(step.table).where(where);
			affected = result.count;
		}
		onStepDone?.({ index, total, group: step.group, tableName, action, affected, durationMs: performance.now() - startedAt });
	}

	return { storedObjects };
}
