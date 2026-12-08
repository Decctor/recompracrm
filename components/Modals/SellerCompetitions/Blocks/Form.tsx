import type { TCreateSellerCompetitionInput } from "@/app/api/seller-competitions/route";
import type { TSellerCompetitionState, TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import SellerCompetitionCriteriaBlock from "./Criteria";
import SellerCompetitionGeneralBlock from "./General";
import SellerCompetitionParticipantsBlock from "./Participants";
import SellerCompetitionPrizesBlock from "./Prizes";
import SellerCompetitionVisibilityBlock from "./Visibility";

/** O estado do formulário no envelope das rotas de criar e editar. */
export function buildSellerCompetitionPayload(state: TSellerCompetitionState): Omit<TCreateSellerCompetitionInput, "publish"> {
	return {
		competition: { ...state.competition, criterios: state.criteria, premiacoes: state.prizes },
		period: state.period,
		participantIds: state.competition.escopoParticipantes === "SELECIONADOS" ? state.participantIds : [],
	};
}

type SellerCompetitionFormProps = {
	hook: TUseInternalSellerCompetitionState;
	organizationHasErp: boolean;
	lockedStart: boolean;
};

export function SellerCompetitionForm({ hook, organizationHasErp, lockedStart }: SellerCompetitionFormProps) {
	const { state } = hook;
	return (
		<>
			<SellerCompetitionGeneralBlock
				competition={state.competition}
				period={state.period}
				updateCompetition={hook.updateCompetition}
				updatePeriod={hook.updatePeriod}
				lockedStart={lockedStart}
			/>
			<SellerCompetitionCriteriaBlock
				criteria={state.criteria}
				addCriterion={hook.addCriterion}
				updateCriterion={hook.updateCriterion}
				removeCriterion={hook.removeCriterion}
			/>
			<SellerCompetitionPrizesBlock
				prizes={state.prizes}
				addPrize={hook.addPrize}
				updatePrize={hook.updatePrize}
				removePrize={hook.removePrize}
				organizationHasErp={organizationHasErp}
			/>
			<SellerCompetitionParticipantsBlock
				competition={state.competition}
				participantIds={state.participantIds}
				updateCompetition={hook.updateCompetition}
				updateParticipantIds={hook.updateParticipantIds}
			/>
			<SellerCompetitionVisibilityBlock competition={state.competition} updateCompetition={hook.updateCompetition} />
		</>
	);
}
