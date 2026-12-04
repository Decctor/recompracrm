import type {
	TCampaignFilterCondition,
	TCampaignFilterLogicOperatorEnum,
	TCampaignFiltersTree,
	TCampaignPromotionProduct,
	TCampaignState,
} from "@/schemas/campaigns";
import {
	addConditionToFilterTree,
	addGroupToFilterTree,
	createEmptyFiltersTree,
	mapFilterTreeAt,
	setFilterGroupOperator,
	type TFilterTreePath,
} from "@/lib/campaigns/filter-tree";
import { RFMLabels } from "@/utils/rfm";
import { useCallback, useState } from "react";

export type { TFilterTreePath };

export function useCampaignState() {
	const initialState: TCampaignState = {
		campaign: {
			ativo: true,
			titulo: "",
			descricao: "",
			gatilhoTipo: "NOVA-COMPRA",
			gatilhoCashbackExpirandoAntecedenciaValor: null,
			gatilhoCashbackExpirandoAntecedenciaMedida: null,
			gatilhoCashbackExpirandoValorMinimo: null,
			recorrenciaTipo: null,
			recorrenciaIntervalo: 1,
			recorrenciaDiasSemana: null,
			recorrenciaDiasMes: null,
			gatilhoUsoUnicoDataReferencia: null,
			gatilhoPromocaoDataReferencia: null,
			gatilhoPromocaoProdutos: null,
			gatilhoPesquisaDataReferencia: null,
			gatilhoPesquisaCampoId: null,
			execucaoAgendadaMedida: "DIAS",
			execucaoAgendadaValor: 0,
			execucaoAgendadaDirecao: "DEPOIS",
			execucaoAgendadaBloco: "06:00",
			whatsappTemplateId: "",
			whatsappConexaoTelefoneId: null,
			permitirRecorrencia: true,
			frequenciaIntervaloValor: 0,
			frequenciaIntervaloMedida: "DIAS",
			atribuicaoModelo: "LAST_TOUCH",
			atribuicaoJanelaDias: 7,
			cashbackGeracaoAtivo: false,
			cashbackGeracaoTipo: null,
			cashbackGeracaoValor: null,
			cashbackGeracaoExpiracaoMedida: null,
			cashbackGeracaoExpiracaoValor: null,
			cupomGeracaoAtivo: false,
			cupomGeracaoCupomId: null,
			cupomGeracaoExpiracaoMedida: null,
			cupomGeracaoExpiracaoValor: null,
		},
		segmentations: RFMLabels.map((label) => ({
			segmentacao: label.text,
		})),
		filtros: createEmptyFiltersTree(),
	};

	const [state, setState] = useState<TCampaignState>(initialState);

	const updateCampaign = useCallback((campaign: Partial<TCampaignState["campaign"]>) => {
		setState((prev) => ({
			...prev,
			campaign: { ...prev.campaign, ...campaign },
		}));
	}, []);
	const addSegmentation = useCallback((segmentation: TCampaignState["segmentations"][number]) => {
		setState((prev) => ({
			...prev,
			segmentations: [...prev.segmentations, segmentation],
		}));
	}, []);
	const updateSegmentation = useCallback((segmentation: TCampaignState["segmentations"][number]) => {
		setState((prev) => ({
			...prev,
			segmentations: prev.segmentations.map((s) => (s.id === segmentation.id ? { ...s, ...segmentation } : s)),
		}));
	}, []);
	const deleteSegmentation = useCallback(
		(index: number) => {
			const isExistingSegmentation = state.segmentations.find((s, sIndex) => sIndex === index && !!s.id);
			setState((prev) => ({
				...prev,
				segmentations: isExistingSegmentation
					? prev.segmentations.map((p) => (p.id === isExistingSegmentation.id ? { ...p, deletar: true } : p)) // flagging for deletion
					: prev.segmentations.filter((_, sIndex) => sIndex !== index),
			}));
		},
		[state.segmentations],
	);

	// ------- Promotion products helpers (gatilho "PROMOCAO-PRODUTOS") -------
	// A lista é um jsonb substituído por inteiro: sem `deletar`, remover é filtrar o array.
	// A ordem importa — é a prioridade de fallback quando o cliente não tem afinidade.

	const addPromotionProduct = useCallback((promotionProduct: TCampaignPromotionProduct) => {
		setState((prev) => ({
			...prev,
			campaign: {
				...prev.campaign,
				gatilhoPromocaoProdutos: [...(prev.campaign.gatilhoPromocaoProdutos ?? []), promotionProduct],
			},
		}));
	}, []);

	const updatePromotionProduct = useCallback((index: number, promotionProduct: Partial<TCampaignPromotionProduct>) => {
		setState((prev) => ({
			...prev,
			campaign: {
				...prev.campaign,
				gatilhoPromocaoProdutos: (prev.campaign.gatilhoPromocaoProdutos ?? []).map((item, itemIndex) =>
					itemIndex === index ? { ...item, ...promotionProduct } : item,
				),
			},
		}));
	}, []);

	const removePromotionProduct = useCallback((index: number) => {
		setState((prev) => ({
			...prev,
			campaign: {
				...prev.campaign,
				gatilhoPromocaoProdutos: (prev.campaign.gatilhoPromocaoProdutos ?? []).filter((_, itemIndex) => itemIndex !== index),
			},
		}));
	}, []);

	// ------- Filters tree helpers -------

	const updateFiltersRoot = useCallback((partial: Partial<Pick<TCampaignFiltersTree, "operador">>) => {
		setState((prev) => ({
			...prev,
			filtros: { ...prev.filtros, ...partial },
		}));
	}, []);

	const addFilterCondition = useCallback((path: TFilterTreePath, condicao: TCampaignFilterCondition) => {
		setState((prev) => ({ ...prev, filtros: addConditionToFilterTree(prev.filtros, path, condicao) }));
	}, []);

	const updateFilterCondition = useCallback((path: TFilterTreePath, condicao: TCampaignFilterCondition) => {
		if (path.length === 0) return; // root is always a GRUPO
		setState((prev) => ({
			...prev,
			filtros: mapFilterTreeAt(prev.filtros, path, (node) => {
				if (!node || node.tipo !== "CONDICAO") return node;
				return { tipo: "CONDICAO", condicao };
			}),
		}));
	}, []);

	const addFilterGroup = useCallback((path: TFilterTreePath, operador: TCampaignFilterLogicOperatorEnum) => {
		setState((prev) => ({ ...prev, filtros: addGroupToFilterTree(prev.filtros, path, operador) }));
	}, []);

	const updateFilterGroupOperator = useCallback((path: TFilterTreePath, operador: TCampaignFilterLogicOperatorEnum) => {
		setState((prev) => ({ ...prev, filtros: setFilterGroupOperator(prev.filtros, path, operador) }));
	}, []);

	const removeFilterNode = useCallback((path: TFilterTreePath) => {
		if (path.length === 0) return; // never remove the root
		setState((prev) => ({
			...prev,
			filtros: mapFilterTreeAt(prev.filtros, path, () => null),
		}));
	}, []);

	const resetFilters = useCallback(() => {
		setState((prev) => ({ ...prev, filtros: createEmptyFiltersTree() }));
	}, []);

	const resetState = useCallback(() => {
		setState(initialState);
	}, []);
	const redefineState = useCallback((state: TCampaignState) => {
		setState({
			...state,
			filtros: state.filtros ?? createEmptyFiltersTree(),
		});
	}, []);
	return {
		state,
		updateCampaign,
		addSegmentation,
		updateSegmentation,
		deleteSegmentation,
		addPromotionProduct,
		updatePromotionProduct,
		removePromotionProduct,
		updateFiltersRoot,
		addFilterCondition,
		updateFilterCondition,
		addFilterGroup,
		updateFilterGroupOperator,
		removeFilterNode,
		resetFilters,
		resetState,
		redefineState,
	};
}
export type TUseCampaignState = ReturnType<typeof useCampaignState>;
