import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { SaleAttendanceStatusEnum, SaleStatusEnum } from "@/schemas/enums";
import { db } from "@/services/drizzle";
import { sales } from "@/services/drizzle/schema";
import { and, desc, eq, ilike, or } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";

function getShopDraftCreatedAt(metadata: unknown) {
	if (!metadata || typeof metadata !== "object") return null;
	const shop = (metadata as Record<string, unknown>).shop;
	if (!shop || typeof shop !== "object") return null;
	const createdAt = (shop as Record<string, unknown>).criadoEm;
	return typeof createdAt === "string" ? createdAt : null;
}

const GetShopOrdersInputSchema = z.object({
	page: z
		.string({ invalid_type_error: "Tipo não válido para página." })
		.optional()
		.default("1")
		.transform((value) => Number(value)),
	status: SaleStatusEnum.optional().nullable(),
	statusAtendimento: SaleAttendanceStatusEnum.optional().nullable(),
	search: z.string({ invalid_type_error: "Tipo não válido para busca." }).optional().nullable(),
});
export type TGetShopOrdersInput = z.infer<typeof GetShopOrdersInputSchema>;

function getSessionWithOrg(session: Awaited<ReturnType<typeof getCurrentSessionUncached>>) {
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");
	return session;
}

async function getShopOrdersRoute(request: NextRequest) {
	const session = getSessionWithOrg(await getCurrentSessionUncached());
	const orgId = session.membership!.organizacao.id;
	const { searchParams } = new URL(request.url);
	const input = GetShopOrdersInputSchema.parse({
		page: searchParams.get("page") ?? undefined,
		status: searchParams.get("status") ?? undefined,
		statusAtendimento: searchParams.get("statusAtendimento") ?? undefined,
		search: searchParams.get("search") ?? undefined,
	});
	const pageSize = 20;
	const page = Math.max(1, input.page || 1);

	const conditions = [eq(sales.organizacaoId, orgId), eq(sales.canal, "SHOP"), eq(sales.statusVenda, input.status ?? "ORCAMENTO")];
	if (input.statusAtendimento) {
		conditions.push(eq(sales.statusAtendimento, input.statusAtendimento));
	}
	if (input.search) {
		conditions.push(or(ilike(sales.idExterno, `%${input.search}%`), ilike(sales.observacoes, `%${input.search}%`))!);
	}

	const orders = await db.query.sales.findMany({
		where: and(...conditions),
		with: {
			cobrancas: {
				columns: { id: true, status: true, dataExpiracao: true },
				where: (fields, { eq }) => eq(fields.origem, "LOJA"),
				orderBy: (fields, { desc }) => desc(fields.dataInsercao),
				limit: 1,
			},
			cliente: {
				columns: {
					id: true,
					nome: true,
					telefone: true,
				},
			},
			entregaLocalizacao: true,
			itens: {
				columns: {
					id: true,
					quantidade: true,
					valorVendaTotalLiquido: true,
				},
			},
		},
		orderBy: [desc(sales.id)],
		offset: (page - 1) * pageSize,
		limit: pageSize,
	});

	return NextResponse.json({
		data: {
			checkedAt: new Date().toISOString(),
			orders: orders.map((order) => ({
				...order,
				criadoEm: getShopDraftCreatedAt(order.rascunhoMetadados),
				itemCount: order.itens.length,
				totalItemsQuantity: order.itens.reduce((sum, item) => sum + item.quantidade, 0),
			})),
			page,
			pageSize,
		},
		message: "Pedidos da loja digital carregados com sucesso.",
	});
}
export type TGetShopOrdersOutput = Awaited<ReturnType<typeof getShopOrdersRoute>> extends NextResponse<infer T> ? T : never;

export const GET = appApiHandler({ GET: getShopOrdersRoute });
