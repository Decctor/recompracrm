import { listAllowedExportFields, normalizeExportFieldSelection, type TExportFieldDefinition, type TExportFieldGroup } from "@/lib/exportations/field-catalog";
import { formatDateAsLocale } from "@/lib/formatting";
import { canViewInventory } from "@/lib/permissions/inventory";
import { canViewCosts } from "@/lib/permissions/sensitive-data";
import type { TProductExportScopeEnum } from "@/schemas/enums";
import type { TOrganizationMemberPermissions } from "@/schemas/organizations";

/**
 * Catálogo da exportação de produtos: todos os campos que a planilha sabe produzir, para avaliação
 * de catálogo, comercial e estoque. As abas Produtos e Estoque usam o mesmo catálogo e a mesma rota;
 * mudam só os campos que vêm marcados (`PRODUCT_EXPORT_PRESETS`) e o formato da planilha:
 *
 * - **PRODUTOS**: uma linha por produto (aba "Produtos") e uma por variante (aba "Variantes", só
 *   com os campos que existem na variante).
 * - **ESTOQUE**: uma linha por SKU (aba "Estoque"). Produto com variantes ativas vira uma linha por
 *   variante; produto sem variantes, uma linha própria. É a unidade de contagem e de reposição.
 *
 * Cada campo declara de qual parte do cálculo depende (`sources`): o servidor só calcula as partes
 * pedidas, então exportar "código + saldo" não paga por vendas, reposição ou lotes.
 */

// ---------------------------------------------------------------------------------------------
// Registro exportado (o que a rota devolve)
// ---------------------------------------------------------------------------------------------

type TDateValue = string | Date | null;

export type TProductExportSalesStats = {
	vendasValorTotal: number;
	vendasQtdeTotal: number;
	/** `null` para quem não vê custos. */
	vendasCustoTotal: number | null;
	dataPrimeiraVenda: TDateValue;
	dataUltimaVenda: TDateValue;
	/** Só no produto: a curva é do conjunto de produtos. */
	curvaABC?: "A" | "B" | "C" | null;
};

export type TProductExportStock = {
	/** Saldo efetivo; `null` sem rastreamento (não há saldo a afirmar). */
	saldo: number | null;
	/** Saldo × custo; `null` sem rastreamento ou para quem não vê custos. */
	valorEstoqueCusto: number | null;
	valorEstoqueVenda: number | null;
};

export type TProductExportMovement = { entradas: number; saidas: number };

export type TProductExportReplenishment = {
	consumoMedioDia: number;
	/** `null` sem consumo: o saldo não acaba. */
	coberturaDias: number | null;
	giro: number | null;
	prazoReposicaoDias: number;
	prazoReposicaoOrigem: "COMPRAS" | "PADRAO";
	estoqueSeguranca: number;
	pontoPedido: number;
	sugestao: number;
	abaixoPontoPedido: boolean;
	dataUltimaEntrada: TDateValue;
	dataUltimaSaida: TDateValue;
	/** Desde a última saída de consumo ou, sem nenhuma, desde o cadastro. */
	diasSemSaida: number;
};

export type TProductExportLots = {
	lotesAtivos: number;
	proximaValidade: TDateValue;
	diasAteValidade: number | null;
	quantidadeVencendo30Dias: number;
	quantidadeVencida: number;
};

export type TProductExportFiscalProfile = {
	ncm: string;
	exTipi: string | null;
	cest: string | null;
	cfopPadrao: string | null;
	origemMercadoria: string;
	unidadeComercial: string;
	codigoBeneficioFiscal: string | null;
	grupoTributario: string | null;
};

/**
 * Partes calculadas. Ausente = não pedida; `null` = pedida, mas não se aplica (ex.: reposição de
 * item sem rastreamento).
 */
