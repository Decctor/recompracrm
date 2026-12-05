import {
	AiAgentCapabilitiesSchema,
	AiAgentModelConfigSchema,
	AiAgentScopeSchema,
	type TAiAgentCapabilities,
	type TAiAgentModelConfig,
	type TAiAgentScope,
	type TUpdateAiAgent,
	type TUpdateAiAgentKnowledge,
} from "@/schemas/ai-agents";
import type { TAiAgentToolNameEnum } from "@/schemas/enums";
import { useCallback, useState } from "react";

type TInternalAiAgentState = {
	agente: TUpdateAiAgent;
	conhecimento: TUpdateAiAgentKnowledge[];
};

function buildInitialState(): TInternalAiAgentState {
	return {
		agente: {
			nome: "Agente de Atendimento",
			status: "ATIVO",
			instrucoes: "",
			modeloConfig: AiAgentModelConfigSchema.parse({}),
			capacidades: AiAgentCapabilitiesSchema.parse({}),
			escopo: AiAgentScopeSchema.parse({}),
		},
		conhecimento: [],
	};
}

/**
 * Estado do formulário do agente (registro singleton por organização).
 *
 * Os blocos de conhecimento usam o soft-delete padrão do projeto: bloco com `id` é marcado
 * com `deletar: true` e vai para o backend; bloco novo (sem `id`) some do array.
 */
