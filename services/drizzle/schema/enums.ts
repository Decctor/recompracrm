import { pgEnum } from "drizzle-orm/pg-core";
export const importJobStateEnum = pgEnum("import_job_state", [
	"AGUARDANDO",
	"EM_ANDAMENTO",
	"PAUSADO_LIMITE",
	"AGUARDANDO_RECONEXAO",
	"CONCLUIDO",
	"CONCLUIDO_COM_LACUNAS",
	"FALHOU",
	"CANCELADO",
]);
export const importJobTypeEnum = pgEnum("import_job_type", ["HISTORICO"]);

export const campaignTriggerTypeEnum = pgEnum("campaign_trigger_type", [
	"NOVA-COMPRA",
	"PRIMEIRA-COMPRA",
	"PERMANÊNCIA-SEGMENTAÇÃO",
	"ENTRADA-SEGMENTAÇÃO",
	"CASHBACK-ACUMULADO",
	"CASHBACK-EXPIRANDO",
	"ANIVERSARIO_CLIENTE",
	"QUANTIDADE-TOTAL-COMPRAS",
	"VALOR-TOTAL-COMPRAS",
	"RECORRENTE",
	"PIOR-DIA-VENDAS",
	"USO-UNICO",
	"PROMOCAO-PRODUTOS",
	"PESQUISA",
]);

export const campaignExecutionDelayDirectionEnum = pgEnum("campaign_execution_delay_direction", ["ANTES", "DEPOIS"]);

export const recurrenceFrequencyEnum = pgEnum("recurrence_frequency", ["DIARIO", "SEMANAL", "MENSAL"]);

export const timeDurationUnitsEnum = pgEnum("time_duration_units", ["MINUTOS", "HORAS", "DIAS", "SEMANAS", "MESES", "ANOS"]);

export const interactionTypeEnum = pgEnum("interaction_type", ["ENVIO-MENSAGEM", "ENVIO-EMAIL", "LIGAÇÃO", "ATENDIMENTO"]);

// Interações como primitivo de relacionamento (docs/seller-routine-hub-design.md).
// `interactionTypeEnum` acima segue como legado da máquina de entrega de campanhas;
// código novo classifica por canal + direção + iniciador.
export const interactionChannelEnum = pgEnum("interaction_channel", ["WHATSAPP", "EMAIL", "LIGACAO", "PRESENCIAL", "VISITA", "SMS", "OUTRO"]);
export const interactionDirectionEnum = pgEnum("interaction_direction", ["SAIDA", "ENTRADA"]);
export const interactionInitiatorEnum = pgEnum("interaction_initiator", ["AUTOMACAO", "USUARIO", "AGENTE_IA", "CLIENTE"]);
// Ciclo de vida de interações manuais/planejadas — statusEnvio segue sendo exclusivamente entrega.
export const interactionLifecycleStatusEnum = pgEnum("interaction_lifecycle_status", ["PLANEJADA", "REALIZADA", "CANCELADA"]);
export const interactionsCronJobTimeBlocksEnum = pgEnum("interactions_cron_time_blocks", [
	"00:00",
	"01:00",
	"02:00",
	"03:00",
	"04:00",
	"05:00",
	"06:00",
	"07:00",
	"08:00",
	"09:00",
	"10:00",
	"11:00",
	"12:00",
	"13:00",
	"14:00",
	"15:00",
	"16:00",
	"17:00",
	"18:00",
	"19:00",
	"20:00",
	"21:00",
	"22:00",
	"23:00",
]);

export const messageTemplateStatusEnum = pgEnum("message_template_status", ["RASCUNHO", "ATIVO", "ARQUIVADO"]);

export const messageTemplateCategoryEnum = pgEnum("message_template_category", ["AUTENTICAÇÃO", "MARKETING", "UTILIDADE"]);

export const cashbackProgramAccumulationTypeEnum = pgEnum("cashback_program_accumulation_type", ["FIXO", "PERCENTUAL"]);

export const cashbackProgramTerminologyEnum = pgEnum("cashback_program_terminology", ["DINHEIRO", "PONTOS"]);

export const cashbackProgramRedemptionLimitTypeEnum = pgEnum("cashback_program_redemption_limit_type", ["FIXO", "PERCENTUAL"]);

export const cashbackProgramTransactionTypeEnum = pgEnum("cashback_program_transaction_type", ["ACÚMULO", "RESGATE", "EXPIRAÇÃO", "CANCELAMENTO"]);

export const cashbackProgramTransactionStatusEnum = pgEnum("cashback_program_transaction_status", ["ATIVO", "CONSUMIDO", "EXPIRADO"]);

export const organizationIntegrationTypeEnum = pgEnum("organization_integration_type", [
	"ONLINE-SOFTWARE",
	"CARDAPIO-WEB",
	"NUVEM-SHOP",
	"IFOOD",
	"BLING",
]);

// Fundação de integrations. Inclui marketing/parceiros (Meta Ads, CAPI…) e as fontes de dados
// ERP/marketplace migradas de organizationIntegrationTypeEnum (grafia hifenizada legada mantida
// de propósito — os valores viajam como dado no discriminante `tipo` dos jsonb de config; ver
// docs/dev-planning/data-source-integrations-migration-plan.md D1).
export const integrationTypeEnum = pgEnum("integration_type", [
	"META_ADS",
	"META_CAPI",
	"TRACKING",
	// Fontes de dados (migradas de organizationIntegrationTypeEnum):
	"ONLINE-SOFTWARE",
	"CARDAPIO-WEB",
	"NUVEM-SHOP",
	"IFOOD",
	"BLING",
	"ERP-FLEX",
	"SQL-VIEWS",
	"PHIBO",
	"PAGARME",
	"BRADESCO_COBRANCA",
	"ASAAS",
	"STRIPE_CONNECT",
]);
export const integrationStatusEnum = pgEnum("integration_status", ["CONECTADO", "EXPIRADO", "ERRO"]);

