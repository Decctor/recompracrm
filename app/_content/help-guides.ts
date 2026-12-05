import type { TCashbackProgramTerminologyEnum } from "@/schemas/enums";

/**
 * Guias de ajuda: o material que o app oferece no ponto em que a tarefa acontece (o botão GUIA da
 * tela, o estado vazio, o aviso antes de uma decisão) e que a Central de Ajuda (`/help`) lista.
 *
 * Um guia é um assunto ("Recontar o estoque"), não um arquivo: pode ter um PDF para imprimir, um
 * vídeo e uma página de tutorial, e quem aponta para ele não precisa saber quais existem. Adicionar
 * um vídeo a um guia é acrescentar um material aqui; nenhuma tela muda.
 *
 * Os PDFs saem do recompracrm-studio (`productions/guides/`): `build.mjs` imprime, `publish.mjs` sobe
 * para o Storage (`files/public/guides/<conjunto>/<guia>-<edição>.pdf`, sempre o mesmo caminho) e
 * imprime a URL e o número de páginas. Publicar uma versão nova é rodar o `publish.mjs` e atualizar
 * `atualizadoEm` aqui — a data também entra na URL (`?v=`) e evita que o navegador ou a CDN sirvam o
 * arquivo antigo.
 */

/** Um material com `terminologia` vale só para programas nessa terminologia: o guia do balcão em pontos mostra pontos e CPF, não reais. */
type THelpGuideMaterialBase = { terminologia?: TCashbackProgramTerminologyEnum };

export type THelpGuideMaterial = THelpGuideMaterialBase &
	(
		| { tipo: "PDF"; url: string; paginas: number }
		| {
				tipo: "VIDEO";
				// MUX para os vídeos hospedados como os da comunidade; ARQUIVO para um MP4 servido direto (Storage).
				fonte: { provedor: "MUX"; playbackId: string } | { provedor: "ARQUIVO"; url: string };
				duracaoSegundos: number;
		  }
		// Uma página com o passo a passo: um tutorial da Central de Ajuda (`/help/<slug>`) ou um endereço externo.
		| { tipo: "PAGINA"; href: string; tempoLeitura?: string }
	);

export type THelpGuideModule = "ESTOQUE" | "PONTO_DE_INTERACAO";

export type THelpGuide = {
	modulo: THelpGuideModule;
	titulo: string;
	/** Uma frase: o que a pessoa consegue fazer depois de ler. */
	descricao: string;
	/** AAAA-MM-DD da versão publicada. Muda junto com o arquivo. */
	atualizadoEm: string;
	materiais: THelpGuideMaterial[];
};

export const HELP_GUIDE_MODULE_LABELS: Record<THelpGuideModule, string> = {
	ESTOQUE: "Estoque",
	PONTO_DE_INTERACAO: "Ponto de Interação",
};

const STORAGE_GUIDES = "https://wawrqfehfafrrnfsycgs.supabase.co/storage/v1/object/public/files/public/guides";

