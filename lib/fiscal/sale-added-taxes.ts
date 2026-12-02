import type { TSaleAddedTaxes } from "@/schemas/sales";
import { fiscalTaxGroupRules, fiscalTaxGroups } from "@/services/drizzle/schema";
import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import type { TDocumentTaxTotals } from "./engine";
import type { TFiscalReadDatabase } from "./settings";

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export type TSaleAddedTaxesResult = { valores: TSaleAddedTaxes; total: number };

export const NO_SALE_ADDED_TAXES: TSaleAddedTaxesResult = { valores: { icmsSt: 0, fcpSt: 0 }, total: 0 };

/**
 * Impostos que a NF-e soma por fora dos itens (vST + vFCPST) e que, por isso, a venda cobra do
 * cliente além de `valorTotal`. Fonte única: os totais do motor (computeSaleTaxation).
 */
export function resolveSaleAddedTaxes(totais: Pick<TDocumentTaxTotals, "vST" | "vFCPST">): TSaleAddedTaxesResult {
	const icmsSt = round2(totais.vST);
	const fcpSt = round2(totais.vFCPST);
	return { valores: { icmsSt, fcpSt }, total: round2(icmsSt + fcpSt) };
}

/**
 * A organização tem algum enquadramento com ST calculado adiante (substituto: MVA, 201/202/203)?
 * Gate barato para só calcular a tributação da venda quando ela pode acrescentar imposto: sem isso,
 * nada muda para quem não tem ST (CSOSN 500 é ST já retido, não acrescenta nada).
 */
export async function organizationHasForwardSt(organizacaoId: string, database: TFiscalReadDatabase): Promise<boolean> {
	const csosnSt = ["201", "202", "203"] as const;
	const group = await database.query.fiscalTaxGroups.findFirst({
		columns: { id: true },
		where: and(
			eq(fiscalTaxGroups.organizacaoId, organizacaoId),
			or(and(eq(fiscalTaxGroups.temSubstituicaoTributaria, true), ne(fiscalTaxGroups.csosn, "500")), inArray(fiscalTaxGroups.csosn, [...csosnSt])),
		),
	});
	if (group) return true;
	const rule = await database.query.fiscalTaxGroupRules.findFirst({
		columns: { id: true },
		where: and(
			eq(fiscalTaxGroupRules.organizacaoId, organizacaoId),
			eq(fiscalTaxGroupRules.ativo, true),
			or(
				and(eq(fiscalTaxGroupRules.temSubstituicaoTributaria, true), sql`coalesce(${fiscalTaxGroupRules.csosn}::text, '') <> '500'`),
				inArray(fiscalTaxGroupRules.csosn, [...csosnSt]),
			),
		),
	});
	return !!rule;
}