// Catálogo de anúncios das contas de mídia paga (`media_ads`). Google Ads cabe depois como novo valor.
export const mediaAdPlatformEnum = pgEnum("media_ad_platform", ["META"]);
export const mediaAdMediaTypeEnum = pgEnum("media_ad_media_type", ["IMAGEM", "VIDEO", "CARROSSEL", "DESCONHECIDO"]);

// Audiences (públicos) — status de sincronização de um destino (ex.: Custom Audience na Meta).
export const audienceDestinationStatusEnum = pgEnum("audience_destination_status", ["PENDENTE", "SINCRONIZADO", "ERRO"]);

export const chatMessageContentTypeEnum = pgEnum("chat_message_content_type", [
	"TEXTO",
	"IMAGEM",
	"VIDEO",
	"AUDIO",
	"DOCUMENTO",
	"FIGURINHA",
	"LOCALIZACAO",
]);

export const chatMessageAuthorTypeEnum = pgEnum("chat_message_author_type", ["CLIENTE", "USUÁRIO", "AI", "BUSINESS-APP"]);

// Status de entrega unificado. Substitui o par chat_message_status + chat_message_whatsapp_status.
// Coluna nova (status_entrega) em vez de swap sobre `status`: o código antigo continua escrevendo
// os enums legados até a 0053, e um swap exigiria dois deploys. Ver docs/dev-planning/chat-attendance-redesign-plan.md §6.1.
export const chatMessageDeliveryStatusEnum = pgEnum("chat_message_delivery_status", [
	"PENDENTE",
	"ENVIADA",
	"ENTREGUE",
	"LIDA",
	"FALHA",
	"CANCELADA",
]);

// TODO 0053: remover junto com o DROP TYPE dos enums legados de chat.
export const chatStatusEnum = pgEnum("chat_status", ["ABERTA", "FECHADA"]);
export const chatServiceStatusEnum = pgEnum("chat_service_status", ["PENDENTE", "EM_ANDAMENTO", "CONCLUIDO"]);
export const chatServiceResponsibleTypeEnum = pgEnum("chat_service_responsible_type", ["USUÁRIO", "AI", "BUSINESS-APP", "CLIENTE"]);
export const chatMessageStatusEnum = pgEnum("chat_message_status", ["CANCELADO", "ENVIADO", "RECEBIDO", "LIDO"]);
export const chatMessageWhatsappStatusEnum = pgEnum("chat_message_whatsapp_status", ["PENDENTE", "ENVIADO", "ENTREGUE", "LIDO", "FALHOU"]);

export const conversionTypeEnum = pgEnum("conversion_type", ["AQUISICAO", "REATIVACAO", "ACELERACAO", "REGULAR", "ATRASADA"]);

export const whatsappConnectionTypeEnum = pgEnum("whatsapp_connection_type", ["META_CLOUD_API", "INTERNAL_GATEWAY"]);

export const communityCourseAccessLevelEnum = pgEnum("community_course_access_level", ["PUBLICO", "AUTENTICADO", "ASSINATURA"]);

export const communityCourseStatusEnum = pgEnum("community_course_status", ["RASCUNHO", "PUBLICADO", "ARQUIVADO"]);

export const communityLessonContentTypeEnum = pgEnum("community_lesson_content_type", ["VIDEO", "TEXTO", "VIDEO_TEXTO"]);

export const communityMuxAssetStatusEnum = pgEnum("community_mux_asset_status", ["AGUARDANDO", "PROCESSANDO", "PRONTO", "ERRO"]);

export const communityAssetTypeEnum = pgEnum("community_asset_type", ["VIDEO", "IMAGE", "DOCUMENT", "AUDIO", "TEXT"]);

export const communityAssetPipelineStatusEnum = pgEnum("community_asset_pipeline_status", [
	"PENDENTE",
	"EXTRAINDO",
	"EM_REVISAO",
	"AGUARDANDO_AJUSTE",
	"ANALISANDO",
	"DERIVANDO",
	"CONCLUIDO",
	"REJEITADO",
	"ERRO",
]);

export const communityAssetReviewVerdictEnum = pgEnum("community_asset_review_verdict", ["APROVADO", "NECESSITA_AJUSTE", "REJEITADO"]);

export const communityAssetDerivationStatusEnum = pgEnum("community_asset_derivation_status", [
	"SUGERIDO",
	"APROVADO",
	"GERANDO",
	"GERADO",
	"DESCARTADO",
]);

export const communityAssetDerivationTypeEnum = pgEnum("community_asset_derivation_type", [
	"POST_INSTAGRAM",
	"POST_TWITTER",
	"POST_LINKEDIN",
	"VIDEO_CURTO",
	"ARTIGO_BLOG",
	"EBOOK",
	"PLAYBOOK",
	"NEWSLETTER",
	"CARROSSEL",
	"THUMBNAIL",
	"TRANSCRICAO",
]);

