"use client";

import type { TAuthUserSession } from "@/lib/authentication/types";
import { DATA_SOURCE_INTEGRATION_PROVIDERS } from "@/lib/integrations/data-source-providers";
import { useDataSourceIntegrationConnect } from "@/lib/integrations/use-data-source-integration-connect";
import { IntegrationProviderCard, type TIntegrationProviderCardModel } from "./_components/IntegrationProviderCard";
import AsaasConnections from "@/components/PaymentCharges/AsaasConnections";
import StripeConnections from "@/components/PaymentCharges/StripeConnections";
import PagarmeConnections from "@/components/PaymentCharges/PagarmeConnections";
import BradescoConnections from "@/components/PaymentCharges/BradescoConnections";
import { usePaymentChargesAvailability } from "@/lib/queries/payment-charges";
import { IntegrationCategorySection } from "./_components/IntegrationCategorySection";

const PROVIDERS: TIntegrationProviderCardModel[] = DATA_SOURCE_INTEGRATION_PROVIDERS.map((provider) => ({
	id: provider.id,
	nome: provider.nome,
	descricao:
		provider.id === "IFOOD"
			? "Sincronize pedidos e clientes automaticamente e gerencie sua loja no iFood: status, pausas, horários de funcionamento e catálogo de produtos."
			: provider.descricao,
	logo: provider.logo,
	brandColor: provider.brandColor,
	buttonText: provider.buttonText,
	brandClassName: provider.brandClassName,
	hubHref: provider.hubHref,
}));

type IntegrationsPageProps = {
	sessionUser: TAuthUserSession["user"];
	membership: NonNullable<TAuthUserSession["membership"]>;
};

export default function IntegrationsPage({ sessionUser: _sessionUser, membership }: IntegrationsPageProps) {
	const { connect, canManage, connectDialogs } = useDataSourceIntegrationConnect({ membership });
	const paymentCharges = usePaymentChargesAvailability();

	return (
		<div className="flex h-full w-full flex-col gap-3 p-2 lg:p-4">
			{/* Título e descrição vêm do cabeçalho do layout (config/index.ts); a página começa nas categorias. */}
			<div className="flex w-full flex-col gap-10">
				<IntegrationCategorySection id="VENDAS_DADOS">
					{PROVIDERS.map((provider) => {
						const isConnected = membership.organizacao.integracoes.some((integration) => integration.ativo && integration.tipo === provider.id);

						return (
							<IntegrationProviderCard
								key={provider.id}
								provider={provider}
								isConnected={isConnected}
								canManage={canManage}
								onConnect={() => connect(provider.id)}
							/>
						);
					})}
				</IntegrationCategorySection>

				{/* Cobranças remotas só existem para organizações liberadas (lib/payment-charges/release.ts). */}
				{paymentCharges.enabled ? (
					<IntegrationCategorySection id="PAGAMENTOS">
						<PagarmeConnections canManage={canManage} />
						<StripeConnections canManage={canManage} />
						<AsaasConnections canManage={canManage} />
						<BradescoConnections canManage={canManage} />
					</IntegrationCategorySection>
				) : null}
			</div>
			{connectDialogs}
		</div>
	);
}