type TProductExportMetrics = {
	estatisticas?: TProductExportSalesStats;
	estoque?: TProductExportStock;
	movimentacao?: TProductExportMovement | null;
	reposicao?: TProductExportReplenishment | null;
	lotes?: TProductExportLots | null;
	/** Na variante: o perfil próprio ou, sem ele, o do produto. */
	perfilFiscal?: TProductExportFiscalProfile | null;
};

type TProductExportItem = TProductExportMetrics & {
	codigoBarras: string | null;
	precoVenda: number | null;
	/** Ausente para quem não vê custos. */
	precoCusto?: number | null;
	quantidade: number | null;
	ativo: boolean | null;
	rastreamentoEstoqueAtivo: boolean | null;
};

export type TProductExportVariant = TProductExportItem & {
	id: string;
	nome: string;
	codigo: string | null;
};

export type TProductExportEntry = TProductExportItem & {
	id: string;
	codigo: string;
	nome: string;
	descricao: string | null;
	grupo: string;
	tipo: string;
	unidade: string;
	vendavel: boolean | null;
	/** Ausente sem acesso fiscal. */
	ncm?: string | null;
	/** Ausente sem acesso a compras. */
	fornecedorPrincipal?: { id: string; nome: string | null } | null;
	dataInsercao: TDateValue;
	dataAtualizacao: TDateValue;
	dataUltimaSincronizacao: TDateValue;
	variantes: TProductExportVariant[];
};

// ---------------------------------------------------------------------------------------------
// Permissões e partes do cálculo
// ---------------------------------------------------------------------------------------------

export type TProductExportPermission = "custos" | "fiscal" | "fornecedores" | "estoque";
export type TProductExportPermissions = Record<TProductExportPermission, boolean>;

/**
 * Quem vê o quê. `estoque` é o módulo de estoque (ERP + `estoque.visualizar`): movimentação,
 * reposição e lotes vêm do livro-razão, que só existe nele. Saldo e rastreamento são do cadastro e
 * ficam para todos.
 */
export function resolveProductExportPermissions({ permissoes, erp }: { permissoes: TOrganizationMemberPermissions; erp: boolean }): TProductExportPermissions {
	return {
		custos: canViewCosts(permissoes),
		fiscal: erp && !!permissoes.fiscal.visualizar,
		fornecedores: !!permissoes.compras.visualizar,
		estoque: erp && canViewInventory(permissoes),
	};
}

export type TProductExportSource = "VENDAS" | "ESTOQUE" | "MOVIMENTACAO" | "REPOSICAO" | "LOTES" | "FISCAL" | "FORNECEDOR";

// ---------------------------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------------------------

export type TProductExportGroupKey = "CADASTRO" | "PRECO" | "VENDAS" | "ESTOQUE" | "REPOSICAO" | "LOTES" | "FORNECEDOR" | "FISCAL" | "DATAS";

export const PRODUCT_EXPORT_GROUPS: TExportFieldGroup<TProductExportGroupKey>[] = [
	{ key: "CADASTRO", label: "Cadastro" },
	{ key: "PRECO", label: "Preço e margem" },
	{ key: "VENDAS", label: "Vendas no período", description: "Vendas confirmadas no período e nos filtros de venda da tela." },
	{ key: "ESTOQUE", label: "Estoque" },
	{ key: "REPOSICAO", label: "Giro e reposição", description: "Consumo dos últimos 30 dias, sem saídas atípicas; prazo pelas últimas compras recebidas." },
	{ key: "LOTES", label: "Lotes e validade", description: "Lotes ativos com saldo." },
	{ key: "FORNECEDOR", label: "Fornecedor" },
	{ key: "FISCAL", label: "Fiscal", description: "Perfil fiscal ativo. A variante sem perfil próprio usa o do produto." },
	{ key: "DATAS", label: "Datas" },
];

type TCell = string | number | null;
type TItemGetter = (item: TProductExportItem, product: TProductExportEntry) => TCell;