export const communityMaterialTypeEnum = pgEnum("community_material_type", [
	"EBOOK",
	"PLAYBOOK",
	"PLANILHA",
	"TEMPLATE",
	"GUIA",
	"CHECKLIST",
	"INFOGRAFICO",
	"DOCUMENTO",
]);

export const communityTutorialNivelEnum = pgEnum("community_tutorial_nivel", ["INICIANTE", "INTERMEDIARIO", "AVANCADO"]);

export const communityContentStatusEnum = pgEnum("community_content_status", ["RASCUNHO", "PUBLICADO", "ARQUIVADO"]);

// ============================================================================
// FINANCIAL / ERP
// ============================================================================

export const financialAccountTypeEnum = pgEnum("financial_account_type", [
	"CAIXA",
	"BANCO",
	"CARTEIRA_DIGITAL",
	"CARTAO_CREDITO",
	"INVESTIMENTO",
	"OUTRO",
]);

export const bankAccountTypeEnum = pgEnum("bank_account_type", ["CORRENTE", "POUPANCA", "PAGAMENTO"]);

export const financialTransactionTypeEnum = pgEnum("financial_transaction_type", ["ENTRADA", "SAIDA"]);

// Como uma transação financeira foi efetivada (financial_transactions.efetivacao_origem):
// IMEDIATA nasceu paga; MANUAL um usuário confirmou depois; INTEGRACAO um provedor externo
// confirmou (terminal, canais); CONCILIACAO veio do extrato; SISTEMA rotina interna ou script.
export const financialTransactionSettlementOriginEnum = pgEnum("financial_transaction_settlement_origin", [
	"IMEDIATA",
	"MANUAL",
	"INTEGRACAO",
	"CONCILIACAO",
	"SISTEMA",
]);

export const accountingEntryOriginTypeEnum = pgEnum("accounting_entry_origin_type", [
	"VENDA",
	"COMPRA",
	"MANUAL",
	"ESTORNO",
	"TRANSFERENCIA",
	"CONCILIACAO",
	"PERDA_ESTOQUE",
	"RECORRENCIA",
	"PAGAMENTO_CARTAO",
	// Prêmio em dinheiro de competição de vendedores, com ERP (docs/seller-competitions-design.md §8).
	"PREMIACAO",
]);

export const accountingEntryLineNatureEnum = pgEnum("accounting_entry_line_nature", ["DEBITO", "CREDITO"]);

// ============================================================================
// CONCILIAÇÃO BANCÁRIA (docs/bank-reconciliation-design.md)
// ============================================================================

export const financialStatementOriginEnum = pgEnum("financial_statement_origin", ["ARQUIVO", "OPEN_FINANCE"]);

export const financialStatementImportStatusEnum = pgEnum("financial_statement_import_status", ["PROCESSANDO", "PROCESSADO", "ERRO"]);

export const financialStatementTransactionStatusEnum = pgEnum("financial_statement_transaction_status", ["PENDENTE", "CONCILIADA", "IGNORADA"]);

export const financialReconciliationMatchTypeEnum = pgEnum("financial_reconciliation_match_type", ["AUTOMATICO", "HEURISTICO", "IA", "MANUAL"]);

export const financialReconciliationMatchStatusEnum = pgEnum("financial_reconciliation_match_status", ["SUGERIDO", "CONFIRMADO", "REJEITADO"]);

export const financialReconciliationActionEnum = pgEnum("financial_reconciliation_action", ["VINCULADO", "EFETIVADO", "LANCAMENTO_CRIADO"]);

// Conexões OpenFinance: o `provedor` NÃO é pgEnum de propósito (varchar + z.enum no app),
// para que novos agregadores não custem migração de enum no Postgres.
export const financialOpenFinanceConnectionStatusEnum = pgEnum("financial_openfinance_connection_status", [
	"CONECTADO",
	"EXPIRADO",
	"ERRO",
	"DESATIVADO",
]);

export const fiscalDocumentTypeEnum = pgEnum("fiscal_document_type", ["NFCE", "NFE", "NFSE"]);

export const fiscalDocumentStatusEnum = pgEnum("fiscal_document_status", ["PENDENTE", "AUTORIZADA", "CANCELADA", "INUTILIZADA"]);

export const fiscalDocumentEnvironmentEnum = pgEnum("fiscal_document_environment", ["HOMOLOGACAO", "PRODUCAO"]);

export const fiscalDocumentLifecycleStatusEnum = pgEnum("fiscal_document_lifecycle_status", [
	"RASCUNHO",
	"PRONTO_PARA_ENVIO",
	"EM_PROCESSAMENTO",
	"AUTORIZADO",
	"REJEITADO",
	"CANCELAMENTO_PENDENTE",
	"CANCELADO",
	"INUTILIZADO",
	"ERRO",
]);

export const fiscalDocumentEventTypeEnum = pgEnum("fiscal_document_event_type", [
	"CRIADO",
	"ENVIO_SOLICITADO",
	"PROCESSAMENTO_INICIADO",
	"AUTORIZADO",
	"REJEITADO",
	"SINCRONIZADO",
	"CANCELAMENTO_SOLICITADO",
	"CANCELADO",
	"CARTA_CORRECAO",
	"INUTILIZACAO",
	"CLASSIFICACAO_PRESENCA_EXCEPCIONAL",
	"ERRO",
]);

export const fiscalOperationConsumerPresenceEnum = pgEnum("fiscal_operation_consumer_presence", [
	"NAO_SE_APLICA",
	"OPERACAO_PRESENCIAL",
	"INTERNET",
	"TELEATENDIMENTO",
	"ENTREGA_DOMICILIO",
]);