export function useInternalAiAgentState() {
	const [state, setState] = useState<TInternalAiAgentState>(buildInitialState);

	const updateAgent = useCallback((agente: Partial<TUpdateAiAgent>) => {
		setState((prev) => ({ ...prev, agente: { ...prev.agente, ...agente } }));
	}, []);

	const updateModelConfig = useCallback((modeloConfig: Partial<TAiAgentModelConfig>) => {
		setState((prev) => ({
			...prev,
			agente: { ...prev.agente, modeloConfig: { ...prev.agente.modeloConfig, ...modeloConfig } },
		}));
	}, []);

	const updateLimits = useCallback((limites: Partial<TAiAgentCapabilities["limites"]>) => {
		setState((prev) => ({
			...prev,
			agente: {
				...prev.agente,
				capacidades: { ...prev.agente.capacidades, limites: { ...prev.agente.capacidades.limites, ...limites } },
			},
		}));
	}, []);

	const updateAttendanceSettings = useCallback((atendimento: Partial<TAiAgentCapabilities["atendimento"]>) => {
		setState((prev) => ({
			...prev,
			agente: {
				...prev.agente,
				capacidades: { ...prev.agente.capacidades, atendimento: { ...prev.agente.capacidades.atendimento, ...atendimento } },
			},
		}));
	}, []);

	const updateTriageSettings = useCallback((triagem: Partial<TAiAgentCapabilities["triagem"]>) => {
		setState((prev) => ({
			...prev,
			agente: {
				...prev.agente,
				capacidades: { ...prev.agente.capacidades, triagem: { ...prev.agente.capacidades.triagem, ...triagem } },
			},
		}));
	}, []);

	const updateFollowUpSettings = useCallback((retomadas: Partial<TAiAgentCapabilities["retomadas"]>) => {
		setState((prev) => ({
			...prev,
			agente: {
				...prev.agente,
				capacidades: { ...prev.agente.capacidades, retomadas: { ...prev.agente.capacidades.retomadas, ...retomadas } },
			},
		}));
	}, []);

	const updatePersonality = useCallback((personalidade: Partial<TAiAgentCapabilities["personalidade"]>) => {
		setState((prev) => ({
			...prev,
			agente: {
				...prev.agente,
				capacidades: { ...prev.agente.capacidades, personalidade: { ...prev.agente.capacidades.personalidade, ...personalidade } },
			},
		}));
	}, []);

	const updateHandoffSettings = useCallback((transferencia: Partial<TAiAgentCapabilities["transferencia"]>) => {
		setState((prev) => ({
			...prev,
			agente: {
				...prev.agente,
				capacidades: { ...prev.agente.capacidades, transferencia: { ...prev.agente.capacidades.transferencia, ...transferencia } },
			},
		}));
	}, []);

	const updatePrices = useCallback((precos: Partial<TAiAgentCapabilities["comercial"]["precos"]>) => {
		setState((prev) => {
			const nextVisible = precos.visiveis ?? prev.agente.capacidades.comercial.precos.visiveis;
			return {
				...prev,
				agente: {
					...prev.agente,
					capacidades: {
						...prev.agente.capacidades,
						comercial: {
							...prev.agente.capacidades.comercial,
							precos: { ...prev.agente.capacidades.comercial.precos, ...precos },
						},
						ferramentas: nextVisible
							? prev.agente.capacidades.ferramentas
							: {
									...prev.agente.capacidades.ferramentas,
									"orcamentos.criar": { habilitada: false },
								},
					},
				},
			};
		});
	}, []);

	const updateQuotes = useCallback((orcamentos: Partial<TAiAgentCapabilities["comercial"]["orcamentos"]>) => {
		setState((prev) => ({
			...prev,
			agente: {
				...prev.agente,
				capacidades: {
					...prev.agente.capacidades,
					comercial: {
						...prev.agente.capacidades.comercial,
						orcamentos: { ...prev.agente.capacidades.comercial.orcamentos, ...orcamentos },
					},
					ferramentas:
						orcamentos.bloqueio === "TRANSFERIR"
							? {
									...prev.agente.capacidades.ferramentas,
									"atendimento.transferir_para_humano": { habilitada: true },
								}
							: prev.agente.capacidades.ferramentas,
				},
			},
		}));
	}, []);

	/**
	 * Mantém a coerência que o `superRefine` de `AiAgentCapabilitiesSchema` exige, em vez de deixar o
	 * usuário montar uma configuração que só falha no salvamento: esconder a disponibilidade
	 * rebaixa `AVISAR` para `PERMITIR`, porque avisar sobre um saldo que o agente não pode mencionar
	 * produz resposta vaga.
	 */
	const updateStock = useCallback((estoque: Partial<TAiAgentCapabilities["comercial"]["estoque"]>) => {
		setState((prev) => {
			const previous = prev.agente.capacidades.comercial.estoque;
			const next = { ...previous, ...estoque };
			return {
				...prev,
				agente: {
					...prev.agente,
					capacidades: {
						...prev.agente.capacidades,
						comercial: {
							...prev.agente.capacidades.comercial,
							estoque: next.visibilidade === "OCULTO" && next.excedente === "AVISAR" ? { ...next, excedente: "PERMITIR" } : next,
						},
					},
				},
			};
		});
	}, []);

	const toggleTool = useCallback((name: TAiAgentToolNameEnum, enabled: boolean) => {
		setState((prev) => {
			const ferramentas = { ...prev.agente.capacidades.ferramentas, [name]: { habilitada: enabled } };
			const isQuoteBeingEnabled = name === "orcamentos.criar" && enabled;
			const isHandoffBeingDisabled = name === "atendimento.transferir_para_humano" && !enabled;
			return {
				...prev,
				agente: {
					...prev.agente,
					capacidades: {
						...prev.agente.capacidades,
						ferramentas,
						comercial: {
							...prev.agente.capacidades.comercial,
							precos: isQuoteBeingEnabled ? { ...prev.agente.capacidades.comercial.precos, visiveis: true } : prev.agente.capacidades.comercial.precos,
							orcamentos:
								isHandoffBeingDisabled && prev.agente.capacidades.comercial.orcamentos.bloqueio === "TRANSFERIR"
									? { ...prev.agente.capacidades.comercial.orcamentos, bloqueio: "INFORMAR" }
									: prev.agente.capacidades.comercial.orcamentos,
						},
					},
				},
			};
		});
	}, []);

	/** `inicial` vem das sugestões ("ensinar sobre trocas"): título e assunto já escolhidos. */
	const addKnowledgeBlock = useCallback((inicial?: Pick<TUpdateAiAgentKnowledge, "titulo" | "assunto" | "assuntoOrigem">) => {
		setState((prev) => ({
			...prev,
			conhecimento: [...prev.conhecimento, { titulo: "", conteudo: "", ativo: true, ordem: prev.conhecimento.length, ...inicial }],
		}));
	}, []);

	/**
	 * Mudar o texto de um bloco classificado pelo Jev apaga o assunto: a tela volta ao palpite pelo
	 * título e o save reclassifica. O assunto escolhido pela loja fica.
	 */
	const updateKnowledgeBlock = useCallback((index: number, bloco: Partial<TUpdateAiAgentKnowledge>) => {
		setState((prev) => ({
			...prev,
			conhecimento: prev.conhecimento.map((item, i) => {
				if (i !== index) return item;
				const textChanged =
					(bloco.titulo !== undefined && bloco.titulo !== item.titulo) || (bloco.conteudo !== undefined && bloco.conteudo !== item.conteudo);
				const clearsSubject = textChanged && item.assuntoOrigem !== "MANUAL" && bloco.assunto === undefined;
				return { ...item, ...(clearsSubject ? { assunto: null, assuntoOrigem: null } : {}), ...bloco };
			}),
		}));
	}, []);

	const removeKnowledgeBlock = useCallback((index: number) => {
		setState((prev) => ({
			...prev,
			conhecimento: prev.conhecimento
				.map((item, i) => (i === index && item.id ? { ...item, deletar: true } : item))
				.filter((item, i) => !(i === index && !item.id)),
		}));
	}, []);

	const updateScope = useCallback((escopo: Partial<TAiAgentScope>) => {
		setState((prev) => ({ ...prev, agente: { ...prev.agente, escopo: { ...prev.agente.escopo, ...escopo } } }));
	}, []);

	/**
	 * A lista é preservada ao trocar de modo, de propósito: quem monta uma lista de exclusão e
	 * espia como ficaria em modo de permissão não perde a seleção no caminho. Em `TODOS` a lista
	 * é ignorada pelo runtime, não apagada.
	 */
	const toggleScopeClient = useCallback((clienteId: string) => {
		setState((prev) => {
			const clienteIds = prev.agente.escopo.clienteIds.includes(clienteId)
				? prev.agente.escopo.clienteIds.filter((id) => id !== clienteId)
				: [...prev.agente.escopo.clienteIds, clienteId];
			return { ...prev, agente: { ...prev.agente, escopo: { ...prev.agente.escopo, clienteIds } } };
		});
	}, []);

	const redefineState = useCallback((newState: TInternalAiAgentState) => setState(newState), []);
	const resetState = useCallback(() => setState(buildInitialState()), []);

	return {
		state,
		updateAgent,
		updateModelConfig,
		updateLimits,
		updateAttendanceSettings,
		updateFollowUpSettings,
		updateTriageSettings,
		updateHandoffSettings,
		updatePersonality,
		updateScope,
		toggleScopeClient,
		updatePrices,
		updateQuotes,
		updateStock,
		toggleTool,
		addKnowledgeBlock,
		updateKnowledgeBlock,
		removeKnowledgeBlock,
		redefineState,
		resetState,
	};
}

export type TUseInternalAiAgentState = ReturnType<typeof useInternalAiAgentState>;
