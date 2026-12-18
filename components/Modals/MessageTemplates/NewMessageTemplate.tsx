"use client";

import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { useCommunicationPermissions } from "@/components/MessageTemplates/communication-permissions";
import { MessageTemplateComposer } from "@/components/MessageTemplates";
import type { TCreateMessageTemplateOutput } from "@/app/api/message-templates/route";
import { getErrorMessage } from "@/lib/errors";
import { createMessageTemplate } from "@/lib/mutations/message-templates";
import { useMessageTemplateState } from "@/state-hooks/use-message-template-state";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";

type NewMessageTemplateProps = {
	closeModal: () => void;
	organizationId: string;
	organizationName: string;
	organizationLogoUrl: string | null;
	/**
	 * Conteúdo inicial do formulário. Usado para clonar um modelo da biblioteca — o construtor
	 * abre já preenchido, e o usuário edita antes de mandar para aprovação.
	 */
	initialState?: Parameters<typeof useMessageTemplateState>[0]["initialState"];
	callbacks?: {
		onMutate?: () => void;
		/** Recebe a resposta da criação para que quem abriu o modal possa já selecionar o template novo. */
		onSuccess?: (response: TCreateMessageTemplateOutput) => void;
		onError?: () => void;
		onSettled?: () => void;
	};
};

function NewMessageTemplate({ closeModal, organizationId, organizationName, organizationLogoUrl, initialState, callbacks }: NewMessageTemplateProps) {
	// Salvar nunca envia sozinho: com comunicacao.publicar há "criar e enviar"; sem ela, só o rascunho.
	const { publicar: canPublish } = useCommunicationPermissions();
	const messageTemplateState = useMessageTemplateState({ organizationName, initialState });
	const { state, resetState, unknownVariables } = messageTemplateState;

	const { mutate: handleCreateMessageTemplate, isPending } = useMutation({
		mutationKey: ["create-message-template"],
		mutationFn: createMessageTemplate,
		onMutate: async () => {
			if (callbacks?.onMutate) callbacks.onMutate();
			return;
		},
		onSuccess: async (response) => {
			if (callbacks?.onSuccess) callbacks.onSuccess(response);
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

		handleCreateMessageTemplate({
			messageTemplate: state.messageTemplate,
			submitWhatsapp,
		});
	}

	return (
		<ResponsiveMenu
			menuTitle="NOVO TEMPLATE"
			menuDescription="Configure o conteúdo usado no WhatsApp e no e-mail."
			menuActionButtonText={canPublish ? "CRIAR E ENVIAR PARA APROVAÇÃO" : "SALVAR RASCUNHO"}
			menuSecondaryActionButtonText={canPublish ? "SALVAR RASCUNHO" : undefined}
			menuSecondaryActionButtonVariant="secondary"
			secondaryActionFunction={canPublish ? () => handleSave(false) : undefined}
			menuCancelButtonText="CANCELAR"
			actionFunction={() => handleSave(canPublish)}
			actionIsLoading={isPending}
			stateIsLoading={false}
			stateError={null}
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

export function validateMessageTemplateForm({
	messageTemplate,
	unknownVariables,
}: {
	messageTemplate: ReturnType<typeof useMessageTemplateState>["state"]["messageTemplate"];
	unknownVariables: string[];
}) {
	if (!messageTemplate.nome.trim()) {
		toast.error("Informe o nome do template.");
		return false;
	}
	if (!messageTemplate.conteudo.corpo.conteudo.trim()) {
		toast.error("Informe o conteúdo do corpo.");
		return false;
	}
	if (unknownVariables.length > 0) {
		toast.error("Existem variáveis fora do catálogo nativo.", {
			description: unknownVariables.map((variable) => `{{${variable}}}`).join(", "),
		});
		return false;
	}
	const invalidPresetButton = messageTemplate.conteudo.botoes.find((button) => button.tipo === "URL_PRESET" && !button.texto.trim());
	if (invalidPresetButton) {
		toast.error("Preencha o texto dos botões de preset.");
		return false;
	}
	const incompleteSurveyButton = messageTemplate.conteudo.botoes.find(
		(button) => button.tipo === "RESPOSTA_PESQUISA" && (!button.campoId || !button.opcaoValor || !button.texto.trim()),
	);
	if (incompleteSurveyButton) {
		toast.error("Preencha o campo, a opção e o texto de todos os botões de pesquisa.");
		return false;
	}
	if (!messageTemplate.conteudo.assunto.trim()) {
		toast.error("Informe o assunto do e-mail.");
		return false;
	}
	return true;
}

export default NewMessageTemplate;