export const fiscalOperationFinalityEnum = pgEnum("fiscal_operation_finality", ["NORMAL", "COMPLEMENTAR", "AJUSTE", "DEVOLUCAO"]);

export const fiscalProductOriginEnum = pgEnum("fiscal_product_origin", [
	"NACIONAL",
	"ESTRANGEIRA_IMPORTACAO_DIRETA",
	"ESTRANGEIRA_ADQUIRIDA_BRASIL",
	"NACIONAL_CONTEUDO_IMPORTACAO_SUPERIOR_40",
	"NACIONAL_PROCESSOS_BASICOS",
	"NACIONAL_CONTEUDO_IMPORTACAO_INFERIOR_IGUAL_40",
	"ESTRANGEIRA_IMPORTACAO_DIRETA_SEM_SIMILAR",
	"ESTRANGEIRA_ADQUIRIDA_BRASIL_SEM_SIMILAR",
]);

export const fiscalClientTaxIndicatorEnum = pgEnum("fiscal_client_tax_indicator", ["CONTRIBUINTE_ICMS", "CONTRIBUINTE_ISENTO", "NAO_CONTRIBUINTE"]);

export const fiscalIcmsCsosnEnum = pgEnum("fiscal_icms_csosn", ["101", "102", "103", "201", "202", "203", "300", "400", "500", "900"]);

export const fiscalPisCofinsCstEnum = pgEnum("fiscal_pis_cofins_cst", ["01", "02", "03", "04", "05", "06", "07", "08", "09", "49", "99"]);

export const fiscalTaxRuleScopeEnum = pgEnum("fiscal_tax_rule_scope", ["INTRAESTADUAL", "INTERESTADUAL"]);

export const stockMovementTypeEnum = pgEnum("stock_movement_type", [
	"ENTRADA_AQUISICAO",
	"SAIDA",
	"AJUSTE",
	"ENTRADA_DEVOLUCAO",
	"SAIDA_PRODUCAO",
	"ENTRADA_PRODUCAO",
	"DESCARTE",
]);

// SISTEMA: gerada por um processo do app (venda, compra, produção, recontagem, descarte de lote).
// MANUAL: lançada diretamente pelo usuário.
export const stockMovementOriginEnum = pgEnum("stock_movement_origin", ["SISTEMA", "MANUAL"]);

// Natureza da movimentação: o evento que explica a variação do saldo, nas duas direções. O `tipo`
// é derivado dela (lib/stock/movement-natures.ts). Nulo só em AJUSTE, que não tem natureza.
export const stockMovementNatureEnum = pgEnum("stock_movement_nature", [
	"COMPRA",
	"BONIFICACAO",
	"PRODUCAO",
	"DEVOLUCAO_CLIENTE",
	"VENDA",
	"USO_CONSUMO",
	"CORTESIA",
	"INSUMO_PRODUCAO",
	"PERDA",
	"DEVOLUCAO_FORNECEDOR",
]);

// Submotivo da natureza PERDA, informado no lançamento.
export const stockLossReasonEnum = pgEnum("stock_loss_reason", ["VENCIMENTO", "AVARIA", "TEMPERATURA", "EXTRAVIO", "OUTRO"]);

export const productionStatusEnum = pgEnum("production_status", ["RASCUNHO", "PLANEJADA", "EM_PRODUCAO", "CONCLUIDA", "CANCELADA"]);

export const productionOriginEnum = pgEnum("production_origin", ["MANUAL", "PEDIDO", "AGENDADA"]);

export const stockLotStatusEnum = pgEnum("stock_lot_status", ["ATIVO", "ESGOTADO", "VENCIDO", "DESCARTADO"]);

// Tipo de eixo de variante (drive a UI: texto simples, swatch de cor, valor numerico).
export const variantOptionTypeEnum = pgEnum("variant_option_type", ["TEXTO", "COR", "NUMERO"]);

export const saleProcessingSourceEnum = pgEnum("origem_processamento_venda", ["EXTERNO", "INTERNO"]);

// Status comercial da venda. FATURADA foi removido: o faturamento e inferido dos documentos fiscais (fiscalOutboundDocuments).
export const saleStatusEnum = pgEnum("sale_status", ["ORCAMENTO", "CONDICIONAL", "CONFIRMADA", "CANCELADA"]);

// Status operacional de atendimento/fulfillment da venda, independente do status comercial.
export const saleAttendanceStatusEnum = pgEnum("sale_attendance_status", [
	"NAO_INICIADO",
	"EM_PREPARO",
	"PRONTO",
	"EM_ENTREGA",
	"ENTREGUE",
	"PARCIALMENTE_ENTREGUE",
	"CANCELADO",
	"AGUARDANDO_PAGAMENTO",
]);

export const defaultDataSourceEnum = pgEnum("origem_dados_padrao", ["RECEPTOR", "ERP"]);

export const paymentMethodEnum = pgEnum("payment_method", [
	"DINHEIRO",
	"PIX",
	"CARTAO_CREDITO",
	"CARTAO_DEBITO",
	"BOLETO",
	"TRANSFERENCIA",
	"CASHBACK",
	"VALE",
	"A_DEFINIR",
	"FIADO_NOTA",
	"OUTRO",
]);

export const deliveryModeEnum = pgEnum("delivery_mode", ["PRESENCIAL", "RETIRADA", "ENTREGA", "COMANDA"]);

