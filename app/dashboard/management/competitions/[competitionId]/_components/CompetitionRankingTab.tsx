"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { CompetitionBoard } from "@/components/SellerCompetitions/CompetitionBoard";
import { LoadingButton } from "@/components/loading-button";
import { getErrorMessage } from "@/lib/errors";
import { settleSellerCompetitionPeriod } from "@/lib/mutations/seller-competitions";
import { useSellerCompetitionStandings } from "@/lib/queries/seller-competitions";
import { useMutation } from "@tanstack/react-query";
import { Flag } from "lucide-react";
import { parseAsString, useQueryState } from "nuqs";
import { toast } from "sonner";

/** O placar ao vivo da competição, rodada por rodada; "apurar agora" quando a rodada já terminou e a rotina ainda não passou. */
export function CompetitionRankingTab({ competitionId, canSettle, onSettled }: { competitionId: string; canSettle: boolean; onSettled: () => Promise<void> }) {
	const [periodId, setPeriodId] = useQueryState("periodId", parseAsString);
	const { data: board, isLoading, isError, error } = useSellerCompetitionStandings({ competitionId, periodId });

	const { mutate: settle, isPending: isSettling } = useMutation({
		mutationKey: ["settle-seller-competition-period", competitionId],
		mutationFn: settleSellerCompetitionPeriod,
		onSuccess: (response) => toast.success(response.message),
		onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
		onSettled: () => onSettled(),
	});

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;
	if (!board) return null;

	const period = board.periodo;
	// Só depois do fim da rodada: antes disso ainda há vendas por vir.
	const canSettleNow = canSettle && !!period && !period.dataApuracao && !period.emAndamento && new Date(period.fim).getTime() <= Date.now();

	return (
		<CompetitionBoard
			board={board}
			hideTitle
			navigation={{ onSelectPeriod: (id) => void setPeriodId(id) }}
			actions={
				canSettleNow && period ? (
					<LoadingButton size="xs" loading={isSettling} onClick={() => settle({ periodId: period.id })}>
						<Flag />
						APURAR AGORA
					</LoadingButton>
				) : null
			}
		/>
	);
}
