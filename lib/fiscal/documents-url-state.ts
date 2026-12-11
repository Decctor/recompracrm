import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { FiscalDocumentEnvironmentEnum, FiscalDocumentLifecycleStatusEnum, FiscalDocumentTypeEnum } from "@/schemas/enums";
import { parseAsArrayOf, parseAsInteger, parseAsIsoDateTime, parseAsString, parseAsStringLiteral } from "nuqs";

/**
 * Filtros da lista de documentos fiscais como estado na URL (nuqs): o recorte vai num link e
 * sobrevive ao recarregar. As chaves são as de `FiscalDocumentsFiltersSchema`
 * (`lib/fiscal/document-filters.ts`), então o estado lido vira o input da rota — e das exportações —
 * sem mapeamento.
 */
export const fiscalDocumentsParsers = {
	page: parseAsInteger.withDefault(1),
	pageSize: parseAsInteger.withDefault(DEFAULT_PAGE_SIZE),
	search: parseAsString.withDefault(""),
	statuses: parseAsArrayOf(parseAsStringLiteral(FiscalDocumentLifecycleStatusEnum.options)).withDefault([]),
	types: parseAsArrayOf(parseAsStringLiteral(FiscalDocumentTypeEnum.options)).withDefault([]),
	environment: parseAsStringLiteral(FiscalDocumentEnvironmentEnum.options),
	periodAfter: parseAsIsoDateTime,
	periodBefore: parseAsIsoDateTime,
};