// Tentativas de pagamento em terminal SmartPOS (payment-attempts.ts). Adquirente da tentativa é
// enum próprio, separado do gateway da organização.
export const paymentAttemptStatusEnum = pgEnum("payment_attempt_status", [
	"CRIADA",
	"PROCESSANDO",
	"APROVADA_EFETIVACAO_PENDENTE",
	"CONSUMIDA",
	"NAO_APROVADA",
	"RESULTADO_INCERTO",
]);
export const paymentAttemptNotApprovedReasonEnum = pgEnum("payment_attempt_not_approved_reason", ["RECUSADA", "CANCELADA", "FALHA"]);
export const paymentAttemptOperationEnum = pgEnum("payment_attempt_operation", ["COBRANCA", "CANCELAMENTO"]);
export const paymentAttemptProviderEnum = pgEnum("payment_attempt_provider", ["STONE"]);
export const paymentInstallmentPartyEnum = pgEnum("payment_installment_party", ["LOJISTA", "EMISSOR"]);

export const purchaseStatusEnum = pgEnum("purchase_status", ["RASCUNHO", "CONFIRMADA", "RECEBIMENTO_PARCIAL", "RECEBIDA", "CANCELADA"]);

export const fiscalProviderEnum = pgEnum("fiscal_provider", ["MANUAL", "SPEDY"]);

export const paymentProviderEnum = pgEnum("payment_provider", ["LOCAL", "MERCADO_PAGO", "STRIPE_CONNECT", "PAGARME"]);

// Conta Stripe da própria plataforma (assinaturas do app) — ver services/stripe.
export const stripeAccountEnum = pgEnum("stripe_account", ["SYNCRONIZA", "RECOMPRACRM"]);

// Quem cobra a assinatura da plataforma: o Stripe (checkout, webhook) ou a nossa equipe, por fora
// (boleto, PIX), com cada pagamento registrado no admin — ver lib/subscriptions/manual-billing.ts.
export const subscriptionBillingModeEnum = pgEnum("subscription_billing_mode", ["STRIPE", "MANUAL"]);

export const manualPaymentMethodEnum = pgEnum("manual_payment_method", ["BOLETO", "PIX", "TRANSFERENCIA", "OUTRO"]);

export const poiTransactionRequestStatusEnum = pgEnum("poi_transaction_request_status", ["PENDENTE", "PROCESSANDO", "APROVADO", "REJEITADO", "ERRO"]);

export const poiTransactionRequestTypeEnum = pgEnum("poi_transaction_request_type", ["NOVA_TRANSACAO"]);

export const accountChartNatureEnum = pgEnum("account_chart_nature", ["ATIVO", "PASSIVO", "PATRIMONIO_LIQUIDO", "RECEITA", "CUSTO", "DESPESA"]);

export const productClientReferenceWindowEnum = pgEnum("product_client_reference_window", ["GERAL", "30_DIAS", "90_DIAS"]);

export const shopModeEnum = pgEnum("shop_mode", ["CARDAPIO", "CATALOGO"]);

export const shopProductsModeEnum = pgEnum("shop_products_mode", ["ATIVOS", "INCLUIR", "EXCLUIR"]);

export const salesChannelTypeEnum = pgEnum("sales_channel_type", ["POS", "SHOP", "COMANDA", "IFOOD"]);
export const salesChannelCatalogModeEnum = pgEnum("sales_channel_catalog_mode", ["TODOS", "SELECIONADOS"]);

export const catalogLinkProviderEnum = pgEnum("catalog_link_provider", ["IFOOD", "NUVEM-SHOP", "PHIBO"]);
export const catalogLinkTypeEnum = pgEnum("catalog_link_type", ["PRODUTO", "VARIANTE", "ADD_ON", "ADD_ON_OPCAO", "CATEGORIA"]);
export const catalogLinkStatusEnum = pgEnum("catalog_link_status", ["PENDENTE", "SINCRONIZADO", "DIVERGENTE", "ERRO", "DESVINCULADO"]);

export const shopHeaderCoverTypeEnum = pgEnum("shop_header_cover_type", ["IMAGEM", "VIDEO"]);

export const salesSessionStatusEnum = pgEnum("sales_session_status", ["ABERTA", "FECHADA", "CONFERIDA", "CANCELADA"]);

export const shopCompositionBlockTypeEnum = pgEnum("shop_composition_block_type", ["GRUPOS_PRODUTOS", "EM_DESTAQUE", "MAIS_PEDIDOS"]);

export const fiscalInboundManifestEventEnum = pgEnum("fiscal_inbound_manifest_event", ["CIENCIA", "CONFIRMACAO", "DESCONHECIMENTO", "NAO_REALIZADA"]);

export const fiscalInboundSituacaoEnum = pgEnum("fiscal_inbound_situacao", ["AUTORIZADA", "DENEGADA", "CANCELADA"]);

export const platformPartnerStatusEnum = pgEnum("platform_partner_status", ["PENDENTE_APROVACAO", "ATIVO", "SUSPENSO", "REJEITADO"]);

export const platformPartnerReferralStatusEnum = pgEnum("platform_partner_referral_status", [
	"CAPTURADO",
	"ORGANIZACAO_CRIADA",
	"PAGAMENTO_CONFIRMADO",
	"CANCELADO",
]);

export const platformPartnerCommissionStatusEnum = pgEnum("platform_partner_commission_status", ["PENDENTE", "APROVADA", "CANCELADA", "PAGA"]);

export const platformPartnerPayoutStatusEnum = pgEnum("platform_partner_payout_status", ["RASCUNHO", "APROVADO", "PAGO", "CANCELADO"]);

