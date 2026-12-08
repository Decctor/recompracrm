"use client";

import { ChoiceTiles } from "@/components/Inputs/ChoiceTiles";
import type { TPoiRules } from "@/lib/point-of-interaction/rules";
import type { TUseInternalPoiRulesState } from "@/state-hooks/use-internal-poi-rules-state";
import { Fingerprint, IdCard, Smartphone } from "lucide-react";
import { PoiRulesSection } from "../PoiRulesSection";

type PoiRulesIdentificationBlockProps = {
	identificacao: TPoiRules["identificacao"];
	updateIdentification: TUseInternalPoiRulesState["updateIdentification"];
	disabled: boolean;
};

export function PoiRulesIdentificationBlock({ identificacao, updateIdentification, disabled }: PoiRulesIdentificationBlockProps) {
	return (
		<PoiRulesSection
			icon={Fingerprint}
			tone="primary"
			title="Identificação do cliente"
			description="O que o cliente digita para entrar — no totem, no celular e na nova transação do painel."
		>
			<ChoiceTiles
				aria-label="Identificar o cliente por"
				value={identificacao.chave}
				disabled={disabled}
				onChange={(chave) => updateIdentification({ chave })}
				options={[
					{
						value: "TELEFONE",
						label: "Telefone",
						description: "O celular com DDD. É o mais rápido de digitar.",
						icon: Smartphone,
					},
					{
						value: "CPF_CNPJ",
						label: "CPF ou CNPJ",
						description: "O documento. O telefone continua obrigatório no cadastro, porque os avisos chegam por ele.",
						icon: IdCard,
					},
				]}
			/>
		</PoiRulesSection>
	);
}
