import { z } from "zod";
import { OrganizationResearchFactEnum } from "./enums";

const errors = (label: string) => ({ required_error: `${label} não informado.`, invalid_type_error: `Tipo inválido para ${label.toLowerCase()}.` });
const text = (label: string, max: number) => z.string(errors(label)).trim().min(1, `${label} não informado.`).max(max, `${label} muito longo.`);

/** Only ordinary public HTTPS domains: no credentials, custom ports, IP literals or local names. */
export function isPublicResearchUrl(value: string) {
	try {
		const u = new URL(value);
		return (
			u.protocol === "https:" &&
			!u.username &&
			!u.password &&
			(!u.port || u.port === "443") &&
			/^[a-z\d](?:[a-z\d.-]*[a-z\d])?\.[a-z]{2,}$/i.test(u.hostname) &&
			!/(?:^|\.)(?:localhost|local|internal|test|invalid|onion)$/i.test(u.hostname)
		);
	} catch {
		return false;
	}
}
export const ResearchUrlSchema = text("URL pública", 2048).refine(isPublicResearchUrl, "Informe uma URL pública HTTPS válida.");
export const InstagramUsernameSchema = text("Usuário do Instagram", 31)
	.regex(/^@?[a-z\d._]{1,30}$/i, "Informe apenas o usuário do Instagram.")
	.transform((v) => v.replace(/^@/, "").toLowerCase());
export const GooglePlaceIdSchema = text("Lugar do Google Maps", 300).regex(/^[\w-]{10,300}$/, "Lugar do Google Maps inválido.");
export const OrganizationCandidatesInputSchema = z.object(
	{
		nome: text("Nome da empresa", 200),
		localizacao: z.object({ cidade: text("Cidade", 120), pais: text("País", 80) }, errors("Localização")),
	},
	errors("Empresa"),
);
export type TFindOrganizationCandidatesInput = z.input<typeof OrganizationCandidatesInputSchema>;

export const OrganizationResearchInputSchema = z.object(
	{
		nome: text("Nome da empresa", 200),
		localizacao: z.object(
			{
				cidade: text("Cidade", 120),
				/** UF: separa cidades de mesmo nome em estados diferentes. */
				estado: z
					.string(errors("Estado"))
					.trim()
					.regex(/^[A-Za-z]{2}$/, "Informe a UF com duas letras.")
					.transform((value) => value.toUpperCase())
					.nullable()
					.default(null),
				pais: text("País", 80),
			},
			errors("Localização"),
		),
		aspectos: z
			.array(OrganizationResearchFactEnum, errors("Aspectos da pesquisa"))
			.min(1)
			.max(10)
			.default(["SOBRE", "HORARIOS", "ENDERECO", "TELEFONE", "EMAIL", "SITE", "PAGAMENTO", "ENTREGA", "POLITICAS", "CATALOGO"]),
		site: ResearchUrlSchema.nullable().default(null),
		instagram: InstagramUsernameSchema.nullable().default(null),
		/** Lugar do Google Maps escolhido pela pessoa entre os candidatos (`findOrganizationCandidates`). */
		googlePlaceId: GooglePlaceIdSchema.nullable().default(null),
		/** Telefone que a pessoa informou: o lugar do Google com o mesmo número é a loja, sem perguntar. */
		telefone: z.string(errors("Telefone")).trim().max(40, "Telefone muito longo.").nullable().default(null),
		/** CNPJ (14 dígitos, já conferidos): identidade da linha quando não há lugar, @ nem site. */
		cnpj: z
			.string(errors("CNPJ"))
			.regex(/^\d{14}$/, "CNPJ com 14 dígitos.")
			.nullable()
			.default(null),
	},
	errors("Localização da empresa"),
);
export type TOrganizationResearchInput = z.infer<typeof OrganizationResearchInputSchema>;
export type TResearchOrganizationInput = z.input<typeof OrganizationResearchInputSchema>;

export const OrganizationResearchResultSchema = z.object(
	{
		nome: text("Nome encontrado", 200),
		identidadeConfirmada: z.boolean(errors("Confirmação da empresa")),
		observacoes: z.string(errors("Observações")).max(1500),
		dados: z
			.array(
				z.object(
					{
						tipo: OrganizationResearchFactEnum,
						valor: text("Informação", 1200),
						fonteUrl: ResearchUrlSchema,
					},
					errors("Informação pesquisada"),
				),
				errors("Informações pesquisadas"),
			)
			.max(25),
		catalogo: z
			.array(
				z.object(
					{
						nome: text("Nome do item", 200),
						descricao: z.string(errors("Descrição do item")).max(1500).nullable(),
						categoria: z.string(errors("Categoria do item")).max(120).nullable(),
						preco: z.number(errors("Preço")).finite().nonnegative().max(99999999999.99).nullable(),
						moeda: z.string(errors("Moeda")).length(3).nullable(),
						imagemUrl: ResearchUrlSchema.nullable(),
						fonteUrl: ResearchUrlSchema,
					},
					errors("Item sugerido"),
				),
				errors("Catálogo sugerido"),
			)
			.max(20),
	},
	errors("Resultado da pesquisa"),
);
export type TOrganizationResearchResult = z.infer<typeof OrganizationResearchResultSchema>;