// ============================================================================
// COUPONS
// ============================================================================

export const couponScopeEnum = pgEnum("coupon_scope", ["GLOBAL", "INDIVIDUAL"]);

export const couponValidationModeEnum = pgEnum("coupon_validation_mode", ["AUTOMATICA", "MANUAL"]);

export const couponBenefitTypeEnum = pgEnum("coupon_benefit_type", [
	"DESCONTO_FIXO",
	"DESCONTO_PERCENTUAL",
	"PRECO_FIXO",
	"COMPRE_X_LEVE_Y",
	"BRINDE",
	"FRETE_GRATIS",
]);

export const couponBenefitScopeEnum = pgEnum("coupon_benefit_scope", ["VENDA_TOTAL", "ITENS_ELEGIVEIS"]);

export const couponTargetOperatorEnum = pgEnum("coupon_target_operator", ["QUALQUER", "TODOS"]);

export const couponTargetRoleEnum = pgEnum("coupon_target_role", ["ELEGIVEL", "BENEFICIADO"]);

export const couponGrantOriginEnum = pgEnum("coupon_grant_origin", ["MANUAL", "CAMPANHA", "SISTEMA"]);

export const couponRedemptionStatusEnum = pgEnum("coupon_redemption_status", ["UTILIZADO", "CANCELADO"]);

export const couponRedemptionSourceEnum = pgEnum("coupon_redemption_source", ["POS", "PONTO_INTERACAO", "LOJA_DIGITAL"]);

// ============================================================================
// ACTION APPROVALS (aprovações de ações — desconto de venda é o primeiro caso)
// ============================================================================

// Ciclo de vida fechado e estável da solicitação. O `tipo` da ação NÃO é pgEnum de propósito:
// é varchar + z.enum no app para que novos cenários não custem migração de enum no Postgres.
export const actionApprovalStatusEnum = pgEnum("action_approval_status", ["PENDENTE", "APROVADA", "REJEITADA", "CANCELADA", "EXPIRADA", "CONSUMIDA"]);

// ============================================================================
// DEALS (vendas B2B personalizadas — múltiplas licenças numa assinatura Stripe)
// ============================================================================

// Ciclo de vida do deal: PENDENTE (checkout gerado, aguardando pagamento) → ATIVO →
// INADIMPLENTE (past_due/unpaid no Stripe) → CANCELADO. Derivado do status Stripe cru,
// que fica guardado à parte (stripe_subscription_status) para diagnóstico.
export const dealStatusEnum = pgEnum("deal_status", ["PENDENTE", "ATIVO", "INADIMPLENTE", "CANCELADO"]);

export const dealIntervaloEnum = pgEnum("deal_intervalo", ["MENSAL", "ANUAL"]);

// Ciclo de vida do formulário público de onboarding do deal: EMITIDO (link ativo, aceita
// rascunhos) → PREENCHIDO (envio final, respostas travadas) → CANCELADO (revogado/reemitido).
// "CONCLUIDO" NÃO é persistido: é derivado de deal.status === "ATIVO" na leitura, para não
// duplicar no webhook um estado que a assinatura Stripe já mantém.
export const dealOnboardingFormStatusEnum = pgEnum("deal_onboarding_form_status", ["EMITIDO", "PREENCHIDO", "CANCELADO"]);

export const actionApprovalDecisionMethodEnum = pgEnum("action_approval_decision_method", ["PLATAFORMA", "SENHA_OPERADOR"]);

// ============================================================================
// TABS / PONTOS DE ATENDIMENTO (docs/tabs/implementation-plan.md)
// ============================================================================

export const tabStatusEnum = pgEnum("tab_status", ["ABERTA", "FECHADA", "CANCELADA"]);

// Recebimento parcial de uma conta (docs/dev-planning/tab-partial-payments-plan.md).
export const tabPaymentStatusEnum = pgEnum("tab_payment_status", ["ATIVO", "ESTORNADO"]);

export const servicePointTypeEnum = pgEnum("service_point_type", ["MESA", "BALCAO", "QUIOSQUE", "OUTRO"]);

// Como a venda de um produto baixa estoque:
// ESTOQUE_PROPRIO — baixa o saldo do proprio produto/variante (comportamento atual);
// COMPOSICAO — explode a ficha tecnica e baixa os insumos (pratos, drinks, lanches).
export const productStockDeductionModeEnum = pgEnum("product_stock_deduction_mode", ["ESTOQUE_PROPRIO", "COMPOSICAO"]);
// Como um grupo de adicionais cobra as opções escolhidas (lib/products/add-on-pricing.ts).
export const productAddOnPricingRuleEnum = pgEnum("product_add_on_pricing_rule", ["SOMA", "MAIOR", "MEDIA"]);
// Unidade do conteúdo da embalagem ("200 ml", "10 comprimidos"), base do preço por unidade de medida
// nas etiquetas. Diferente de `products.unidade` (unidade comercial de venda: UN, CX, KG…).
export const productContentUnitEnum = pgEnum("product_content_unit", ["ML", "L", "G", "KG", "UN", "COMPRIMIDO", "CAPSULA", "METRO"]);

// ============================================================================
// ACCESS (fundação de acesso externo — docs/dev-planning/poi-mobile-react-native-plan.md §9)
// ============================================================================

