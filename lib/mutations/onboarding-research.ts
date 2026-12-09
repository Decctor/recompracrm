import type { TCreateResearchLogoInput, TCreateResearchLogoOutput } from "@/app/api/onboarding/research/logo/route";
import type { TStartBusinessResearchInput, TStartBusinessResearchOutput } from "@/app/api/onboarding/research/route";
import axios from "axios";

export async function startBusinessResearch(input: TStartBusinessResearchInput) {
	const { data } = await axios.post<TStartBusinessResearchOutput>("/api/onboarding/research", input);
	return data;
}

/** Copia o logo achado pela pesquisa para o Storage e devolve a URL e a cor da marca. */
export async function createResearchLogo(input: TCreateResearchLogoInput) {
	const { data } = await axios.post<TCreateResearchLogoOutput>("/api/onboarding/research/logo", input);
	return data;
}
