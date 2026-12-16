"use client";

import { LoadingButton } from "@/components/loading-button";
import { getErrorMessage } from "@/lib/errors";
import { openSubscriptionCheckoutLink } from "@/lib/mutations/subscription-checkout-links";
import { useMutation } from "@tanstack/react-query";
import { CreditCard } from "lucide-react";
import { toast } from "sonner";

// O checkout nasce no clique, nunca ao abrir a página: a prévia do WhatsApp também abre o link.
export function SubscriptionCheckoutLinkButton({ token }: { token: string }) {
	const { mutate, isPending, isSuccess } = useMutation({
		mutationKey: ["open-subscription-checkout-link", token],
		mutationFn: () => openSubscriptionCheckoutLink({ token }),
		onSuccess: (data) => window.location.assign(data.data.checkoutUrl),
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	return (
		// Continua carregando depois do sucesso: a navegação para o Stripe ainda está em curso.
		<LoadingButton className="w-full" size="lg" loading={isPending || isSuccess} onClick={() => mutate()}>
			<CreditCard className="h-4 w-4 min-w-4 min-h-4" />
			IR PARA O PAGAMENTO
		</LoadingButton>
	);
}
