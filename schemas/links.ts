import { z } from "zod";

/**
 * O que um link precisa para virar URL, discriminado pelo tipo. Guarda IDS e dados, nunca a URL
 * final: ela é montada no clique (lib/links/registry.ts), então mudar uma rota não quebra nenhum
 * link já impresso em QR ou enviado por WhatsApp.
 */
export const ClientProfileLinkDestinationSchema = z.object({
	tipo: z.literal("PERFIL_CLIENTE", {
		required_error: "Tipo do destino não informado.",
		invalid_type_error: "Tipo não válido para o tipo do destino.",
	}),
	clienteId: z.string({
		required_error: "ID do cliente do link não informado.",
		invalid_type_error: "Tipo não válido para o ID do cliente do link.",
	}),
});

export const ClientWhatsappLinkDestinationSchema = z.object({
	tipo: z.literal("WHATSAPP_CLIENTE", {
		required_error: "Tipo do destino não informado.",
		invalid_type_error: "Tipo não válido para o tipo do destino.",
	}),
	telefone: z.string({
		required_error: "Telefone do link não informado.",
		invalid_type_error: "Tipo não válido para o telefone do link.",
	}),
});

/** Ranking de uma competição visto por um vendedor (docs/seller-competitions-design.md §9). */
export const SellerRankingLinkDestinationSchema = z.object({
	tipo: z.literal("RANKING_VENDEDOR", {
		required_error: "Tipo do destino não informado.",
		invalid_type_error: "Tipo não válido para o tipo do destino.",
	}),
	competicaoId: z.string({
		required_error: "ID da competição do link não informado.",
		invalid_type_error: "Tipo não válido para o ID da competição do link.",
	}),
	vendedorId: z.string({
		required_error: "ID do vendedor do link não informado.",
		invalid_type_error: "Tipo não válido para o ID do vendedor do link.",
	}),
});

export const LinkDestinationSchema = z.discriminatedUnion("tipo", [
	ClientProfileLinkDestinationSchema,
	ClientWhatsappLinkDestinationSchema,
	SellerRankingLinkDestinationSchema,
]);
export type TLinkDestination = z.infer<typeof LinkDestinationSchema>;

/** De onde o link nasceu, para auditoria. `referencias` guarda ids soltos (campanha, interação…). */
export const LinkContextSchema = z.object({
	origem: z.enum(["PONTO_INTERACAO", "MENSAGEM_WHATSAPP", "PAINEL", "SISTEMA"], {
		required_error: "Origem do link não informada.",
		invalid_type_error: "Tipo não válido para a origem do link.",
	}),
	referencias: z
		.record(z.string({ invalid_type_error: "Tipo não válido para a referência do link." }))
		.optional()
		.nullable(),
});
export type TLinkContext = z.infer<typeof LinkContextSchema>;
