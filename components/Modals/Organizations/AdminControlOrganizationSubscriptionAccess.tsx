"use client";

import AdminOrganizationSubscriptionAccessGrantBlock from "@/components/Modals/Organizations/Blocks/SubscriptionAccessGrant";
import AdminOrganizationSubscriptionAccessSummaryBlock from "@/components/Modals/Organizations/Blocks/SubscriptionAccessSummary";
import AdminOrganizationSubscriptionBillingBlock from "@/components/Modals/Organizations/Blocks/SubscriptionBilling";
import AdminOrganizationSubscriptionCheckoutLinkBlock from "@/components/Modals/Organizations/Blocks/SubscriptionCheckoutLink";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { getErrorMessage } from "@/lib/errors";
import { updateOrganizationSubscriptionAccess } from "@/lib/mutations/admin";
import { useOrganizationSubscriptionAccessById } from "@/lib/queries/admin";
import { useInternalOrganizationSubscriptionAccessState } from "@/state-hooks/use-internal-organization-subscription-access-state";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

type AdminControlOrganizationSubscriptionAccessProps = {
	organizationId: string;
	closeModal: () => void;
	callbacks?: {
		onMutate?: () => void;
		onSettled?: () => void;
		onSuccess?: () => void;
		onError?: () => void;
	};
};

/**
 * Acesso e cobrança de uma organização: isenção, cortesia, cobrança fora do Stripe e os pagamentos
 * manuais (lib/subscriptions/manual-billing.ts), e o link de assinatura (lib/subscriptions/checkout-links.ts).
 * Isenção, cortesia e forma de cobrança são salvas pelo botão do modal; cada pagamento e o link são
 * salvos na hora.
 */
export function AdminControlOrganizationSubscriptionAccess({
	organizationId,
	closeModal,
	callbacks,
}: AdminControlOrganizationSubscriptionAccessProps) {
	const queryClient = useQueryClient();
	const { data, isLoading, isError, error, queryKey } = useOrganizationSubscriptionAccessById({ organizationId });
	const { state, updateAccess, redefineState } = useInternalOrganizationSubscriptionAccessState();

	// Hidrata uma vez: registrar ou excluir um pagamento recarrega os dados, e isso não pode apagar
	// uma edição de isenção ou cortesia ainda não salva.
	const hydrated = useRef(false);
	useEffect(() => {
		if (!data || hydrated.current) return;
		hydrated.current = true;
		const { organizacao } = data;
		redefineState({
			access: {
				assinaturaCobranca: organizacao.assinaturaCobranca,
				assinaturaIsenta: organizacao.assinaturaIsenta,
				// O JSON traz a data como texto.
				assinaturaCortesiaFim: organizacao.assinaturaCortesiaFim ? new Date(organizacao.assinaturaCortesiaFim) : null,
				assinaturaConcessaoMotivo: organizacao.assinaturaConcessaoMotivo,
			},
		});
	}, [data, redefineState]);

	function refreshAccess() {
		void queryClient.invalidateQueries({ queryKey });
		void queryClient.invalidateQueries({ queryKey: ["admin-organizations"] });
	}

	const { mutate, isPending } = useMutation({
		mutationKey: ["update-organization-subscription-access", organizationId],
		mutationFn: updateOrganizationSubscriptionAccess,
		onMutate: () => callbacks?.onMutate?.(),
		onSuccess: (result) => {
			callbacks?.onSuccess?.();
			toast.success(result.message);
			refreshAccess();
			closeModal();
		},
		onError: (mutationError) => {
			callbacks?.onError?.();
			toast.error(getErrorMessage(mutationError));
		},
		onSettled: () => callbacks?.onSettled?.(),
	});

	return (
		<ResponsiveMenu
			menuTitle="ACESSO E COBRANÇA"
			menuDescription={data ? data.organizacao.nome : "Isenção, cortesia e cobrança fora do Stripe."}
			menuActionButtonText="SALVAR ALTERAÇÕES"
			menuCancelButtonText="CANCELAR"
			actionFunction={() => mutate({ organizationId, access: state.access })}
			actionIsLoading={isPending}
			stateIsLoading={isLoading}
			stateError={isError ? getErrorMessage(error) : null}
			closeMenu={closeModal}
			dialogVariant="lg"
			drawerVariant="lg"
		>
			{data ? (
				<>
					<AdminOrganizationSubscriptionAccessSummaryBlock organization={data.organizacao} access={data.acesso} />
					<AdminOrganizationSubscriptionBillingBlock
						organizationId={organizationId}
						access={state.access}
						updateAccess={updateAccess}
						savedOrganization={data.organizacao}
						payments={data.pagamentos}
						onPaymentsChanged={refreshAccess}
					/>
					<AdminOrganizationSubscriptionCheckoutLinkBlock
						organizationId={organizationId}
						savedOrganization={data.organizacao}
						link={data.linkAssinatura}
						onLinkChanged={refreshAccess}
					/>
					<AdminOrganizationSubscriptionAccessGrantBlock
						access={state.access}
						updateAccess={updateAccess}
						lastChange={{ autorNome: data.organizacao.concessaoAutor?.nome ?? null, data: data.organizacao.assinaturaConcessaoData }}
					/>
				</>
			) : null}
		</ResponsiveMenu>
	);
}
