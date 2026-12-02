import type { TItemTaxResult } from "@/lib/fiscal/engine";

export function buildSpedyItemTaxes(result: TItemTaxResult) {
	return {
		totalTax: result.vTotTrib,
		icms: {
			origin: result.icms.origem,
			csosn: Number(result.icms.csosn),
			baseTaxModality: 3,
			baseTax: result.icms.vBC,
			baseTaxReduction: 0,
			rate: result.icms.pICMS,
			amount: result.icms.vICMS,
			snCreditRate: result.icms.pCredSN ?? undefined,
			snCreditAmount: result.icms.vCredICMSSN ?? undefined,
			baseTaxSt: result.icms.st?.vBCST,
			baseTaxStModality: result.icms.st ? 4 : undefined,
			stMarginAmount: result.icms.st?.pMVAST,
			// pRedBCST: só vai quando há redução, para não gravar um percentual zero no XML.
			baseTaxStReduction: result.icms.st?.pRedBCST || undefined,
			stRate: result.icms.st?.pICMSST,
			stAmount: result.icms.st?.vICMSST,
			fcpAmount: result.icms.vFCP || undefined,
			fcpStAmount: result.icms.st?.vFCPST || undefined,
		},
		pis: {
			cst: Number(result.pis.cst),
			baseTax: result.pis.vBC,
			rate: result.pis.pPIS,
			amount: result.pis.vPIS,
		},
		cofins: {
			cst: Number(result.cofins.cst),
			baseTax: result.cofins.vBC,
			rate: result.cofins.pCOFINS,
			amount: result.cofins.vCOFINS,
		},
	};
}