export type TProductExportField = TExportFieldDefinition<TProductExportGroupKey, TProductExportPermission> & {
	sources?: TProductExportSource[];
	product: (product: TProductExportEntry) => TCell;
	/**
	 * Valor na linha da variante: uma função lê a própria variante; `"inherit"` repete o do produto
	 * (atributo do cadastro, como grupo); ausente = o campo só existe no produto (fica vazio na linha
	 * da variante e fora da aba Variantes).
	 */
	variant?: ((variant: TProductExportVariant, product: TProductExportEntry) => TCell) | "inherit";
};

const yesNo = (value: boolean | null | undefined) => (value == null ? null : value ? "Sim" : "Não");
const dateTime = (value: TDateValue | undefined) => (value ? formatDateAsLocale(value, true) : null);
const dateOnly = (value: TDateValue | undefined) => (value ? formatDateAsLocale(value, false) : null);
const round = (value: number | null | undefined, digits = 2) => {
	if (value == null || !Number.isFinite(value)) return null;
	const factor = 10 ** digits;
	return Math.round(value * factor) / factor;
};
/** Razão em pontos percentuais (35,42 = 35,42%). */
const percent = (numerator: number | null | undefined, denominator: number | null | undefined) =>
	numerator == null || !denominator ? null : round((numerator / denominator) * 100);

/** Custo do item: a variante sem custo próprio usa o do produto (mesma regra do valor em estoque). */
const unitCost = (item: TProductExportItem, product: TProductExportEntry) => item.precoCusto ?? product.precoCusto ?? null;

/** Mesmo valor lido do item, no produto e na variante. */
function item(get: TItemGetter): Pick<TProductExportField, "product" | "variant"> {
	return { product: (product) => get(product, product), variant: (variant, product) => get(variant, product) };
}

function field(definition: TProductExportField) {
	return definition;
}

