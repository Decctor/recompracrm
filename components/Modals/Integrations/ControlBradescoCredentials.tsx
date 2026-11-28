"use client";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { Input } from "@/components/ui/input";
import { useBradescoCredentialsState } from "@/state-hooks/use-bradesco-credentials-state";
import { updateBradescoCredentials } from "@/lib/mutations/bradesco";
import { useMutation } from "@tanstack/react-query";
import { getErrorMessage } from "@/lib/errors";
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
			menuTitle="Renovar certificado Bradesco"
			menuDescription="Valide as credenciais da mesma empresa. As cobranças continuam vinculadas a esta integração."
			menuActionButtonText="VALIDAR E SALVAR"
			menuCancelButtonText="VOLTAR"
			actionFunction={() => mutation.mutate(state)}
			actionIsLoading={mutation.isPending}
			stateIsLoading={false}
			closeMenu={closeModal}
		>
			<div className="flex flex-col gap-4 text-sm">
				{(
					[
						["clientId", "Client ID"],
						["clientSecret", "Client secret"],
						["certificadoSenha", "Senha do A1"],
					] as const
				).map(([key, label]) => (
					<label className="flex flex-col gap-1" key={key}>
						{label}
						<Input
							autoComplete="off"
							type={key === "clientId" ? "text" : "password"}
							value={state[key]}
							onChange={(event) => updateCredentials({ [key]: event.target.value })}
						/>
					</label>
				))}
				<label className="flex flex-col gap-1">
					Certificado A1 (.pfx)
					<Input
						type="file"
						accept=".pfx,.p12"
						onChange={(event) => {
							const file = event.target.files?.[0];
							if (!file) return;
							if (file.size > 2_000_000) {
								toast.error("Certificado deve ter até 2 MB.");
								return;
							}
							const reader = new FileReader();
							reader.onload = () => updateCredentials({ certificado: String(reader.result).split(",")[1] ?? "" });
							reader.readAsDataURL(file);
						}}
					/>
				</label>
				<label className="flex flex-col gap-1">
					Validade do A1
					<Input
						type="date"
						value={state.certificadoValidade.slice(0, 10)}
						onChange={(event) => updateCredentials({ certificadoValidade: event.target.value ? `${event.target.value}T23:59:59.000Z` : "" })}
					/>
				</label>
			</div>
		</ResponsiveMenu>
	);
}