/**
 * O que se pede ao modelo: o mesmo formato, sem limites nem campos obrigatórios que derrubem a
 * resposta inteira (um item 21, uma URL malformada, um texto vazio). `normalizeResearchModelOutput`
 * aplica os limites de `OrganizationResearchResultSchema` depois, descartando só o que não cabe.
 */
const looseText = z.string(errors("Texto")).nullable().optional();
export const OrganizationResearchModelOutputSchema = z.object(
	{
		nome: z.string(errors("Nome encontrado")).nullable().optional(),
		identidadeConfirmada: z.boolean(errors("Confirmação da empresa")),
		observacoes: looseText,
		dados: z
			.array(z.object({ tipo: z.string(errors("Tipo")), valor: looseText, fonteUrl: looseText }, errors("Informação pesquisada")), errors("Informações"))
			.nullable()
			.optional(),
		catalogo: z
			.array(
				z.object(
					{
						nome: looseText,
						descricao: looseText,
						categoria: looseText,
						preco: z.number(errors("Preço")).nullable().optional(),
						moeda: looseText,
						imagemUrl: looseText,
						fonteUrl: looseText,
					},
					errors("Item sugerido"),
				),
				errors("Catálogo"),
			)
			.nullable()
			.optional(),
	},
	errors("Resultado da pesquisa"),
);
export type TOrganizationResearchModelOutput = z.infer<typeof OrganizationResearchModelOutputSchema>;

const clip = (value: string | null | undefined, max: number) => {
	const text = value?.replace(/\s+/g, " ").trim();
	return text ? text.slice(0, max) : null;
};
/** Resposta solta do modelo → resultado no formato estrito, só com o que é válido (até 25 fatos e 20 itens). */
export function normalizeResearchModelOutput(raw: TOrganizationResearchModelOutput, fallbackName: string): TOrganizationResearchResult {
	const facts = OrganizationResearchFactEnum.options as readonly string[];
	const dados = (raw.dados ?? []).flatMap((fact) => {
		const valor = clip(fact.valor, 1200);
		const fonteUrl = fact.fonteUrl?.trim() ?? "";
		return facts.includes(fact.tipo) && valor && isPublicResearchUrl(fonteUrl)
			? [{ tipo: fact.tipo as TOrganizationResearchResult["dados"][number]["tipo"], valor, fonteUrl }]
			: [];
	});
	const catalogo = (raw.catalogo ?? []).flatMap((item) => {
		const nome = clip(item.nome, 200);
		const fonteUrl = item.fonteUrl?.trim() ?? "";
		if (!nome || !isPublicResearchUrl(fonteUrl)) return [];
		const moeda = clip(item.moeda, 3)?.toUpperCase() ?? null;
		const imagemUrl = item.imagemUrl?.trim() && isPublicResearchUrl(item.imagemUrl.trim()) ? item.imagemUrl.trim() : null;
		const preco = typeof item.preco === "number" && Number.isFinite(item.preco) && item.preco >= 0 && item.preco < 1e11 ? item.preco : null;
		return [
			{
				nome,
				descricao: clip(item.descricao, 1500),
				categoria: clip(item.categoria, 120),
				preco,
				moeda: moeda && /^[A-Z]{3}$/.test(moeda) ? moeda : null,
				imagemUrl,
				fonteUrl,
			},
		];
	});
	return {
		nome: clip(raw.nome, 200) ?? fallbackName.slice(0, 200),
		identidadeConfirmada: raw.identidadeConfirmada,
		observacoes: (raw.observacoes ?? "").trim().slice(0, 1500),
		dados: dados.slice(0, 25),
		catalogo: catalogo.slice(0, 20),
	};
}

/**
 * O que o modelo devolve para um áudio de respostas: a transcrição e as linhas por bloco. Solto de
 * propósito (sem limites nem textos obrigatórios); `cleanVoiceBlocks` filtra e limita depois.
 */
export const VoiceAnswerResultSchema = z.object(
	{
		transcricao: z.string(errors("Transcrição")).nullable().optional(),
		blocos: z
			.array(
				z.object(
					{
						titulo: z.string(errors("Título do bloco")),
						linhas: z
							.array(z.string(errors("Informação")), errors("Informações"))
							.nullable()
							.optional(),
					},
					errors("Bloco"),
				),
				errors("Blocos"),
			)
			.nullable()
			.optional(),
	},
	errors("Respostas por áudio"),
);
export type TVoiceAnswerResult = z.infer<typeof VoiceAnswerResultSchema>;
