import type { TLookupStore } from "@/lib/lookups";
import { createMonidTransport, MonidError, monidPrice } from "@/lib/monid/client";
import { createResearchContext } from "./sources/context";
import { createInstagramSource } from "./sources/instagram";
import { createMapsSource } from "./sources/maps";
import { createWebSource } from "./sources/web";

/*
 * Cliente da pesquisa de empresas: o transporte da Monid (`lib/monid/client.ts`) com os
 * adaptadores de Maps, Instagram e web (`research-sources/`) sobre a mesma evidência coletada e o
 * mesmo orçamento. O CNPJ não é pesquisa: usa o transporte direto (`lib/monid/receita.ts`).
 */

export * from "./sources/types";

type TMonidOptions = {
	apiKey: string;
	signal: AbortSignal;
	fetch?: typeof fetch;
	maxCalls?: number;
	maxCostUsd?: number;
	requestTimeoutMs?: number;
	/** Cache de dados públicos já tratados (`lookups`): lugar, cardápio, perguntas, links, falas. */
	lookups?: TLookupStore | null;
};

/** Nomes de antes da separação do transporte (a pesquisa e os testes os usam). */
export { MonidError as ResearchToolError, monidPrice as monidResearchPrice };
export { isUsefulHighlight } from "./sources/instagram";
export { customerQuestions } from "./sources/maps";

export function createMonidResearchClient(options: TMonidOptions) {
	const transport = createMonidTransport(options);
	const ctx = createResearchContext({ transport, lookups: options.lookups });
	return {
		...createMapsSource(ctx),
		...createInstagramSource(ctx),
		...createWebSource(ctx),
		sources: ctx.sources,
		images: ctx.images,
		usage: transport.usage,
	};
}
