import { z } from "zod";
import { WeekdayEnum } from "./enums";

/*
 * Formato de `lookups.dados`: uma união discriminada por `tipo`. Só dados públicos, já tratados
 * (depois do filtro de privacidade): nunca a resposta crua de um provedor, nunca dados de tenant.
 * Uma linha que não passa no schema do seu tipo é tratada como ausente e consultada de novo.
 */

const errors = (label: string) => ({ required_error: `${label} não informado.`, invalid_type_error: `Tipo inválido para ${label.toLowerCase()}.` });
const str = (label: string) => z.string(errors(label));
const nullableStr = (label: string) => z.string(errors(label)).nullable();
const num = (label: string) => z.number(errors(label));

const ActivitySchema = z.object({ codigo: str("Código da atividade"), descricao: str("Descrição da atividade") }, errors("Atividade"));
/** Cadastro da Receita, sem sócios nem capital social. */
export const CnpjCompanySchema = z.object(
	{
		cnpj: str("CNPJ").regex(/^\d{14}$/, "CNPJ com 14 dígitos."),
		razaoSocial: str("Razão social"),
		nomeFantasia: nullableStr("Nome fantasia"),
		situacao: nullableStr("Situação"),
		matriz: z.boolean(errors("Matriz")).nullable(),
		endereco: nullableStr("Endereço"),
		cep: nullableStr("CEP"),
		cidade: nullableStr("Cidade"),
		uf: nullableStr("UF"),
		abertura: nullableStr("Abertura"),
		naturezaJuridica: nullableStr("Natureza jurídica"),
		porte: nullableStr("Porte"),
		atividadePrincipal: ActivitySchema.nullable(),
		atividadesSecundarias: z.array(ActivitySchema, errors("Atividades secundárias")),
	},
	errors("Empresa na Receita"),
);

const OpeningDaySchema = z.object(
	{
		dia: WeekdayEnum,
		fechado: z.boolean(errors("Fechado")),
		vinteQuatroHoras: z.boolean(errors("24 horas")),
		intervalos: z.array(z.object({ abre: str("Abertura"), fecha: str("Fechamento") }, errors("Intervalo")), errors("Intervalos")),
	},
	errors("Dia de funcionamento"),
);
/** Lugar do Google Maps como a pesquisa usa (sem avaliações nem avaliadores). */
export const ResearchPlaceSchema = z.object(
	{
		placeId: str("Lugar"),
		nome: str("Nome"),
		categorias: z.array(str("Categoria"), errors("Categorias")),
		endereco: nullableStr("Endereço"),
		telefone: nullableStr("Telefone"),
		site: nullableStr("Site"),
		descricao: nullableStr("Descrição"),
		nota: num("Nota").nullable(),
		avaliacoes: num("Avaliações").nullable(),
		horarios: z.array(OpeningDaySchema, errors("Horários")).nullable(),
		latitude: num("Latitude").nullable(),
		longitude: num("Longitude").nullable(),
		fotoUrl: nullableStr("Foto"),
		fechado: z.boolean(errors("Fechado")),
		mapsUrl: str("URL do Maps"),
		dataId: nullableStr("Identificador do Google").optional(),
	},
	errors("Lugar"),
);

/** Fonte citável da pesquisa (página, post, cardápio…). */
export const ResearchPageSchema = z.object(
	{
		url: str("URL"),
		titulo: str("Título"),
		texto: z.string(errors("Texto")),
		imagemUrl: nullableStr("Imagem"),
		imagens: z.array(str("Imagem"), errors("Imagens")),
		links: z.array(str("Link"), errors("Links")),
		publicadoEm: nullableStr("Publicação").optional(),
		tipoFonte: z
			.enum(
				["WEB", "INSTAGRAM_PERFIL", "INSTAGRAM_POST", "INSTAGRAM_DESTAQUE", "GOOGLE_MAPS", "GOOGLE_MAPS_CARDAPIO", "GOOGLE_MAPS_FOTOS"],
				errors("Tipo de fonte"),
			)
			.optional(),
		video: z.boolean(errors("Vídeo")).optional(),
	},
	errors("Fonte"),
);

const CatalogItemSchema = z.object(
	{
		nome: str("Nome do item"),
		descricao: nullableStr("Descrição"),
		categoria: nullableStr("Categoria"),
		preco: num("Preço").nullable(),
		moeda: nullableStr("Moeda"),
		imagemUrl: nullableStr("Imagem"),
		fonteUrl: str("Fonte"),
	},
	errors("Item"),
);

export const LookupDataSchema = z.discriminatedUnion("tipo", [
	z.object({ tipo: z.literal("RECEITA_CNPJ"), empresa: CnpjCompanySchema }),
	z.object({ tipo: z.literal("MAPS_LUGAR"), lugar: ResearchPlaceSchema }),
	z.object({ tipo: z.literal("MAPS_CARDAPIO"), pagina: ResearchPageSchema, itens: z.array(CatalogItemSchema, errors("Itens")) }),
	/** Só o texto das perguntas de clientes (sem autor, data nem respostas). */
	z.object({ tipo: z.literal("GOOGLE_PERGUNTAS"), perguntas: z.array(str("Pergunta"), errors("Perguntas")) }),
	/** Links de saída de uma página aberta no navegador (agregadores). */
	z.object({ tipo: z.literal("PAGINA_LINKS"), url: str("URL"), texto: z.string(errors("Texto")), links: z.array(str("Link"), errors("Links")) }),
	/** Fala de um vídeo publicado (reel). */
	z.object({ tipo: z.literal("INSTAGRAM_TRANSCRICAO"), texto: str("Transcrição") }),
	/** Texto comercial lido nas imagens de um destaque. */
	z.object({ tipo: z.literal("INSTAGRAM_DESTAQUE_LEITURA"), texto: str("Leitura") }),
	/** Texto comercial lido nas fotos que a empresa publicou no Google Maps. */
	z.object({ tipo: z.literal("MAPS_FOTOS_LEITURA"), texto: str("Leitura") }),
]);
export type TLookupData = z.infer<typeof LookupDataSchema>;
export type TLookupDataFor<T extends TLookupData["tipo"]> = Extract<TLookupData, { tipo: T }>;
