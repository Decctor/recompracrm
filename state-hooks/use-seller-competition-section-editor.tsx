"use client";

import type { TGetSellerCompetitionsOutputById } from "@/app/api/seller-competitions/route";
import { getErrorMessage } from "@/lib/errors";
import { updateSellerCompetition } from "@/lib/mutations/seller-competitions";
import {
	buildSellerCompetitionPayload,
	mapSellerCompetitionToState,
	mergeSellerCompetitionSection,
	type TSellerCompetitionFormSection,
	validateSellerCompetitionSection,
} from "@/lib/seller-competitions/form";
import { useInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { useDirtyFlag, wrapWithDirty } from "@/state-hooks/use-product-section-editor";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import { toast } from "sonner";

type SellerCompetitionSectionEditorCallbacks = {
	onMutate?: () => void;
	onSuccess?: () => void;
	onError?: (error: Error) => void;
	onSettled?: () => void;
};

/**
 * Rascunho de uma seção da página da competição, com barra de aplicar — o contrato do cadastro de
 * cupom (`use-coupon-section-editor`). O que a seção envia é o rascunho dela por cima do que está
 * gravado (`mergeSellerCompetitionSection`), e a re-hidratação a cada refetch só acontece enquanto
 * a seção está limpa.
 */
export function useSellerCompetitionSectionEditor({
	competition,
	section,
	callbacks,
}: {
	competition: TGetSellerCompetitionsOutputById;
	section: TSellerCompetitionFormSection;
	callbacks?: SellerCompetitionSectionEditorCallbacks;
}) {
	const { isDirty, isDirtyRef, markDirty, clearDirty } = useDirtyFlag();
	const saved = useMemo(() => mapSellerCompetitionToState(competition), [competition]);
	const competitionState = useInternalSellerCompetitionState({ initialState: saved });
	const { state, redefineState } = competitionState;

	const discard = useCallback(() => {
		redefineState(saved);
		clearDirty();
	}, [clearDirty, redefineState, saved]);

	useEffect(() => {
		if (!isDirtyRef.current) redefineState(saved);
	}, [isDirtyRef, redefineState, saved]);

	const errors = useMemo(() => (isDirty ? validateSellerCompetitionSection(state, section) : []), [isDirty, section, state]);

	const { mutate: applyMutation, isPending } = useMutation({
		mutationKey: ["apply-seller-competition-section", section, competition.id],
		mutationFn: async () => {
			const validationError = validateSellerCompetitionSection(state, section)[0];
			if (validationError) throw new Error(validationError);
			const merged = mergeSellerCompetitionSection({ saved, draft: state, section });
			return updateSellerCompetition({ competitionId: competition.id, ...buildSellerCompetitionPayload(merged) });
		},
		onMutate: () => callbacks?.onMutate?.(),
		onSuccess: (data) => {
			clearDirty();
			callbacks?.onSuccess?.();
			toast.success(data.message);
		},
		onError: (error) => {
			callbacks?.onError?.(error as Error);
			toast.error(getErrorMessage(error));
		},
		onSettled: () => callbacks?.onSettled?.(),
	});

	const apply = useCallback(() => applyMutation(), [applyMutation]);

	const updaters = useMemo(
		() => ({
			updateCompetition: wrapWithDirty(competitionState.updateCompetition, markDirty),
			updatePeriod: wrapWithDirty(competitionState.updatePeriod, markDirty),
			addCriterion: wrapWithDirty(competitionState.addCriterion, markDirty),
			updateCriterion: wrapWithDirty(competitionState.updateCriterion, markDirty),
			removeCriterion: wrapWithDirty(competitionState.removeCriterion, markDirty),
			addPrize: wrapWithDirty(competitionState.addPrize, markDirty),
			updatePrize: wrapWithDirty(competitionState.updatePrize, markDirty),
			removePrize: wrapWithDirty(competitionState.removePrize, markDirty),
			updateParticipantIds: wrapWithDirty(competitionState.updateParticipantIds, markDirty),
		}),
		[
			competitionState.updateCompetition,
			competitionState.updatePeriod,
			competitionState.addCriterion,
			competitionState.updateCriterion,
			competitionState.removeCriterion,
			competitionState.addPrize,
			competitionState.updatePrize,
			competitionState.removePrize,
			competitionState.updateParticipantIds,
			markDirty,
		],
	);

	return { state, isDirty, isPending, errors, apply, discard, ...updaters };
}

export type TUseSellerCompetitionSectionEditor = ReturnType<typeof useSellerCompetitionSectionEditor>;
