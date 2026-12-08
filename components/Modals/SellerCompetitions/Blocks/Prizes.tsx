import NumberInput from "@/components/Inputs/NumberInput";
import TextInput from "@/components/Inputs/TextInput";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { Button } from "@/components/ui/button";
import type { TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { Gift, Medal, Plus, Target, Trash2 } from "lucide-react";

type SellerCompetitionPrizesBlockProps = {
	prizes: TUseInternalSellerCompetitionState["state"]["prizes"];
	addPrize: TUseInternalSellerCompetitionState["addPrize"];
	updatePrize: TUseInternalSellerCompetitionState["updatePrize"];
	removePrize: TUseInternalSellerCompetitionState["removePrize"];
	organizationHasErp: boolean;
};

/**
 * Prêmios por rodada: por posição (1º, 2º...) e por pontuação mínima (todo mundo que bater a
 * marca). Os dois somam. O valor em dinheiro é opcional e é ele que leva o prêmio ao financeiro.
 */
export default function SellerCompetitionPrizesBlock({ prizes, addPrize, updatePrize, removePrize, organizationHasErp }: SellerCompetitionPrizesBlockProps) {
	return (
		<ResponsiveMenuSection title="PRÊMIOS (POR RODADA)" icon={<Gift className="h-4 min-h-4 w-4 min-w-4" />}>
			<p className="text-xs text-muted-foreground">
				Empatados numa posição premiada levam o prêmio dela, cada um. Quem não pontuou não é premiado.
				{organizationHasErp
					? " Prêmio com valor em dinheiro vira conta a pagar no financeiro quando a rodada é apurada."
					: " Você marca a entrega de cada prêmio no histórico da competição."}
			</p>
			{prizes.map((prize, index) => (
				<div key={`${prize.tipo}-${index}`} className="flex w-full flex-col gap-2 rounded-lg border border-border p-3">
					<div className="flex w-full items-center justify-between gap-2">
						<span className="flex items-center gap-1.5 text-sm font-bold">
							{prize.tipo === "POSICAO" ? <Medal className="size-4" /> : <Target className="size-4" />}
							{prize.tipo === "POSICAO" ? `${prize.posicao}º LUGAR` : "PONTUAÇÃO MÍNIMA"}
						</span>
						<Button variant="ghost-destructive" size="icon-sm" aria-label="Remover prêmio" onClick={() => removePrize(index)}>
							<Trash2 />
						</Button>
					</div>
					<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-[8rem_minmax(0,1fr)_11rem]">
						{prize.tipo === "POSICAO" ? (
							<NumberInput
								label="POSIÇÃO"
								placeholder="Ex.: 1"
								value={prize.posicao}
								handleChange={(value) => updatePrize(index, { ...prize, posicao: Math.max(1, Math.round(value)) })}
							/>
						) : (
							<NumberInput
								label="A PARTIR DE (PTS)"
								placeholder="Ex.: 500"
								value={prize.pontos}
								handleChange={(value) => updatePrize(index, { ...prize, pontos: value })}
							/>
						)}
						<TextInput
							label="PRÊMIO"
							placeholder="Ex.: Bônus de R$ 200, folga no sábado..."
							value={prize.descricao}
							handleChange={(value) => updatePrize(index, { ...prize, descricao: value })}
							required
						/>
						<NumberInput
							label="VALOR EM R$ (OPCIONAL)"
							placeholder="Sem valor"
							value={prize.valor ?? null}
							handleChange={(value) => updatePrize(index, { ...prize, valor: value || null })}
						/>
					</div>
				</div>
			))}
			<div className="flex w-full flex-wrap gap-2">
				<Button variant="outline" size="xs" onClick={() => addPrize("POSICAO")}>
					<Plus />
					PRÊMIO POR POSIÇÃO
				</Button>
				<Button variant="outline" size="xs" onClick={() => addPrize("PONTUACAO_MINIMA")}>
					<Plus />
					PRÊMIO POR PONTUAÇÃO
				</Button>
			</div>
		</ResponsiveMenuSection>
	);
}
