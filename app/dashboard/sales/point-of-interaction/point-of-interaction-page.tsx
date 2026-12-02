"use client";
import { resolveTodayRange, useDayKey } from "@/app/dashboard/_hub/use-day-key";
import type { THelpGuideId } from "@/app/_content/help-guides";
import { HelpGuidesMenu } from "@/components/HelpGuides/HelpGuidesMenu";
import { NewTransaction } from "@/components/Modals/TransactionRequests/NewTransaction";
import { PoiHubAccessBar } from "@/components/PointOfInteraction/Hub/PoiHubAccessBar";
import { PoiHubClientLookup, type TPoiHubTransactionClient } from "@/components/PointOfInteraction/Hub/PoiHubClientLookup";
import { PoiHubHistory } from "@/components/PointOfInteraction/Hub/PoiHubHistory";
import { PoiHubOperators } from "@/components/PointOfInteraction/Hub/PoiHubOperators";
import { PoiHubSetupBar } from "@/components/PointOfInteraction/Hub/PoiHubSetupBar";
import { PointOfInteractionTransactionRequestsQueue } from "@/components/PointOfInteraction/TransactionRequestsQueue";
import { Button } from "@/components/ui/button";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { resolvePoiHubAccess } from "@/lib/point-of-interaction/hub-access";
import { resolvePoiIdentificationKey } from "@/lib/point-of-interaction/identification";
import { usePoiHubSummary } from "@/lib/queries/poi-hub";
import { POI_IDENTIFICATION_KEY_LABELS } from "@/schemas/enums";
import { useQueryClient } from "@tanstack/react-query";
import { ShoppingCart, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";

type TMembership = NonNullable<TAuthUserSession["membership"]>;

type PointOfInteractionPageProps = {
	user: TAuthUserSession["user"];
	organization: TMembership["organizacao"];
	permissions: TMembership["permissoes"];
	usuarioVendedorId: TMembership["usuarioVendedorId"];
};

/**
 * Hub do ponto de interação: tudo o que o balcão usa numa página, em faixas de largura total —
 * acessos e atalhos de configuração no topo, a fila de solicitações (o que pede ação agora), a
 * consulta de cliente, o histórico compactado e os operadores. Cada faixa aparece só para quem pode
 * usá-la (`resolvePoiHubAccess`), e a rota que a alimenta aplica a mesma regra.
 */
export default function PointOfInteractionPage({ user, organization, permissions, usuarioVendedorId }: PointOfInteractionPageProps) {
	const queryClient = useQueryClient();
	const access = useMemo(() => resolvePoiHubAccess({ organization, permissions }), [organization, permissions]);
	const dayKey = useDayKey();
	const today = useMemo(() => resolveTodayRange(dayKey), [dayKey]);
	const {
		data: summary,
		isLoading: isLoadingSummary,
		queryKey: summaryQueryKey,
	} = usePoiHubSummary({
		todayAfter: today.after.toDate(),
		todayBefore: today.before.toDate(),
	});

	const [newTransaction, setNewTransaction] = useState<{ client: TPoiHubTransactionClient | null } | null>(null);
	const [signupRequest, setSignupRequest] = useState(0);

	// "Quem fez a venda?" só existe quando o POI registra venda.
	const poiSalesConfig = organization.poiConfiguracao?.vendas;
	const poiColetaVendedor = poiSalesConfig?.registroAtivo === true && poiSalesConfig.coletaVendedor === true;
	const poiIdentificationKey = resolvePoiIdentificationKey(organization.poiConfiguracao);
	// Os guias do balcão seguem o programa: só as operações que ele permite, na edição da terminologia dele.
	const cashbackSummary = summary?.cashback;
	const poiGuides = useMemo(() => {
		const ids: THelpGuideId[] = ["poi-consultar-cliente"];
		if (cashbackSummary?.descontosPermitidos) ids.push("poi-venda-desconto");
		if (cashbackSummary?.recompensaAvulsaPermitida) ids.push("poi-lancar-avulsa", "poi-aprovar-avulsa");
		return ids;
	}, [cashbackSummary]);
	const poiRulesHint = [
		organization.poiConfirmacaoValorObrigatoria ? "Valor conferido com senha" : "Aprovação sem conferência",
		poiColetaVendedor ? "pede vendedor" : null,
		`identifica por ${poiIdentificationKey === "TELEFONE" ? "telefone" : POI_IDENTIFICATION_KEY_LABELS[poiIdentificationKey]}`,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<div className="flex w-full flex-col gap-3">
			<div className="flex w-full flex-wrap justify-end gap-2">
				{/* Depois do resumo: a lista de guias depende do programa, e não deve trocar sob o dedo. */}
				{isLoadingSummary ? null : (
					<HelpGuidesMenu
						guides={poiGuides}
						title="Guias do balcão"
						location="poi_hub"
						terminologia={cashbackSummary?.terminologia}
						className="h-9 sm:mr-auto"
					/>
				)}
				{access.consultarClientes && access.cadastrarClientes ? (
					<Button variant="outline" onClick={() => setSignupRequest((prev) => prev + 1)} className="flex items-center gap-1.5">
						<UserPlus className="h-4 min-h-4 w-4 min-w-4" />
						<span>CADASTRAR CLIENTE</span>
					</Button>
				) : null}
				<Button onClick={() => setNewTransaction({ client: null })} className="flex items-center gap-1.5">
					<ShoppingCart className="h-4 min-h-4 w-4 min-w-4" />
					<span>NOVA TRANSAÇÃO</span>
				</Button>
			</div>

			<PoiHubAccessBar orgId={organization.id} />
			<PoiHubSetupBar access={access} summary={summary} isLoading={isLoadingSummary} poiRulesHint={poiRulesHint} />

			<PointOfInteractionTransactionRequestsQueue
				orgId={organization.id}
				usuarioVendedorId={usuarioVendedorId}
				poiConfirmacaoValorObrigatoria={organization.poiConfirmacaoValorObrigatoria}
				poiColetaVendedor={poiColetaVendedor}
			/>

			<PoiHubClientLookup
				orgId={organization.id}
				access={access}
				identificationKey={poiIdentificationKey}
				signupRequest={signupRequest}
				onNewTransaction={(client) => setNewTransaction({ client })}
			/>

			{access.historico ? (
				<PoiHubHistory terminology={summary?.cashback?.terminologia ?? "DINHEIRO"} operators={summary?.vendedores?.lista ?? []} />
			) : null}

			{access.vendedores && summary?.vendedores ? (
				<PoiHubOperators sellers={summary.vendedores} canEdit={access.editarVendedores} user={user} summaryQueryKey={summaryQueryKey} />
			) : null}

			{newTransaction ? (
				<NewTransaction
					sessionOrgId={organization.id}
					sessionUser={user}
					poiConfirmacaoValorObrigatoria={organization.poiConfirmacaoValorObrigatoria}
					poiColetaVendedor={poiColetaVendedor}
					poiIdentificationKey={poiIdentificationKey}
					initialClient={newTransaction.client}
					closeMenu={() => setNewTransaction(null)}
					callbacks={{
						onSuccess: () => {
							queryClient.invalidateQueries({ queryKey: ["poi-hub-history"] });
							queryClient.invalidateQueries({ queryKey: ["poi-hub-summary"] });
							queryClient.invalidateQueries({ queryKey: ["poi-hub-client-by-id"] });
						},
					}}
				/>
			) : null}
		</div>
	);
}
