"use client";

import type { TGetPoiHubSummaryOutput } from "@/app/api/point-of-interaction/hub/summary/route";
import { LoadingButton } from "@/components/loading-button";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { getErrorMessage } from "@/lib/errors";
import { updateOrganization } from "@/lib/mutations/organizations";
import { arePoiRulesEqual, buildPoiRulesUpdate, type TPoiRules } from "@/lib/point-of-interaction/rules";
import { useInternalPoiRulesState } from "@/state-hooks/use-internal-poi-rules-state";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PoiRulesCashbackBlock } from "./Blocks/PoiRulesCashbackBlock";
import { PoiRulesIdentificationBlock } from "./Blocks/PoiRulesIdentificationBlock";
import { PoiRulesRegistrationBlock } from "./Blocks/PoiRulesRegistrationBlock";
import { PoiRulesSalesBlock } from "./Blocks/PoiRulesSalesBlock";

type TOrganization = NonNullable<TAuthUserSession["membership"]>["organizacao"];

type PoiRulesSheetProps = {
	organization: TOrganization;
	/** As regras gravadas, já resolvidas com os padrões — o ponto de partida do rascunho. */
	rules: TPoiRules;
	hasActiveDataSource: boolean;
	/** Nulo quando o membro não vê o cashback ou a organização não tem programa. */
	cashback: TGetPoiHubSummaryOutput["data"]["cashback"] | null;
	closeMenu: () => void;
};

/**
 * "Regras do ponto": como o balcão, o totem e o celular funcionam, aberto do próprio hub — antes
 * vivia em Configurações > Integrações, longe de onde o lojista vê o efeito.
 *
 * Montado só enquanto aberto, para que cada abertura parta das regras gravadas. Edita um rascunho e
 * grava tudo de uma vez (ver `lib/point-of-interaction/rules.ts`).
 */
export function PoiRulesSheet({ organization, rules, hasActiveDataSource, cashback, closeMenu }: PoiRulesSheetProps) {
	const router = useRouter();
	const stateHook = useInternalPoiRulesState({ initialState: rules });
	const { state, resetState } = stateHook;
	const isDirty = !arePoiRulesEqual(state, rules);

	const { mutate, isPending } = useMutation({
		mutationKey: ["update-poi-rules"],
		mutationFn: () =>
			updateOrganization({
				organization: buildPoiRulesUpdate({ stored: organization.poiConfiguracao, rules: state }),
			}),
		onSuccess: () => {
			toast.success("Regras do ponto salvas.");
			// As regras chegam ao hub pela sessão (props do servidor): recarrega o RSC sem perder a página.
			router.refresh();
			closeMenu();
		},
		onError: (error) => {
			toast.error(getErrorMessage(error));
		},
	});

	function requestClose() {
		if (isPending) return;
		if (isDirty && !window.confirm("Sair sem salvar? As mudanças nas regras do ponto serão descartadas.")) return;
		closeMenu();
	}

	return (
		<Sheet
			open
			onOpenChange={(open) => {
				if (!open) requestClose();
			}}
		>
			<SheetContent side="right" className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
				<SheetHeader className="gap-1 border-b border-border px-6 pt-6 pb-4">
					<span className="text-label text-muted-foreground">Ponto de interação</span>
					<SheetTitle className="text-[22px] leading-tight font-extrabold tracking-tight">Regras do ponto</SheetTitle>
					<SheetDescription>Como o balcão, o totem e o celular funcionam na sua loja.</SheetDescription>
				</SheetHeader>

				<div className="min-h-0 flex-1 overflow-y-auto">
					<PoiRulesSalesBlock
						vendas={state.vendas}
						updateSales={stateHook.updateSales}
						valueConfirmationRequired={state.poiConfirmacaoValorObrigatoria}
						updateValueConfirmation={stateHook.updateValueConfirmation}
						hasActiveDataSource={hasActiveDataSource}
						disabled={isPending}
					/>
					<PoiRulesIdentificationBlock identificacao={state.identificacao} updateIdentification={stateHook.updateIdentification} disabled={isPending} />
					<PoiRulesRegistrationBlock cadastro={state.cadastro} identificationKey={state.identificacao.chave} stateHook={stateHook} disabled={isPending} />
					{cashback ? <PoiRulesCashbackBlock cashback={cashback} /> : null}
				</div>

				<SheetFooter className="mt-0 flex-row items-center gap-2 border-t border-border px-6 py-4">
					<span className="mr-auto text-xs text-muted-foreground" aria-live="polite">
						{isDirty ? "Mudanças não salvas" : "Tudo salvo"}
					</span>
					{isDirty ? (
						<Button variant="ghost" size="sm" disabled={isPending} onClick={resetState}>
							DESFAZER
						</Button>
					) : null}
					<LoadingButton size="sm" loading={isPending} disabled={!isDirty} onClick={() => mutate()}>
						SALVAR REGRAS
					</LoadingButton>
				</SheetFooter>
			</SheetContent>
		</Sheet>
	);
}
