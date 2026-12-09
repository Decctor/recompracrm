/*
 * A organização nasce na primeira etapa do onboarding CRM, antes de a pessoa escolher o segmento
 * (que vem na etapa seguinte, já com a sugestão da pesquisa). Até lá, `atuacaoNicho` guarda este
 * valor, o mesmo que os avisos internos já usavam para campo vazio. Não é uma opção da lista: quem
 * decide se o segmento foi informado é `isNicheInformed`, nunca `!!atuacaoNicho`.
 */
export const NICHE_NOT_INFORMED = "NÃO INFORMADO";

export const isNicheInformed = (value: string | null | undefined) => !!value?.trim() && value.trim() !== NICHE_NOT_INFORMED;
