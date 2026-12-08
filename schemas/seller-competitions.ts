import { z } from "zod";
import {
	SellerCompetitionIdentityDisplayEnum,
	SellerCompetitionMetricEnum,
	SellerCompetitionParticipantScopeEnum,
	SellerCompetitionRecurrenceEnum,
	SellerCompetitionValueDisplayEnum,
} from "./enums";

/**
 * Competições de vendedores (docs/seller-competitions-design.md).
 *
 * Critérios e premiações são jsonb validados aqui: são sempre lidos e gravados junto com a
 * competição e nunca consultados fora dela.
 */

export const SellerCompetitionCriterionSchema = z.object({
	metrica: SellerCompetitionMetricEnum,
	pontosPorUnidade: z
		.number({ required_error: "Pontos por unidade não informados.", invalid_type_error: "Tipo não válido para os pontos por unidade." })
		.positive("Os pontos por unidade precisam ser maiores que zero."),
	parametros: z
		.object({
			// Venda abaixo disso não conta para quantidade, vendas identificadas e novos clientes.
			valorMinimoVenda: z
				.number({ invalid_type_error: "Tipo não válido para o valor mínimo da venda." })
				.min(0, "O valor mínimo da venda não pode ser negativo.")
				.optional()
				.nullable(),
			// Ticket médio só vale a partir deste número de vendas no período.
			minimoVendas: z
				.number({ invalid_type_error: "Tipo não válido para o mínimo de vendas." })
				.int("O mínimo de vendas precisa ser um número inteiro.")
				.min(0, "O mínimo de vendas não pode ser negativo.")
				.optional()
				.nullable(),
		})
		.optional()
		.nullable(),
});
export type TSellerCompetitionCriterion = z.infer<typeof SellerCompetitionCriterionSchema>;

const PrizeDescriptionSchema = z
	.string({ required_error: "Descrição do prêmio não informada.", invalid_type_error: "Tipo não válido para a descrição do prêmio." })
	.trim()
	.min(1, "Descreva o prêmio.");
const PrizeValueSchema = z
	.number({ invalid_type_error: "Tipo não válido para o valor do prêmio." })
	.min(0, "O valor do prêmio não pode ser negativo.")
	.optional()
	.nullable();

export const SellerCompetitionPrizeSchema = z.discriminatedUnion("tipo", [
	z.object({
		tipo: z.literal("POSICAO", { required_error: "Tipo da premiação não informado.", invalid_type_error: "Tipo não válido para a premiação." }),
		posicao: z
			.number({ required_error: "Posição premiada não informada.", invalid_type_error: "Tipo não válido para a posição premiada." })
			.int("A posição precisa ser um número inteiro.")
			.min(1, "A posição premiada começa em 1."),
		descricao: PrizeDescriptionSchema,
		valor: PrizeValueSchema,
	}),
	z.object({
		tipo: z.literal("PONTUACAO_MINIMA", {
			required_error: "Tipo da premiação não informado.",
			invalid_type_error: "Tipo não válido para a premiação.",
		}),
		pontos: z
			.number({ required_error: "Pontuação mínima não informada.", invalid_type_error: "Tipo não válido para a pontuação mínima." })
			.positive("A pontuação mínima precisa ser maior que zero."),
		descricao: PrizeDescriptionSchema,
		valor: PrizeValueSchema,
	}),
]);
export type TSellerCompetitionPrize = z.infer<typeof SellerCompetitionPrizeSchema>;

export const SellerCompetitionRankingDeliverySchema = z.object({
	ativo: z.boolean({ required_error: "Envio do ranking não informado.", invalid_type_error: "Tipo não válido para o envio do ranking." }),
	// 0 = domingo … 6 = sábado, no fuso da operação. Só para as parciais semanais.
	diaSemana: z
		.number({ required_error: "Dia do envio não informado.", invalid_type_error: "Tipo não válido para o dia do envio." })
		.int()
		.min(0)
		.max(6),
	// Hora local dos envios e da apuração automática (no dia seguinte ao fim do período).
	hora: z
		.number({ required_error: "Hora do envio não informada.", invalid_type_error: "Tipo não válido para a hora do envio." })
		.int()
		.min(0)
		.max(23),
});
export type TSellerCompetitionRankingDelivery = z.infer<typeof SellerCompetitionRankingDeliverySchema>;

