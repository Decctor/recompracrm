"use client";

import { CompetitionBoard, type TCompetitionBoardData } from "@/components/SellerCompetitions/CompetitionBoard";

/** Funções não atravessam do servidor para o cliente: a navegação por link é montada aqui. */
export function SellerRankingPeriodNavigation({ code, board }: { code: string; board: TCompetitionBoardData }) {
	return <CompetitionBoard board={board} navigation={{ periodHref: (periodId) => `/seller-ranking/${encodeURIComponent(code)}?periodo=${encodeURIComponent(periodId)}` }} />;
}
