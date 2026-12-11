import type { TGetInboundDocumentsInput } from "@/app/api/fiscal/inbound/route";
import type { TGetPurchasesDefaultInput } from "@/app/api/purchases/route";
import { INBOUND_WITHOUT_MANIFEST_FILTER } from "@/lib/fiscal/inbound/registration-status";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { FiscalInboundManifestEventEnum, FiscalInboundRegistrationStatusEnum, PurchaseOriginEnum, PurchaseStatusEnum } from "@/schemas/enums";
import { parseAsArrayOf, parseAsFloat, parseAsInteger, parseAsIsoDateTime, parseAsString, parseAsStringLiteral } from "nuqs";

/**
 * Filtros das abas de Compras (lista de compras e notas recebidas) como estado na URL (nuqs). As
 * chaves são as do input de cada rota, então as duas abas repetem `search`, `page` e o período:
 * trocar de aba limpa as chaves de ambas (`purchasesTabsFilterKeys`), como já acontecia quando cada
 * aba guardava os filtros no próprio estado e era desmontada.
 */

export const purchasesListParsers = {
	page: parseAsInteger.withDefault(1),
	pageSize: parseAsInteger.withDefault(DEFAULT_PAGE_SIZE),
	search: parseAsString.withDefault(""),
	status: parseAsArrayOf(parseAsStringLiteral(PurchaseStatusEnum.options)).withDefault([]),
	periodAfter: parseAsIsoDateTime,
	periodBefore: parseAsIsoDateTime,
	supplierIds: parseAsArrayOf(parseAsString).withDefault([]),
	origins: parseAsArrayOf(parseAsStringLiteral(PurchaseOriginEnum.options)).withDefault([]),
	valueMin: parseAsFloat,
	valueMax: parseAsFloat,
	orderByField: parseAsStringLiteral(["dataInsercao", "pedidoData", "valor", "titulo"] as const).withDefault("dataInsercao"),
	orderByDirection: parseAsStringLiteral(["asc", "desc"] as const).withDefault("desc"),
};

export type TPurchasesListUrlState = TGetPurchasesDefaultInput;

export const inboundDocumentsParsers = {
	page: parseAsInteger.withDefault(1),
	pageSize: parseAsInteger.withDefault(DEFAULT_PAGE_SIZE),
	search: parseAsString.withDefault(""),
	// A aba é uma fila de trabalho: abre no que ainda precisa virar compra. "Todas" fica explícito na
	// URL como lista vazia (`?registrationStatuses=`).
	registrationStatuses: parseAsArrayOf(parseAsStringLiteral(FiscalInboundRegistrationStatusEnum.options)).withDefault(["A_REGISTRAR"]),
	periodAfter: parseAsIsoDateTime,
	periodBefore: parseAsIsoDateTime,
	supplierIds: parseAsArrayOf(parseAsString).withDefault([]),
	manifestations: parseAsArrayOf(
		parseAsStringLiteral([...FiscalInboundManifestEventEnum.options, INBOUND_WITHOUT_MANIFEST_FILTER] as const),
	).withDefault([]),
	valueMin: parseAsFloat,
	valueMax: parseAsFloat,
};

export type TInboundDocumentsUrlState = TGetInboundDocumentsInput;

/** Todas as chaves de filtro das duas abas: o setter com `null` limpa a URL ao trocar de aba. */
export const purchasesTabsFilterKeys = {
	...purchasesListParsers,
	...inboundDocumentsParsers,
};