// Categoria da aplicação cliente conhecida pela plataforma (não é a instalação concreta).
export const accessClientCategoryEnum = pgEnum("access_client_category", [
	"NATIVO_MOBILE",
	"NATIVO_WEB_KIOSK",
	"NATIVO_DESKTOP",
	"TERMINAL_PAGAMENTO",
	"SERVIDOR_EXTERNO",
	"APLICACAO_PARCEIRA",
]);

export const accessClientStatusEnum = pgEnum("access_client_status", ["ATIVO", "INATIVO"]);

// O principal é o ator concreto autorizado a chamar a plataforma: um tablet, um agente ou uma conta de serviço.
export const accessPrincipalTypeEnum = pgEnum("access_principal_type", ["DISPOSITIVO", "AGENTE_DESKTOP", "CONTA_SERVICO", "CONTA_PLATAFORMA"]);

export const accessPrincipalStatusEnum = pgEnum("access_principal_status", ["ATIVO", "INATIVO", "REVOGADO"]);

// Tipos futuros (OAUTH_CLIENT_SECRET, MTLS_CERTIFICATE…) entram aqui sem alterar a identidade do principal.
export const accessCredentialTypeEnum = pgEnum("access_credential_type", ["TOKEN_DISPOSITIVO", "CHAVE_API"]);

// O `tipo` de access_events NÃO é pgEnum de propósito (mesmo racional de action approvals):
// é varchar + z.enum no app para que novos eventos não custem migração de enum no Postgres.

// ============================================================================
// EVENTOS EXTERNOS (docs/dev-planning/sync-skip-and-webhook-inbox-plan.md)
// ============================================================================

// A `origem` de external_events NÃO é pgEnum de propósito (mesmo racional de access_events):
// é varchar + z.enum no app para que novas origens (Stripe, iFood…) não custem migração.
export const externalEventProcessingStatusEnum = pgEnum("external_event_processing_status", ["RECEBIDO", "PROCESSADO", "FALHOU"]);

// ============================================================================
// CAMPOS PERSONALIZADOS
// ============================================================================

// A entidade que o campo personalizado estende. Hoje só CLIENTE — o enum existe para que
// estender a PRODUTO/VENDA seja um ALTER TYPE, e não uma migração de tabela.
export const customFieldEntityEnum = pgEnum("custom_field_entity", ["CLIENTE"]);

// O tipo determina o formato do `valor` gravado (jsonb): ESCOLHA_UNICA → string,
// ESCOLHA_MULTIPLA → string[], TEXTO → string, NUMERO → number, DATA → string ISO.
export const customFieldTypeEnum = pgEnum("custom_field_type", ["ESCOLHA_UNICA", "ESCOLHA_MULTIPLA", "TEXTO", "NUMERO", "DATA"]);

// -- Arquivos e uploads (primitivo de intake; ver lib/files/README.md) --

export const storageProviderEnum = pgEnum("storage_provider", ["SUPABASE"]);
export const fileVisibilityEnum = pgEnum("file_visibility", ["PUBLICO", "PRIVADO"]);
export const uploadStatusEnum = pgEnum("upload_status", ["AGUARDANDO", "RECEBIDO", "CONSUMIDO", "EXPIRADO"]);

// ============================================================================
// ONBOARDING (jornadas por produto)
// ============================================================================

// Produto cuja jornada de ativação a linha de organization_onboardings representa.
export const onboardingProductEnum = pgEnum("onboarding_product", ["CRM", "ERP"]);

// Como a jornada foi escolhida: link comercial (?produto=), parceiro de plataforma, formulário
// de deal, pergunta na tela ou habilitação do segundo produto a partir do primeiro.
export const onboardingIntentOriginEnum = pgEnum("onboarding_intent_origin", ["LINK", "PARCEIRO", "DEAL", "PERGUNTA", "SEGUNDO_PRODUTO"]);
export const salesSessionPolicyEnum = pgEnum("sales_session_policy", ["VENDEDOR_UNICO", "VENDEDORES_MULTIPLOS"]);

