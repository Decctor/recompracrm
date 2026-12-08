"use client";

import { ChoiceTiles } from "@/components/Inputs/ChoiceTiles";
import type { TPoiRules } from "@/lib/point-of-interaction/rules";
import type { TUseInternalPoiRulesState } from "@/state-hooks/use-internal-poi-rules-state";
import { Coins, Receipt, ShieldCheck, ShoppingCart, UserRound, UsersRound } from "lucide-react";
import { PoiRulesQuestion, PoiRulesSection, PoiRulesStatusRow } from "../PoiRulesSection";

type PoiRulesSalesBlockProps = {
	vendas: TPoiRules["vendas"];
	updateSales: TUseInternalPoiRulesState["updateSales"];
	valueConfirmationRequired: boolean;
	hasActiveDataSource: boolean;
	disabled: boolean;
};

export function PoiRulesSalesBlock({ vendas, updateSales, valueConfirmationRequired, hasActiveDataSource, disabled }: PoiRulesSalesBlockProps) {
	return (
		<PoiRulesSection icon={ShoppingCart} tone="info" title="Vendas no balcão" description="O que acontece quando o operador aprova uma transação.">
			<PoiRulesQuestion label="Cada transação no ponto...">
				<ChoiceTiles
					aria-label="Registro de vendas pelo ponto de interação"
					value={vendas.registroAtivo ? "REGISTRA" : "SALDO"}
					disabled={disabled}
					onChange={(value) => updateSales({ registroAtivo: value === "REGISTRA" })}
					options={[
						{
							value: "REGISTRA",
							label: "Registra a venda",
							description: hasActiveDataSource
								? "Cria a venda com cashback, campanhas e métricas — para o que é vendido no balcão, fora da integração."
								: "Cria a venda com cashback, campanhas e métricas.",
							icon: Receipt,
						},
						{
							value: "SALDO",
							label: "Só movimenta o cashback",
							description: hasActiveDataSource
								? "As vendas chegam pela integração; o ponto só credita e resgata saldo."
								: "Nenhuma venda é criada; o ponto só credita e resgata saldo.",
							icon: Coins,
						},
					]}
				/>
			</PoiRulesQuestion>

			{/* Só faz sentido com venda registrada: sem venda, não há a quem creditar. */}
			{vendas.registroAtivo ? (
				<PoiRulesQuestion label="Quem fica com a venda?">
					<ChoiceTiles
						aria-label="Quem fica com a venda"
						value={vendas.coletaVendedor ? "PERGUNTA" : "OPERADOR"}
						disabled={disabled}
						onChange={(value) => updateSales({ coletaVendedor: value === "PERGUNTA" })}
						options={[
							{
								value: "OPERADOR",
								label: "Quem aprova",
								description: "A venda fica com o operador que digitou a senha.",
								icon: UserRound,
							},
							{
								value: "PERGUNTA",
								label: "Pergunta o vendedor",
								description: "Antes da senha, o operador escolhe o vendedor pelo avatar. Metas e rankings vão para o escolhido.",
								icon: UsersRound,
							},
						]}
					/>
				</PoiRulesQuestion>
			) : null}

			<PoiRulesStatusRow
				icon={ShieldCheck}
				label="Conferência do valor"
				active={valueConfirmationRequired}
				activeLabel="LIGADA"
				inactiveLabel="DESLIGADA"
				description={
					valueConfirmationRequired
						? "Para aprovar uma venda, o operador digita de novo o valor final e a senha. Para mudar, fale com o suporte."
						: "O operador aprova sem redigitar o valor. Para exigir a conferência com senha, fale com o suporte."
				}
			/>
		</PoiRulesSection>
	);
}
