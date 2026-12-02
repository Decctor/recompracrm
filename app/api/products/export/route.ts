import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { canViewProducts } from "@/lib/permissions/products";
import { getProductExportPage } from "@/lib/products/export-data";
import { normalizeProductExportFields, resolveProductExportPermissions } from "@/lib/products/export-fields";
import { GetProductsDefaultInputSchema } from "@/lib/products/list";
import { StockListFiltersSchema } from "@/lib/stock/stock-list-filters";
import { ProductExportScopeEnum } from "@/schemas/enums";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

export type { TProductExportEntry, TProductExportVariant } from "@/lib/products/export-fields";

// 1. Entrada: os filtros da aba de origem (os comuns da listagem e, na aba Estoque, os do estoque),
//    a aba e os campos escolhidos.
const GetProductsExportInputSchema = GetProductsDefaultInputSchema.omit({ mode: true })
	.extend({
		page: z
			.string({ required_error: "Página não informada.", invalid_type_error: "Tipo inválido para página." })
			.default("1")
			.transform(Number)
			.pipe(z.number().int().positive()),
		scope: ProductExportScopeEnum.default("PRODUTOS"),
		// Sem campos, só a identificação (ID, código, nome) sai na planilha.
		fields: z
			.string({ invalid_type_error: "Tipo inválido para campos." })
			.optional()
			.nullable()
			.transform((value) => (value ? value.split(",").filter(Boolean) : [])),
	})
	.merge(StockListFiltersSchema);
export type TGetProductsExportInput = z.infer<typeof GetProductsExportInputSchema>;

// 2. Serviço
async function getProductsExport({ input, session }: { input: TGetProductsExportInput; session: TAuthUserSession }) {
	const membership = session.membership;
	if (!membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	if (membership.organizacao.assinaturaPlano === "ESSENCIAL") throw new createHttpError.Forbidden("Recurso indisponível no plano ESSENCIAL.");
	if (!canViewProducts(membership.permissoes)) throw new createHttpError.Forbidden("Você não possui permissão para visualizar produtos.");

	const permissions = resolveProductExportPermissions({ permissoes: membership.permissoes, erp: !!membership.organizacao.configuracao.recursos.erp.acesso });
	if (input.scope === "ESTOQUE" && !permissions.estoque) throw new createHttpError.Forbidden("Você não possui permissão para visualizar o estoque.");
	// Campo sem permissão é ignorado, não recusado: a escolha salva no navegador pode ser de outro acesso.
	const fieldKeys = normalizeProductExportFields(input.fields, permissions);

	const { tracking, quantityMin, quantityMax, costMin, costMax, lotStatus, movementStatus, scope, fields: _fields, ...listInput } = input;
	const page = await getProductExportPage({
		scope,
		input: listInput,
		stockFilters: { tracking, quantityMin, quantityMax, costMin, costMax, lotStatus, movementStatus },
		fieldKeys,
		organizationId: membership.organizacao.id,
		permissions,
	});
	return {
		data: {
			rows: page.products,
			totalPages: input.page === 1 ? page.totalPages : null,
			totalMatched: input.page === 1 ? page.totalMatched : null,
			fields: fieldKeys,
		},
		message: "Produtos carregados com sucesso.",
	};
}
export type TGetProductsExportOutput = Awaited<ReturnType<typeof getProductsExport>>;

// 3. Rota
async function getProductsExportRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	const input = GetProductsExportInputSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
	return NextResponse.json(await getProductsExport({ input, session }));
}

// 4. Export
export const GET = appApiHandler({ GET: getProductsExportRoute });
