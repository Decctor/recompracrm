import type { TCreateSellerCompetitionInput } from "@/app/api/seller-competitions/route";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { getErrorMessage } from "@/lib/errors";
import { createSellerCompetition } from "@/lib/mutations/seller-competitions";
import { useInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { buildSellerCompetitionPayload, SellerCompetitionForm } from "./Blocks/Form";

type NewSellerCompetitionProps = {
	organizationHasErp: boolean;
	closeModal: () => void;
	callbacks?: {
		onMutate?: (variables: TCreateSellerCompetitionInput) => void;
		onSuccess?: () => void;
		onError?: (error: Error) => void;
		onSettled?: () => void;
	};
};

export function NewSellerCompetition({ organizationHasErp, closeModal, callbacks }: NewSellerCompetitionProps) {
	const hook = useInternalSellerCompetitionState();

	const { mutate, isPending, variables } = useMutation({
		mutationKey: ["create-seller-competition"],
		mutationFn: createSellerCompetition,
		onMutate: (input) => callbacks?.onMutate?.(input),
		onSuccess: (data) => {
			callbacks?.onSuccess?.();
			toast.success(data.message);
			closeModal();
		},
		onError: (error) => {
			callbacks?.onError?.(error);
			toast.error(getErrorMessage(error));
		},
		onSettled: () => callbacks?.onSettled?.(),
	});

	return (
		<ResponsiveMenu
			menuTitle="NOVA COMPETIÇÃO"
			menuDescription="Defina como os vendedores pontuam, o que ganham e o que cada um vê do ranking."
			menuActionButtonText="PUBLICAR"
			menuSecondaryActionButtonText="SALVAR RASCUNHO"
			menuSecondaryActionButtonVariant="outline"
			menuCancelButtonText="CANCELAR"
			actionFunction={() => mutate({ ...buildSellerCompetitionPayload(hook.state), publish: true })}
			secondaryActionFunction={() => mutate({ ...buildSellerCompetitionPayload(hook.state), publish: false })}
			actionIsLoading={isPending && variables?.publish === true}
			menuSecondaryActionButtonDisabled={isPending}
			stateIsLoading={false}
			stateError={null}
			closeMenu={closeModal}
			dialogVariant="lg"
		>
			<SellerCompetitionForm hook={hook} organizationHasErp={organizationHasErp} lockedStart={false} />
		</ResponsiveMenu>
	);
}