// A ordem aqui é a ordem da Central de Ajuda dentro de cada módulo.
export const HELP_GUIDES = {
	"estoque-acompanhar": {
		modulo: "ESTOQUE",
		titulo: "Acompanhar o estoque",
		descricao: "Saldo, entradas e saídas de cada produto, como ativar o rastreamento e onde ver o histórico de movimentações.",
		atualizadoEm: "2026-12-02",
		materiais: [{ tipo: "PDF", url: `${STORAGE_GUIDES}/estoque/acompanhar-padrao.pdf`, paginas: 3 }],
	},
	"estoque-vendas": {
		modulo: "ESTOQUE",
		titulo: "Saída automática nas vendas",
		descricao: "Como as vendas baixam o estoque na entrega, o que volta numa devolução e a baixa pela ficha técnica.",
		atualizadoEm: "2026-12-02",
		materiais: [{ tipo: "PDF", url: `${STORAGE_GUIDES}/estoque/vendas-padrao.pdf`, paginas: 3 }],
	},
	"estoque-compras": {
		modulo: "ESTOQUE",
		titulo: "Entrada pelas compras",
		descricao: "O destino de cada item da compra, o recebimento que dá entrada no estoque e os lotes com validade.",
		atualizadoEm: "2026-12-02",
		materiais: [{ tipo: "PDF", url: `${STORAGE_GUIDES}/estoque/compras-padrao.pdf`, paginas: 3 }],
	},
	"estoque-producao": {
		modulo: "ESTOQUE",
		titulo: "Produção: insumos e produto",
		descricao: "Pesar e concluir uma produção: os insumos saem do estoque, o produto entra com lote e etiqueta.",
		atualizadoEm: "2026-12-02",
		materiais: [{ tipo: "PDF", url: `${STORAGE_GUIDES}/estoque/producao-padrao.pdf`, paginas: 3 }],
	},
	"estoque-movimentacao-manual": {
		modulo: "ESTOQUE",
		titulo: "Lançar uma movimentação manual",
		descricao: "Registrar uma entrada ou saída fora das vendas e compras, com motivo, data e lote.",
		atualizadoEm: "2026-12-02",
		materiais: [{ tipo: "PDF", url: `${STORAGE_GUIDES}/estoque/manual-padrao.pdf`, paginas: 3 }],
	},
	"estoque-recontagem": {
		modulo: "ESTOQUE",
		titulo: "Recontar o estoque",
		descricao: "Informar o que foi contado na prateleira e aplicar os ajustes de uma vez, com motivo.",
		atualizadoEm: "2026-12-02",
		materiais: [{ tipo: "PDF", url: `${STORAGE_GUIDES}/estoque/recontagem-padrao.pdf`, paginas: 2 }],
	},
	"poi-consultar-cliente": {
		modulo: "PONTO_DE_INTERACAO",
		titulo: "Consultar um cliente",
		descricao: "Ver no balcão o saldo, os benefícios e o histórico de um cliente antes de lançar uma transação.",
		atualizadoEm: "2026-12-01",
		materiais: [
			{ tipo: "PDF", terminologia: "DINHEIRO", url: `${STORAGE_GUIDES}/poi-painel/consultar-reais.pdf`, paginas: 3 },
			{ tipo: "PDF", terminologia: "PONTOS", url: `${STORAGE_GUIDES}/poi-painel/consultar-pontos.pdf`, paginas: 3 },
		],
	},
	"poi-venda-desconto": {
		modulo: "PONTO_DE_INTERACAO",
		titulo: "Registrar uma venda com desconto",
		descricao: "Usar o saldo do cliente como desconto na compra e cobrar no caixa só o que falta.",
		atualizadoEm: "2026-12-01",
		// Só existe em reais: o programa em pontos do guia não dá desconto na compra.
		materiais: [{ tipo: "PDF", terminologia: "DINHEIRO", url: `${STORAGE_GUIDES}/poi-painel/desconto-reais.pdf`, paginas: 3 }],
	},
	"poi-lancar-avulsa": {
		modulo: "PONTO_DE_INTERACAO",
		titulo: "Lançar uma recompensa avulsa",
		descricao: "Debitar do saldo um brinde ou uma recompensa fora do catálogo, com o texto que vai para o extrato.",
		atualizadoEm: "2026-12-01",
		materiais: [
			{ tipo: "PDF", terminologia: "DINHEIRO", url: `${STORAGE_GUIDES}/poi-painel/lancar-reais.pdf`, paginas: 3 },
			{ tipo: "PDF", terminologia: "PONTOS", url: `${STORAGE_GUIDES}/poi-painel/lancar-pontos.pdf`, paginas: 3 },
		],
	},
	"poi-aprovar-avulsa": {
		modulo: "PONTO_DE_INTERACAO",
		titulo: "Aprovar uma recompensa avulsa",
		descricao: "Encontrar o pedido na fila de Solicitações, definir o valor e aprovar com a senha de operador.",
		atualizadoEm: "2026-12-01",
		materiais: [
			{ tipo: "PDF", terminologia: "DINHEIRO", url: `${STORAGE_GUIDES}/poi-painel/aprovar-reais.pdf`, paginas: 2 },
			{ tipo: "PDF", terminologia: "PONTOS", url: `${STORAGE_GUIDES}/poi-painel/aprovar-pontos.pdf`, paginas: 2 },
		],
	},
} satisfies Record<string, THelpGuide>;

export type THelpGuideId = keyof typeof HELP_GUIDES;
