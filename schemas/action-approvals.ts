import { z } from "zod";
import { AgentExecutionModeEnum, DiscountLimitTypeEnum, StoreCreditApprovalReasonEnum } from "./enums";

/**
 * Payloads das solicitações de aprovação de ação, discriminados por `tipo`.
 * Cada novo cenário aprovável (cancelamento de venda, compra acima de limite…) entra aqui
 * como um novo membro da union — sem migração de banco (a coluna `tipo` é varchar).
 */
export const VendaDescontoApprovalPayloadSchema = z.object({
	tipo: z.literal("VENDA_DESCONTO"),
	// Vendedor da venda (identidade avaliada contra o teto). Null = venda sem vendedor vinculado,
	// caso em que a identidade avaliada foi a membership do solicitante.
	vendedorId: z.string({ invalid_type_error: "Tipo não válido para o ID do vendedor." }).nullable(),
	// Σ bruto dos itens no momento da solicitação — a base do percentual e a âncora da validação no consumo.
	valorBase: z.number({ required_error: "Valor base da venda não informado.", invalid_type_error: "Tipo não válido para o valor base da venda." }),
	// Desconto agregado solicitado, em valor absoluto (desconto geral + itens + cupom MANUAL).
	descontoSolicitado: z.number({
		required_error: "Valor do desconto solicitado não informado.",
		invalid_type_error: "Tipo não válido para o valor do desconto solicitado.",
	}),
	// Derivado (descontoSolicitado / valorBase), carimbado para exibição.
	descontoPercentual: z.number({
		required_error: "Percentual do desconto solicitado não informado.",
		invalid_type_error: "Tipo não válido para o percentual do desconto solicitado.",
	}),
	// Snapshot do teto vigente do solicitante no momento do pedido (auditoria).
	limiteSolicitante: z
		.object({
			tipo: DiscountLimitTypeEnum.nullable(),
			valor: z.number({ invalid_type_error: "Tipo não válido para o valor do limite do solicitante." }).nullable(),
		})
		.nullable(),
});
export type TVendaDescontoApprovalPayload = z.infer<typeof VendaDescontoApprovalPayloadSchema>;

/**
 * Fiado fora da regra de liberação (lib/finances/store-credit/policy.ts): o gestor autoriza ESTE
 * fiado — um valor, para um cliente —, sem mexer na liberação nem no limite do cadastro. Para
 * mudar a regra do cliente, a decisão é no cadastro dele.
 */
export const VendaFiadoApprovalPayloadSchema = z.object({
	tipo: z.literal("VENDA_FIADO"),
	clienteId: z.string({ required_error: "ID do cliente não informado.", invalid_type_error: "Tipo não válido para o ID do cliente." }),
	// Denormalizado para a fila de aprovações dizer de quem é o fiado sem buscar o cadastro.
	clienteNome: z.string({ required_error: "Nome do cliente não informado.", invalid_type_error: "Tipo não válido para o nome do cliente." }),
	// Fiado desta venda — o teto que a aprovação cobre no consumo.
	valorSolicitado: z.number({
		required_error: "Valor do fiado solicitado não informado.",
		invalid_type_error: "Tipo não válido para o valor do fiado solicitado.",
	}),
	motivo: StoreCreditApprovalReasonEnum,
	// Snapshot da posição do cliente no pedido (o gestor decide vendo isto; auditoria).
	saldoEmAberto: z.number({
		required_error: "Saldo de fiado em aberto não informado.",
		invalid_type_error: "Tipo não válido para o saldo de fiado em aberto.",
	}),
	limite: z.number({ invalid_type_error: "Tipo não válido para o limite de fiado." }).nullable(),
});
export type TVendaFiadoApprovalPayload = z.infer<typeof VendaFiadoApprovalPayloadSchema>;

export const AgentActivateCampaignApprovalPayloadSchema = z.object({
	tipo: z.literal("AGENTE_ATIVAR_CAMPANHA"),
	// Pedidos anteriores à prévia só vinculavam o ID do template.
	templateHash: z.string({ required_error: "Hash do template não informado.", invalid_type_error: "Hash do template inválido." }).optional(),
	campanhaId: z.string({ required_error: "ID da campanha não informado." }),
	configuracaoHash: z.string({ required_error: "Hash da configuração não informado." }),
	principalId: z.string({ required_error: "ID do principal não informado." }),
	modoExecucao: AgentExecutionModeEnum.optional(),
});

export const AgentSubmitTemplateApprovalPayloadSchema = z.object({
	tipo: z.literal("AGENTE_SUBMETER_TEMPLATE"),
	messageTemplateId: z.string({ required_error: "ID do template não informado." }),
	telefoneId: z.string({ required_error: "ID do telefone não informado." }),
	configuracaoHash: z.string({ required_error: "Hash da configuração não informado." }),
	principalId: z.string({ required_error: "ID do principal não informado." }),
	modoExecucao: AgentExecutionModeEnum.optional(),
});

export const ActionApprovalPayloadSchema = z.discriminatedUnion("tipo", [
	VendaDescontoApprovalPayloadSchema,
	VendaFiadoApprovalPayloadSchema,
	AgentActivateCampaignApprovalPayloadSchema,
	AgentSubmitTemplateApprovalPayloadSchema,
	// futuros: VendaCancelamentoPayloadSchema, CompraAcimaLimitePayloadSchema, ...
]);
export type TActionApprovalPayload = z.infer<typeof ActionApprovalPayloadSchema>;

/** Prévia imutável do pedido do agente, disponível apenas em solicitações novas. */
const reviewText = z.string({ required_error: "Texto da revisão não informado.", invalid_type_error: "Texto da revisão inválido." });
const AgentReviewSchema = z.object({
	conexao: reviewText,
	nome: reviewText,
	telefone: reviewText.nullable(),
	detalhes: z.record(reviewText, reviewText, { required_error: "Detalhes não informados.", invalid_type_error: "Detalhes inválidos." }),
	mensagem: reviewText.nullable(),
	botoes: z.array(reviewText, { required_error: "Botões não informados.", invalid_type_error: "Botões inválidos." }),
	modoExecucao: AgentExecutionModeEnum.optional(),
});
export type TAgentReview = z.infer<typeof AgentReviewSchema>;

export const ActionApprovalSummarySchema = z.object({
	agente: AgentReviewSchema.optional(),
	titulo: z.string({ required_error: "Título do resumo não informado.", invalid_type_error: "Tipo não válido para o título do resumo." }),
	descricao: z.string({ required_error: "Descrição do resumo não informada.", invalid_type_error: "Tipo não válido para a descrição do resumo." }),
	valorPrincipal: z.number({ invalid_type_error: "Tipo não válido para o valor principal do resumo." }).nullable(),
});
export type TActionApprovalSummary = z.infer<typeof ActionApprovalSummarySchema>;

/** Referência do consumo da aprovação (one-shot) — ex.: a venda que a utilizou. */
export const ActionApprovalConsumptionSchema = z.object({
	vendaId: z.string({ invalid_type_error: "Tipo não válido para o ID da venda." }).optional().nullable(),
	campanhaId: z.string({ invalid_type_error: "Tipo não válido para o ID da campanha." }).optional().nullable(),
	messageTemplateId: z.string({ invalid_type_error: "Tipo não válido para o ID do template." }).optional().nullable(),
});
export type TActionApprovalConsumption = z.infer<typeof ActionApprovalConsumptionSchema>;
