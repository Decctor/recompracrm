export const MOVEMENT_STAGES = [
	{ id: "items", label: "Itens", placeholder: "Escolher itens" },
	{ id: "quantities", label: "Quantidades", placeholder: "Definir quantidades" },
	{ id: "review", label: "Revisão", placeholder: "Conferir e registrar" },
] as const;

export type TMovementStageId = (typeof MOVEMENT_STAGES)[number]["id"];

/** Parâmetro `direction` da URL (em inglês) para a direção gravada. */
export const MOVEMENT_DIRECTION_PARAM = { inbound: "ENTRADA", outbound: "SAIDA" } as const;
export type TMovementDirectionParam = keyof typeof MOVEMENT_DIRECTION_PARAM;