// --- Pipeline de campanhas (docs/dev-planning/campaigns-interactions-redesign-plan.md) ---
// Um disparo = uma "rodada" de campanha (janela agendada, recorrência ou evento). Os
// destinatários são a fila de trabalho; `interactions` volta a ser só o registro do que foi
// enviado. Enums dedicados em vez de text+$type: o banco recusa valores fora do contrato.
export const campaignDispatchOriginEnum = pgEnum("campaign_dispatch_origin", ["AGENDADA", "RECORRENTE", "EVENTO"]);
export const campaignDispatchStatusEnum = pgEnum("campaign_dispatch_status", [
	"PENDENTE",
	"RESOLVENDO",
	"ENFILEIRADA",
	"ENVIANDO",
	"CONCLUIDA",
	"FALHOU",
	"CANCELADA",
	"INTERROMPIDA",
]);
export const campaignDispatchRecipientStatusEnum = pgEnum("campaign_dispatch_recipient_status", [
	"AGUARDANDO",
	"RESERVADA",
	"ENVIADA",
	"FALHOU",
	"PULADA",
]);
export const campaignDispatchSkipReasonEnum = pgEnum("campaign_dispatch_skip_reason", [
	"EVENTO_INVALIDO",
	"VENDA_INVALIDA",
	"EVENTO_EXPIRADO",
	"QUOTA_ORG_DIARIO",
	"QUOTA_ORG_SEMANAL",
	"QUOTA_CAMPANHA_DIARIO",
	"QUOTA_CAMPANHA_SEMANAL",
	"SEM_CONTATO",
	"COMUNICACAO_PAUSADA",
	"FREQUENCIA",
	"CAMPANHA_INATIVA",
	"ENVIO_INTERROMPIDO",
]);
// Por que um disparo foi interrompido: um erro da Meta que se repetiria para todo destinatário
// (lib/campaigns/dispatch/interruption-policy.ts). Pagamento, conta, número e credencial bloqueiam
// o número; template bloqueia o template; limites de envio interrompem só o disparo.
export const campaignDispatchInterruptionReasonEnum = pgEnum("campaign_dispatch_interruption_reason", [
	"PAGAMENTO_PENDENTE",
	"CONTA_RESTRITA",
	"NUMERO_INDISPONIVEL",
	"CREDENCIAL_INVALIDA",
	"TEMPLATE_INDISPONIVEL",
	"LIMITE_SPAM",
	"LIMITE_ENVIO",
]);
// Janela do ledger de quota. SEMANAL é o ritmo de campanha; DIARIO existe para aquecer números
// novos no WhatsApp (a Meta limita duro nas primeiras 24h). Outras janelas (MENSAL, por telefone)
// entram como novo valor aqui — nunca como um segundo ledger.
export const sendCounterWindowEnum = pgEnum("send_counter_window", ["DIARIO", "SEMANAL"]);
// Estado de entrega de uma interação de campanha. Só existe depois do envio: falhas anteriores ao
// provedor e bloqueios de quota/contato vivem em campaign_dispatch_recipients, nunca aqui.
export const interactionDeliveryStatusEnum = pgEnum("interaction_delivery_status", ["PENDENTE", "ENVIADO", "ENTREGUE", "LIDO", "FALHOU"]);
export const attributionModelEnum = pgEnum("attribution_model", ["LAST_TOUCH", "FIRST_TOUCH", "LINEAR"]);

// ============================================================================
// COMUNICAÇÃO VISUAL (kits de peças de PDV e online)
// ============================================================================
export const visualKitStatusEnum = pgEnum("visual_kit_status", ["RASCUNHO", "GERADO"]);
export const visualKitFormatEnum = pgEnum("visual_kit_format", [
	"ETIQUETA_GONDOLA",
	"ADESIVO_PRECO",
	"WOBBLER",
	"ENCARTE",
	"SELO_PRODUTO",
	"POST_FEED",
	"STORY",
	"CARROSSEL",
	"LISTA_WHATSAPP",
]);
export const visualKitOutputEnum = pgEnum("visual_kit_output", ["PDF", "PDF_ETIQUETADORA", "PNG", "JPG"]);

export const campaignEventStatusEnum = pgEnum("campaign_event_status", ["PENDENTE", "PROCESSADA", "DESCARTADA"]);

export const fiscalSaleDestinationEnum = pgEnum("fiscal_sale_destination", ["REVENDA_INDUSTRIALIZACAO", "CONSUMO_FINAL"]);
export const fiscalCreditDecisionEnum = pgEnum("fiscal_credit_decision", ["NAO_CONFIRMADO", "SEM_CREDITO", "COM_CREDITO"]);

export const paymentChargeStatusEnum = pgEnum("payment_charge_status", [
	"ABERTA",
	"PAGA",
	"CONSUMIDA",
	"ESTORNADA",
	"EXPIRADA",
	"CANCELADA",
	"INCERTA",
]);
export const paymentChargeOrderStatusEnum = pgEnum("payment_charge_order_status", [
	"PENDENTE_REGISTRO",
	"REGISTRADO",
	"PAGO",
	"EXPIRADO",
	"CANCELADO",
	"FALHOU",
	"ESTORNO_SOLICITADO",
	"ESTORNADO",
]);

// Competições de vendedores (docs/seller-competitions-design.md).
export const sellerCompetitionRecurrenceEnum = pgEnum("seller_competition_recurrence", ["NENHUMA", "SEMANAL", "MENSAL"]);
export const sellerCompetitionParticipantScopeEnum = pgEnum("seller_competition_participant_scope", ["TODOS_ATIVOS", "SELECIONADOS"]);
export const sellerCompetitionIdentityDisplayEnum = pgEnum("seller_competition_identity_display", ["NOMINAL", "ANONIMA"]);
export const sellerCompetitionValueDisplayEnum = pgEnum("seller_competition_value_display", ["VALORES", "SO_PONTOS"]);
export const sellerCompetitionNotificationStatusEnum = pgEnum("seller_competition_notification_status", ["ENVIADA", "FALHOU", "PULADA"]);

// Pesquisa da empresa no onboarding (docs/onboarding/research-setup-agent.md).
export const businessResearchStatusEnum = pgEnum("business_research_status", ["COLETANDO", "COLETADO", "ANALISANDO", "ANALISADO", "FALHOU"]);
export const businessResearchNicheOriginEnum = pgEnum("business_research_niche_origin", ["CATEGORIA", "MODELO"]);
/** Tipo de um dado público já tratado em `lookups` (discrimina o formato de `dados`). */
export const lookupTypeEnum = pgEnum("lookup_type", [
	"RECEITA_CNPJ",
	"MAPS_LUGAR",
	"MAPS_CARDAPIO",
	"GOOGLE_PERGUNTAS",
	"PAGINA_LINKS",
	"INSTAGRAM_TRANSCRICAO",
	"INSTAGRAM_DESTAQUE_LEITURA",
	"MAPS_FOTOS_LEITURA",
]);
export const lookupStatusEnum = pgEnum("lookup_status", ["ENCONTRADO", "NAO_ENCONTRADO"]);