export const PRODUCT_EXPORT_FIELDS: TProductExportField[] = [
	// Cadastro
	field({ key: "codigoBarras", label: "CÓDIGO DE BARRAS", group: "CADASTRO", ...item((i) => i.codigoBarras ?? null) }),
	field({ key: "descricao", label: "DESCRIÇÃO", group: "CADASTRO", product: (p) => p.descricao ?? null, variant: "inherit" }),
	field({ key: "grupo", label: "GRUPO", group: "CADASTRO", product: (p) => p.grupo, variant: "inherit" }),
	field({ key: "tipo", label: "TIPO", group: "CADASTRO", product: (p) => p.tipo, variant: "inherit" }),
	field({ key: "unidade", label: "UNIDADE", group: "CADASTRO", product: (p) => p.unidade, variant: "inherit" }),
	field({ key: "ativo", label: "ATIVO", group: "CADASTRO", ...item((i) => yesNo(i.ativo)) }),
	field({
		key: "vendavel",
		label: "VENDÁVEL",
		group: "CADASTRO",
		description: "Não = uso interno (insumo, material de consumo).",
		product: (p) => yesNo(p.vendavel),
		variant: "inherit",
	}),

	// Preço e margem
	field({ key: "precoVenda", label: "PREÇO DE VENDA", group: "PRECO", ...item((i) => i.precoVenda) }),
	field({
		key: "precoCusto",
		label: "PREÇO DE CUSTO",
		group: "PRECO",
		requires: "custos",
		description: "A variante sem custo próprio usa o do produto.",
		...item((i, p) => unitCost(i, p)),
	}),
	field({
		key: "margemBruta",
		label: "MARGEM BRUTA (%)",
		group: "PRECO",
		requires: "custos",
		description: "(Preço − custo) ÷ preço, pelo cadastro.",
		...item((i, p) => {
			const cost = unitCost(i, p);
			return cost == null || i.precoVenda == null ? null : percent(i.precoVenda - cost, i.precoVenda);
		}),
	}),
	field({
		key: "markup",
		label: "MARKUP",
		group: "PRECO",
		requires: "custos",
		description: "Preço ÷ custo, pelo cadastro.",
		...item((i, p) => {
			const cost = unitCost(i, p);
			return cost && i.precoVenda != null ? round(i.precoVenda / cost) : null;
		}),
	}),

	// Vendas no período
	field({
		key: "vendasValor",
		label: "VALOR VENDIDO NO PERÍODO",
		group: "VENDAS",
		periodic: true,
		sources: ["VENDAS"],
		...item((i) => round(i.estatisticas?.vendasValorTotal)),
	}),
	field({
		key: "vendasQtde",
		label: "QUANTIDADE VENDIDA NO PERÍODO",
		group: "VENDAS",
		periodic: true,
		sources: ["VENDAS"],
		...item((i) => round(i.estatisticas?.vendasQtdeTotal, 3)),
	}),
	field({
		key: "precoMedio",
		label: "PREÇO MÉDIO PRATICADO",
		group: "VENDAS",
		periodic: true,
		sources: ["VENDAS"],
		description: "Valor vendido ÷ quantidade: compare com o preço de tabela para ver o desconto real.",
		...item((i) => (i.estatisticas?.vendasQtdeTotal ? round(i.estatisticas.vendasValorTotal / i.estatisticas.vendasQtdeTotal) : null)),
	}),
	field({
		key: "vendasCusto",
		label: "CUSTO DAS VENDAS NO PERÍODO",
		group: "VENDAS",
		periodic: true,
		requires: "custos",
		sources: ["VENDAS"],
		...item((i) => round(i.estatisticas?.vendasCustoTotal)),
	}),
	field({
		key: "margemVendas",
		label: "MARGEM DAS VENDAS (%)",
		group: "VENDAS",
		periodic: true,
		requires: "custos",
		sources: ["VENDAS"],
		description: "(Valor vendido − custo das vendas) ÷ valor vendido.",
		...item((i) => {
			const stats = i.estatisticas;
			if (!stats || stats.vendasCustoTotal == null) return null;
			return percent(stats.vendasValorTotal - stats.vendasCustoTotal, stats.vendasValorTotal);
		}),
	}),
	field({
		key: "curvaABC",
		label: "CURVA ABC",
		group: "VENDAS",
		periodic: true,
		sources: ["VENDAS"],
		description: "Por faturamento no período. Na aba Estoque, entre os produtos rastreados.",
		product: (p) => p.estatisticas?.curvaABC ?? null,
	}),
	field({
		key: "primeiraVenda",
		label: "PRIMEIRA VENDA NO PERÍODO",
		group: "VENDAS",
		periodic: true,
		sources: ["VENDAS"],
		...item((i) => dateTime(i.estatisticas?.dataPrimeiraVenda)),
	}),
	field({
		key: "ultimaVenda",
		label: "ÚLTIMA VENDA NO PERÍODO",
		group: "VENDAS",
		periodic: true,
		sources: ["VENDAS"],
		...item((i) => dateTime(i.estatisticas?.dataUltimaVenda)),
	}),

	// Estoque
	field({ key: "rastreamento", label: "RASTREAMENTO DE ESTOQUE", group: "ESTOQUE", ...item((i) => yesNo(i.rastreamentoEstoqueAtivo)) }),
	field({
		key: "saldo",
		label: "SALDO EM ESTOQUE",
		group: "ESTOQUE",
		sources: ["ESTOQUE"],
		description: "No produto com variantes, a soma das variantes rastreadas. Vazio sem rastreamento.",
		...item((i) => round(i.estoque?.saldo, 3)),
	}),
	field({
		key: "quantidadeCadastro",
		label: "QUANTIDADE NO CADASTRO",
		group: "ESTOQUE",
		description: "O número gravado no cadastro, mesmo sem rastreamento (ex.: vindo da integração).",
		...item((i) => round(i.quantidade, 3)),
	}),
	field({
		key: "valorEstoqueCusto",
		label: "VALOR EM ESTOQUE (CUSTO)",
		group: "ESTOQUE",
		requires: "custos",
		sources: ["ESTOQUE"],
		...item((i) => round(i.estoque?.valorEstoqueCusto)),
	}),
	field({
		key: "valorEstoqueVenda",
		label: "VALOR EM ESTOQUE (VENDA)",
		group: "ESTOQUE",
		sources: ["ESTOQUE"],
		description: "Saldo × preço de venda: quanto o estoque vale na prateleira.",
		...item((i) => round(i.estoque?.valorEstoqueVenda)),
	}),
	field({
		key: "entradas",
		label: "ENTRADAS NO PERÍODO",
		group: "ESTOQUE",
		periodic: true,
		requires: "estoque",
		sources: ["MOVIMENTACAO"],
		...item((i) => (i.movimentacao ? round(i.movimentacao.entradas, 3) : null)),
	}),
	field({
		key: "saidas",
		label: "SAÍDAS NO PERÍODO",
		group: "ESTOQUE",
		periodic: true,
		requires: "estoque",
		sources: ["MOVIMENTACAO"],
		...item((i) => (i.movimentacao ? round(i.movimentacao.saidas, 3) : null)),
	}),

	// Giro e reposição
	field({
		key: "consumoMedioDia",
		label: "CONSUMO MÉDIO DIÁRIO",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		description: "Últimos 30 dias, sem saídas atípicas (uma grande venda não infla a média).",
		...item((i) => round(i.reposicao?.consumoMedioDia, 3)),
	}),
	field({
		key: "coberturaDias",
		label: "COBERTURA (DIAS)",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		description: "Saldo ÷ consumo diário. Vazio sem consumo.",
		...item((i) => round(i.reposicao?.coberturaDias, 1)),
	}),
	field({
		key: "giro",
		label: "GIRO NO PERÍODO",
		group: "REPOSICAO",
		periodic: true,
		requires: "estoque",
		sources: ["REPOSICAO"],
		description: "Saídas ÷ saldo médio, do início do período até hoje.",
		...item((i) => round(i.reposicao?.giro)),
	}),
	field({
		key: "prazoReposicao",
		label: "PRAZO DE REPOSIÇÃO (DIAS)",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		...item((i) => i.reposicao?.prazoReposicaoDias ?? null),
	}),
	field({
		key: "prazoReposicaoOrigem",
		label: "ORIGEM DO PRAZO",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		description: "Compras: média das últimas compras recebidas. Padrão: 7 dias, sem compras com data de pedido.",
		...item((i) => (i.reposicao ? (i.reposicao.prazoReposicaoOrigem === "COMPRAS" ? "Compras" : "Padrão") : null)),
	}),
	field({
		key: "estoqueSeguranca",
		label: "ESTOQUE DE SEGURANÇA",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		...item((i) => i.reposicao?.estoqueSeguranca ?? null),
	}),
	field({
		key: "pontoPedido",
		label: "PONTO DE PEDIDO",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		description: "Consumo × prazo + segurança: com o saldo nesse ponto, é hora de comprar.",
		...item((i) => i.reposicao?.pontoPedido ?? null),
	}),
	field({
		key: "abaixoPontoPedido",
		label: "ABAIXO DO PONTO DE PEDIDO",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		...item((i) => yesNo(i.reposicao?.abaixoPontoPedido)),
	}),
	field({
		key: "compraSugerida",
		label: "COMPRA SUGERIDA",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		description: "Cobre o prazo de reposição e mais 15 dias de consumo, descontado o saldo.",
		...item((i) => i.reposicao?.sugestao ?? null),
	}),
	field({
		key: "ultimaEntrada",
		label: "ÚLTIMA ENTRADA",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		description: "Compra, devolução ou produção.",
		...item((i) => dateTime(i.reposicao?.dataUltimaEntrada)),
	}),
	field({
		key: "ultimaSaida",
		label: "ÚLTIMA SAÍDA",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		description: "Venda, baixa ou insumo de produção.",
		...item((i) => dateTime(i.reposicao?.dataUltimaSaida)),
	}),
	field({
		key: "diasSemSaida",
		label: "DIAS SEM SAÍDA",
		group: "REPOSICAO",
		requires: "estoque",
		sources: ["REPOSICAO"],
		description: "Desde a última saída ou, sem nenhuma, desde o cadastro.",
		...item((i) => i.reposicao?.diasSemSaida ?? null),
	}),

	// Lotes e validade
	field({ key: "lotesAtivos", label: "LOTES ATIVOS", group: "LOTES", requires: "estoque", sources: ["LOTES"], ...item((i) => i.lotes?.lotesAtivos ?? null) }),
	field({
		key: "proximaValidade",
		label: "PRÓXIMA VALIDADE",
		group: "LOTES",
		requires: "estoque",
		sources: ["LOTES"],
		description: "A do primeiro lote a vencer (FEFO), sem contar os vencidos.",
		...item((i) => dateOnly(i.lotes?.proximaValidade)),
	}),
	field({
		key: "diasAteValidade",
		label: "DIAS ATÉ A VALIDADE",
		group: "LOTES",
		requires: "estoque",
		sources: ["LOTES"],
		...item((i) => i.lotes?.diasAteValidade ?? null),
	}),
	field({
		key: "quantidadeVencendo30Dias",
		label: "QUANTIDADE A VENCER EM 30 DIAS",
		group: "LOTES",
		requires: "estoque",
		sources: ["LOTES"],
		...item((i) => (i.lotes ? round(i.lotes.quantidadeVencendo30Dias, 3) : null)),
	}),
	field({
		key: "quantidadeVencida",
		label: "QUANTIDADE VENCIDA",
		group: "LOTES",
		requires: "estoque",
		sources: ["LOTES"],
		description: "Em lotes ainda ativos, com saldo e validade passada.",
		...item((i) => (i.lotes ? round(i.lotes.quantidadeVencida, 3) : null)),
	}),

	// Fornecedor
	field({
		key: "fornecedorPrincipal",
		label: "FORNECEDOR PRINCIPAL",
		group: "FORNECEDOR",
		requires: "fornecedores",
		sources: ["FORNECEDOR"],
		product: (p) => p.fornecedorPrincipal?.nome ?? null,
		variant: "inherit",
	}),

	// Fiscal
	field({ key: "ncmCadastro", label: "NCM DO CADASTRO", group: "FISCAL", requires: "fiscal", sources: ["FISCAL"], product: (p) => p.ncm ?? null, variant: "inherit" }),
	field({ key: "ncm", label: "NCM", group: "FISCAL", requires: "fiscal", sources: ["FISCAL"], ...item((i) => i.perfilFiscal?.ncm ?? null) }),
	field({ key: "exTipi", label: "EX TIPI", group: "FISCAL", requires: "fiscal", sources: ["FISCAL"], ...item((i) => i.perfilFiscal?.exTipi ?? null) }),
	field({ key: "cest", label: "CEST", group: "FISCAL", requires: "fiscal", sources: ["FISCAL"], ...item((i) => i.perfilFiscal?.cest ?? null) }),
	field({ key: "cfopPadrao", label: "CFOP PADRÃO", group: "FISCAL", requires: "fiscal", sources: ["FISCAL"], ...item((i) => i.perfilFiscal?.cfopPadrao ?? null) }),
	field({
		key: "origemMercadoria",
		label: "ORIGEM DA MERCADORIA",
		group: "FISCAL",
		requires: "fiscal",
		sources: ["FISCAL"],
		...item((i) => i.perfilFiscal?.origemMercadoria.replaceAll("_", " ") ?? null),
	}),
	field({
		key: "unidadeComercial",
		label: "UNIDADE COMERCIAL",
		group: "FISCAL",
		requires: "fiscal",
		sources: ["FISCAL"],
		...item((i) => i.perfilFiscal?.unidadeComercial ?? null),
	}),
	field({
		key: "codigoBeneficioFiscal",
		label: "CÓDIGO DE BENEFÍCIO FISCAL",
		group: "FISCAL",
		requires: "fiscal",
		sources: ["FISCAL"],
		...item((i) => i.perfilFiscal?.codigoBeneficioFiscal ?? null),
	}),
	field({
		key: "grupoTributario",
		label: "GRUPO TRIBUTÁRIO",
		group: "FISCAL",
		requires: "fiscal",
		sources: ["FISCAL"],
		...item((i) => i.perfilFiscal?.grupoTributario ?? null),
	}),

	// Datas
	field({ key: "dataInsercao", label: "DATA DE CADASTRO", group: "DATAS", product: (p) => dateTime(p.dataInsercao), variant: "inherit" }),
	field({ key: "dataAtualizacao", label: "ÚLTIMA ALTERAÇÃO", group: "DATAS", product: (p) => dateTime(p.dataAtualizacao), variant: "inherit" }),
	field({
		key: "dataUltimaSincronizacao",
		label: "ÚLTIMA SINCRONIZAÇÃO",
		group: "DATAS",
		description: "Com a integração de origem.",
		product: (p) => dateTime(p.dataUltimaSincronizacao),
		variant: "inherit",
	}),
];