export const SellerCompetitionCriteriaSchema = z
	.array(SellerCompetitionCriterionSchema, {
		required_error: "Critérios não informados.",
		invalid_type_error: "Tipo não válido para os critérios.",
	})
	.min(1, "Adicione ao menos um critério de pontuação.")
	.refine((criteria) => new Set(criteria.map((criterion) => criterion.metrica)).size === criteria.length, {
		message: "Cada métrica pode aparecer em um critério só.",
	});

export const SellerCompetitionPrizesSchema = z
	.array(SellerCompetitionPrizeSchema, {
		required_error: "Premiações não informadas.",
		invalid_type_error: "Tipo não válido para as premiações.",
	})
	.refine(
		(prizes) => {
			const positions = prizes.flatMap((prize) => (prize.tipo === "POSICAO" ? [prize.posicao] : []));
			return new Set(positions).size === positions.length;
		},
		{ message: "Cada posição pode ter um prêmio só." },
	);

/** As regras que um período apurado congela: editar a competição depois não reescreve o passado. */
export const SellerCompetitionRulesSnapshotSchema = z.object({
	criterios: z.array(SellerCompetitionCriterionSchema),
	premiacoes: z.array(SellerCompetitionPrizeSchema),
});
export type TSellerCompetitionRulesSnapshot = z.infer<typeof SellerCompetitionRulesSnapshotSchema>;

export const SellerCompetitionSchema = z.object({
	organizacaoId: z.string({ required_error: "Organização não informada.", invalid_type_error: "Tipo não válido para a organização." }),
	titulo: z
		.string({ required_error: "Título da competição não informado.", invalid_type_error: "Tipo não válido para o título da competição." })
		.trim()
		.min(2, "Dê um título à competição."),
	descricao: z.string({ invalid_type_error: "Tipo não válido para a descrição da competição." }).optional().nullable(),
	recorrencia: SellerCompetitionRecurrenceEnum,
	dataInicio: z
		.string({ required_error: "Início da competição não informado.", invalid_type_error: "Tipo não válido para o início da competição." })
		.datetime({ message: "Tipo não válido para o início da competição." })
		.transform((value) => new Date(value)),
	dataFim: z
		.string({ invalid_type_error: "Tipo não válido para o fim da competição." })
		.datetime({ message: "Tipo não válido para o fim da competição." })
		.optional()
		.nullable()
		.transform((value) => (value ? new Date(value) : null)),
	criterios: SellerCompetitionCriteriaSchema,
	premiacoes: SellerCompetitionPrizesSchema,
	escopoParticipantes: SellerCompetitionParticipantScopeEnum,
	exibicaoIdentidade: SellerCompetitionIdentityDisplayEnum,
	exibicaoValores: SellerCompetitionValueDisplayEnum,
	envioRanking: SellerCompetitionRankingDeliverySchema,
	dataPublicacao: z
		.string({ invalid_type_error: "Tipo não válido para a data de publicação." })
		.datetime({ message: "Tipo não válido para a data de publicação." })
		.optional()
		.nullable()
		.transform((value) => (value ? new Date(value) : null)),
	dataCancelamento: z
		.string({ invalid_type_error: "Tipo não válido para a data de cancelamento." })
		.datetime({ message: "Tipo não válido para a data de cancelamento." })
		.optional()
		.nullable()
		.transform((value) => (value ? new Date(value) : null)),
	autorId: z.string({ required_error: "Autor não informado.", invalid_type_error: "Tipo não válido para o autor." }),
	dataInsercao: z
		.string({ required_error: "Data de inserção não informada.", invalid_type_error: "Tipo não válido para a data de inserção." })
		.datetime({ message: "Tipo não válido para a data de inserção." })
		.transform((value) => new Date(value)),
});
export type TSellerCompetition = z.infer<typeof SellerCompetitionSchema>;

/**
 * Período no formato que a tela edita: dias do calendário da operação (`YYYY-MM-DD`), com o último
 * dia incluído. O servidor converte em `[dataInicio, dataFim)` — meia-noite local nas duas pontas.
 */
const DayKeySchema = z
	.string({ required_error: "Dia não informado.", invalid_type_error: "Tipo não válido para o dia." })
	.regex(/^\d{4}-\d{2}-\d{2}$/, "Dia em formato inválido.");

export const SellerCompetitionPeriodInputSchema = z.object({
	startDay: DayKeySchema,
	lastDay: DayKeySchema.optional().nullable(),
});
export type TSellerCompetitionPeriodInput = z.infer<typeof SellerCompetitionPeriodInputSchema>;
