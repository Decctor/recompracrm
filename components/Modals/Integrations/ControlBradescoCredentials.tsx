"use client";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import TextInput from "@/components/Inputs/TextInput";
import DateInput from "@/components/Inputs/DateInput";
import { BradescoCertificateInput } from "@/components/Modals/Integrations/BradescoCertificateInput";
import { useBradescoCredentialsState } from "@/state-hooks/use-bradesco-credentials-state";
import { updateBradescoCredentials } from "@/lib/mutations/bradesco";
import { useMutation } from "@tanstack/react-query";
import { getErrorMessage } from "@/lib/errors";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
export default function ControlBradescoCredentials({
	integrationId,
	clientId,
	closeModal,
	onSuccess,
}: {
	integrationId: string;
	clientId: string;
	closeModal: () => void;
	onSuccess: () => void;
}) {
	const { state, updateCredentials } = useBradescoCredentialsState(integrationId, clientId);
	const mutation = useMutation({
		mutationFn: updateBradescoCredentials,
		onSuccess: (response) => {
			toast.success(response.message);
			onSuccess();
			closeModal();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	return (
		<ResponsiveMenu
			menuTitle="RENOVAR CERTIFICADO BRADESCO"
			menuDescription="Valide as credenciais da mesma empresa. As cobranças continuam vinculadas a esta integração."
			menuActionButtonText="VALIDAR E SALVAR"
			menuCancelButtonText="VOLTAR"
			actionFunction={() => mutation.mutate(state)}
			actionIsLoading={mutation.isPending}
			stateIsLoading={false}
			closeMenu={closeModal}
		>
			<ResponsiveMenuSection title="CREDENCIAIS" icon={<KeyRound className="w-4 h-4" />}>
				<TextInput
					label="CLIENT ID"
					autoComplete="off"
					value={state.clientId}
					placeholder="Client ID"
					handleChange={(value) => updateCredentials({ clientId: value })}
				/>
				<TextInput
					label="CLIENT SECRET"
					inputType="password"
					autoComplete="off"
					value={state.clientSecret}
					placeholder="Client secret"
					handleChange={(value) => updateCredentials({ clientSecret: value })}
				/>
				<BradescoCertificateInput onChange={(certificado) => updateCredentials({ certificado })} />
				<TextInput
					label="SENHA DO A1"
					inputType="password"
					autoComplete="off"
					value={state.certificadoSenha}
					placeholder="Senha do certificado"
					handleChange={(value) => updateCredentials({ certificadoSenha: value })}
				/>
				<DateInput
					label="VALIDADE DO A1"
					value={state.certificadoValidade.slice(0, 10) || undefined}
					handleChange={(value) => updateCredentials({ certificadoValidade: value ? `${value}T23:59:59.000Z` : "" })}
				/>
			</ResponsiveMenuSection>
		</ResponsiveMenu>
	);
}