/** Campos marcados ao abrir a exportação de cada aba. */
export const PRODUCT_EXPORT_PRESETS: Record<TProductExportScopeEnum, string[]> = {
	PRODUTOS: [
		"codigoBarras",
		"grupo",
		"tipo",
		"unidade",
		"ativo",
		"vendavel",
		"precoVenda",
		"precoCusto",
		"margemBruta",
		"vendasValor",
		"vendasQtde",
		"vendasCusto",
		"margemVendas",
		"curvaABC",
		"ultimaVenda",
		"saldo",
		"fornecedorPrincipal",
	],
	ESTOQUE: [
		"grupo",
		"unidade",
		"rastreamento",
		"saldo",
		"precoCusto",
		"valorEstoqueCusto",
		"consumoMedioDia",
		"coberturaDias",
		"pontoPedido",
		"abaixoPontoPedido",
		"compraSugerida",
		"ultimaEntrada",
		"ultimaSaida",
		"diasSemSaida",
		"proximaValidade",
	],
};

/** Campos permitidos para essas permissões. */
export function listAllowedProductExportFields(permissions: TProductExportPermissions) {
	return listAllowedExportFields(PRODUCT_EXPORT_FIELDS, permissions);
}

/** Escolha válida: só campos permitidos, na ordem do catálogo. */
export function normalizeProductExportFields(keys: Iterable<string>, permissions: TProductExportPermissions) {
	return normalizeExportFieldSelection(listAllowedProductExportFields(permissions), keys);
}

/** Campos marcados por padrão na aba, entre os permitidos. */
export function resolveProductExportPreset(scope: TProductExportScopeEnum, permissions: TProductExportPermissions) {
	return normalizeProductExportFields(PRODUCT_EXPORT_PRESETS[scope], permissions);
}

/** Partes do cálculo que os campos escolhidos exigem. */
export function resolveProductExportSources(keys: readonly string[]) {
	const wanted = new Set(keys);
	const sources = new Set<TProductExportSource>();
	for (const exportField of PRODUCT_EXPORT_FIELDS) {
		if (!wanted.has(exportField.key)) continue;
		for (const source of exportField.sources ?? []) sources.add(source);
	}
	return sources;
}

export function getProductExportField(key: string) {
	return PRODUCT_EXPORT_FIELDS.find((exportField) => exportField.key === key);
}
