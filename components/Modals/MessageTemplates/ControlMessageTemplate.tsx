"use client";

import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { useCommunicationPermissions } from "@/components/MessageTemplates/communication-permissions";
import { MessageTemplateComposer } from "@/components/MessageTemplates";
import { getErrorMessage } from "@/lib/errors";
import { updateMessageTemplate } from "@/lib/mutations/message-templates";
import { useMessageTemplateById } from "@/lib/queries/message-templates";
import { useMessageTemplateState } from "@/state-hooks/use-message-template-state";
import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { validateMessageTemplateForm } from "./NewMessageTemplate";

type ControlMessageTemplateProps = {
	messageTemplateId: string;
	closeModal: () => void;
	organizationId: string;
	organizationName: string;
	organizationLogoUrl: string | null;
	callbacks?: {
		onMutate?: () => void;
		onSuccess?: () => void;
		onError?: () => void;
		onSettled?: () => void;
	};
};

function ControlMessageTemplate({
	messageTemplateId,
	closeModal,
	organizationId,
	organizationName,
	organizationLogoUrl,
	callbacks,
}: ControlMessageTemplateProps) {
	const { data: messageTemplate, isLoading, isError, error } = useMessageTemplateById({ id: messageTemplateId });
	// Salvar nunca envia sozinho: com comunicacao.publicar há "salvar e enviar"; sem ela, só salvar.
	const { publicar: canPublish } = useCommunicationPermissions();
	const messageTemplateState = useMessageTemplateState({ organizationName });
	const { state, resetState, redefineState, unknownVariables } = messageTemplateState;

	const { mutate: handleUpdateMessageTemplate, isPending } = useMutation({
		mutationKey: ["update-message-template", messageTemplateId],
		mutationFn: updateMessageTemplate,
		onMutate: async () => {
			if (callbacks?.onMutate) callbacks.onMutate();
			return;
		},
		onSuccess: async (response) => {
			if (callbacks?.onSuccess) callbacks.onSuccess();
			if (response.data.submission && response.data.submission.falhas > 0) toast.warning(response.message);
			else toast.success(response.message);
			resetState();
			closeModal();
		},
		onError: (error) => {
			if (callbacks?.onError) callbacks.onError();
			toast.error(getErrorMessage(error));
		},
		onSettled: async () => {
			if (callbacks?.onSettled) callbacks.onSettled();
			return;
		},
	});

	function handleSave(submitWhatsapp: boolean) {
		if (!validateMessageTemplateForm({ messageTemplate: state.messageTemplate, unknownVariables })) return;

		handleUpdateMessageTemplate({
			messageTemplateId,
			messageTemplate: state.messageTemplate,
			submitWhatsapp,
		});
	}
	// Com uma versão aprovada, enviar de novo volta o template para análise: o botão diz isso.
	const hasApprovedVersion = Object.values(messageTemplate?.metadados.porNumeroTelefone ?? {}).some((entry) => entry.status === "APROVADO");
	const canSubmit = canPublish && messageTemplate?.status !== "ARQUIVADO";

	useEffect(() => {
		if (!messageTemplate) return;
		redefineState({ messageTemplate });
	}, [messageTemplate, redefineState]);

	return (
		<ResponsiveMenu
			menuTitle="EDITAR TEMPLATE"
			menuDescription="Atualize o conteúdo usado no WhatsApp e no e-mail."
			menuActionButtonText={canSubmit ? (hasApprovedVersion ? "SALVAR E REENVIAR À META" : "SALVAR E ENVIAR PARA APROVAÇÃO") : "SALVAR"}
			menuSecondaryActionButtonText={canSubmit ? "SALVAR SEM ENVIAR" : undefined}
			menuSecondaryActionButtonVariant="secondary"
			secondaryActionFunction={canSubmit ? () => handleSave(false) : undefined}
			menuCancelButtonText="CANCELAR"
			actionFunction={() => handleSave(canSubmit)}
			actionIsLoading={isPending}
			stateIsLoading={isLoading}
			stateError={isError ? getErrorMessage(error) : null}
			closeMenu={closeModal}
			dialogVariant="xl"
			drawerVariant="xl"
			lockClose={isPending}
		>
			<MessageTemplateComposer
				messageTemplateState={messageTemplateState}
				organizationId={organizationId}
				organizationName={organizationName}
				organizationLogoUrl={organizationLogoUrl}
				className="grid gap-4 xl:grid-cols-[minmax(280px,0.8fr)_minmax(520px,1.5fr)_minmax(340px,1fr)]"
			/>
		</ResponsiveMenu>
	);
}

export default ControlMessageTemplate;
