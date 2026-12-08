"use client";

import type { TGetPoiHubSummaryOutput } from "@/app/api/point-of-interaction/hub/summary/route";
import { Button } from "@/components/ui/button";
import { appRoutes } from "@/lib/navigation/routes";
import { Gift, HandCoins, Settings2, Wallet } from "lucide-react";
import Link from "next/link";
import { PoiRulesSection, PoiRulesStatusRow } from "../PoiRulesSection";

type PoiRulesCashbackBlockProps = {
	cashback: NonNullable<TGetPoiHubSummaryOutput["data"]["cashback"]>;
};

/**
 * O que o programa de cashback permite pelo ponto. Mora no programa (a gravação exige o programa
 * inteiro com as recompensas), então aqui só se lê — e se aponta para onde editar.
 */
export function PoiRulesCashbackBlock({ cashback }: PoiRulesCashbackBlockProps) {
	return (
		<PoiRulesSection
			icon={Wallet}
			tone="warning"
			title="Cashback no ponto"
			description={
				cashback.ativo ? "Definido no programa de cashback, vale para o totem e o celular." : "O programa está pausado: nada credita nem resgata."
			}
			action={
				<Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" asChild>
					<Link href={`${appRoutes.growth.cashback()}?view=control-cashback-program`}>
						<Settings2 className="h-3.5 w-3.5" />
						PROGRAMA
					</Link>
				</Button>
			}
		>
			<div className="flex w-full flex-col gap-2">
				<PoiRulesStatusRow
					icon={HandCoins}
					label="Acúmulo"
					active={cashback.ativo && cashback.acumuloViaPonto}
					activeLabel="LIGADO"
					inactiveLabel="DESLIGADO"
					description="Cada compra aprovada no ponto credita saldo ao cliente."
				/>
				<PoiRulesStatusRow
					icon={Gift}
					label="Resgate"
					active={cashback.ativo && cashback.resgateViaPonto}
					activeLabel="PERMITIDO"
					inactiveLabel="BLOQUEADO"
					description="O cliente usa o saldo como desconto ou troca por recompensas direto no totem ou no celular."
				/>
			</div>
		</PoiRulesSection>
	);
}
