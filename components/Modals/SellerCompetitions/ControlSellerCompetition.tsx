import type { TUpdateSellerCompetitionInput } from "@/app/api/seller-competitions/route";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { getErrorMessage } from "@/lib/errors";
import { updateSellerCompetition } from "@/lib/mutations/seller-competitions";
import { useSellerCompetitionById } from "@/lib/queries/seller-competitions";
import { useInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { buildSellerCompetitionPayload, SellerCompetitionForm } from "./Blocks/Form";

type ControlSellerCompetitionProps = {
	competitionId: string;
	organizationHasErp: boolean;
	closeModal: () => void;
	callbacks?: {
		onMutate?: (variables: TUpdateSellerCompetitionInput) => void;
		onSuccess?: () => void;
		onError?: (error: Error) => void;
		onSettled?: () => void;
	};
};

export function ControlSellerCompetition({ competitionId, organizationHasErp, closeModal, callbacks }: ControlSellerCompetitionProps) {
	const queryClient = useQueryClient();
	const { data: competition, queryKey, isLoading, error } = useSellerCompetitionById({ id: competitionId });
	const hook = useInternalSellerCompetitionState();
	const { redefineState } = hook;

	useEffect(() => {
		if (!competition) return;
		redefineState({
			competition: {
				titulo: competition.titulo,
				descricao: competition.descricao,
				recorrencia: competition.recorrencia,
				escopoParticipantes: competition.escopoParticipantes,
				exibicaoIdentidade: competition.exibicaoIdentidade,
				exibicaoValores: competition.exibicaoValores,
				envioRanking: competition.envioRanking,
			},
			criteria: competition.criterios,
			prizes: competition.premiacoes,
			period: competition.periodo,
			participantIds: competition.participantesIds,
		});
	}, [competition, redefineState]);

	const { mutate, isPending } = useMutation({
		mutationKey: ["update-seller-competition"],
		mutationFn: updateSellerCompetition,
		onMutate: async (input) => {
			await queryClient.cancelQueries({ queryKey });
			callbacks?.onMutate?.(input);
		},
		onSuccess: (data) => {
			callbacks?.onSuccess?.();
			toast.success(data.message);
			closeModal();
		},
		onError: (mutationError) => {
			callbacks?.onError?.(mutationError);
			toast.error(getErrorMessage(mutationError));
		},
		onSettled: async () => {
			callbacks?.onSettled?.();
			await queryClient.invalidateQueries({ queryKey });
		},
	});

	const settledPeriods = competition?.periodosApurados ?? 0;
	return (
		<ResponsiveMenu
			menuTitle="EDITAR COMPETIÇÃO"
			menuDescription={
				settledPeriods > 0
					? "As rodadas já apuradas mantêm as regras com que foram apuradas. As mudanças valem da rodada em andamento em diante."
					: "As mudanças valem para o ranking ao vivo assim que salvas."
			}
			menuActionButtonText="SALVAR"
			menuCancelButtonText="CANCELAR"
			actionFunction={() => mutate({ ...buildSellerCompetitionPayload(hook.state), competitionId })}
			actionIsLoading={isPending}
			stateIsLoading={isLoading}
			stateError={error ? getErrorMessage(error) : null}
			closeMenu={closeModal}
			dialogVariant="lg"
		>
			<SellerCompetitionForm hook={hook} organizationHasErp={organizationHasErp} lockedStart={settledPeriods > 0} />
		</ResponsiveMenu>
	);
}
