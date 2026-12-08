"use client";

import TextInput from "@/components/Inputs/TextInput";
import SegmentedControl from "@/components/Utils/SegmentedControl";
import { Button } from "@/components/ui/button";
import { CASH_PRIZE_DEFAULT_DESCRIPTION } from "@/lib/seller-competitions/form";
import { cn } from "@/lib/utils";
import type { TSellerCompetitionStatePrize, TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { Gift, Info, Medal, Plus, Target, Trash2 } from "lucide-react";
import { resolveMedalClasses } from "../competition-visuals";
import { InlineNumber } from "./InlineNumber";

type TPrizeKind = "DINHEIRO" | "OUTRO";

export function resolvePrizeKind(prize: Pick<TSellerCompetitionStatePrize, "valor">): TPrizeKind {
	return prize.valor !== null && prize.valor !== undefined ? "DINHEIRO" : "OUTRO";
}

type PrizesFieldsProps = {
	prizes: TUseInternalSellerCompetitionState["state"]["prizes"];
	addPrize: TUseInternalSellerCompetitionState["addPrize"];
	updatePrize: TUseInternalSellerCompetitionState["updatePrize"];
	removePrize: TUseInternalSellerCompetitionState["removePrize"];
	organizationHasErp: boolean;
	editable?: boolean;
};

/**
 * Prêmios por rodada: o pódio (1º, 2º, 3º...) e as metas de pontuação (todo mundo que chegar lá).
 * Os dois somam. Cada prêmio é dinheiro — o valor leva ao financeiro — ou outra coisa descrita em
 * texto. A posição vem da ordem do pódio, sem campo para digitar.
 */
export function PrizesFields({ prizes, addPrize, updatePrize, removePrize, organizationHasErp, editable = true }: PrizesFieldsProps) {
	const podium = prizes
		.map((prize, index) => ({ prize, index }))
		.filter((item): item is { prize: Extract<TSellerCompetitionStatePrize, { tipo: "POSICAO" }>; index: number } => item.prize.tipo === "POSICAO")
		.sort((a, b) => a.prize.posicao - b.prize.posicao);
	const targets = prizes
		.map((prize, index) => ({ prize, index }))
		.filter((item): item is { prize: Extract<TSellerCompetitionStatePrize, { tipo: "PONTUACAO_MINIMA" }>; index: number } => item.prize.tipo === "PONTUACAO_MINIMA");
	const nextPosition = (podium.at(-1)?.prize.posicao ?? 0) + 1;

	return (
		<div className="flex w-full flex-col gap-5">
			<div className="flex flex-col gap-2">
				<div className="flex flex-col">
					<span className="flex items-center gap-1.5 text-sm font-semibold">
						<Medal className="size-4 text-brand" aria-hidden />
						Pódio
					</span>
					<span className="text-xs text-muted-foreground">Quem termina a rodada em cada posição. Empatados levam o prêmio da posição, cada um.</span>
				</div>
				{podium.length === 0 ? (
					<p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
						Sem prêmio por posição: a rodada vale pelo reconhecimento.
					</p>
				) : (
					podium.map(({ prize, index }) => (
						<PrizeRow
							key={`posicao-${prize.posicao}`}
							prize={prize}
							editable={editable}
							onChange={(next) => updatePrize(index, next)}
							onRemove={() => removePrize(index)}
							lead={<PositionMedal position={prize.posicao} />}
							title={`${prize.posicao}º lugar`}
						/>
					))
				)}
				{editable ? (
					<Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => addPrize("POSICAO")}>
						<Plus />
						PRÊMIO PARA O {nextPosition}º LUGAR
					</Button>
				) : null}
			</div>

			<div className="flex flex-col gap-2">
				<div className="flex flex-col">
					<span className="flex items-center gap-1.5 text-sm font-semibold">
						<Target className="size-4 text-primary" aria-hidden />
						Metas de pontuação
					</span>
					<span className="text-xs text-muted-foreground">Todo mundo que alcançar a pontuação ganha, independentemente da posição.</span>
				</div>
				{targets.map(({ prize, index }) => (
					<PrizeRow
						key={`meta-${index}`}
						prize={prize}
						editable={editable}
						onChange={(next) => updatePrize(index, next)}
						onRemove={() => removePrize(index)}
						lead={
							<span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
								<Target className="size-5" aria-hidden />
							</span>
						}
						title={
							<span className="flex flex-wrap items-center gap-2">
								<span>A partir de</span>
								<InlineNumber
									label="Pontuação mínima"
									placeholder="100"
									editable={editable}
									value={prize.pontos}
									onChange={(value) => updatePrize(index, { ...prize, pontos: value })}
								/>
								<span>pontos</span>
							</span>
						}
					/>
				))}
				{editable ? (
					<Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => addPrize("PONTUACAO_MINIMA")}>
						<Plus />
						PRÊMIO POR PONTUAÇÃO
					</Button>
				) : null}
			</div>

			<p className="flex items-start gap-1.5 text-xs text-muted-foreground">
				<Info className="mt-px size-3.5 shrink-0" aria-hidden />
				{organizationHasErp
					? "Prêmio em dinheiro vira conta a pagar no financeiro quando a rodada é apurada. Quem não pontuou não é premiado."
					: "Você marca a entrega de cada prêmio na aba Rodadas da competição. Quem não pontuou não é premiado."}
			</p>
		</div>
	);
}

function PositionMedal({ position }: { position: number }) {
	const medal = resolveMedalClasses(position);
	return (
		<span className={cn("flex size-10 shrink-0 flex-col items-center justify-center rounded-xl", medal.box)}>
			{position <= 3 ? <Medal className={cn("size-4", medal.icon)} aria-hidden /> : null}
			<span className="text-xs font-black leading-none tabular-nums">{position}º</span>
		</span>
	);
}

function PrizeRow({
	prize,
	editable,
	onChange,
	onRemove,
	lead,
	title,
}: {
	prize: TSellerCompetitionStatePrize;
	editable: boolean;
	onChange: (prize: TSellerCompetitionStatePrize) => void;
	onRemove: () => void;
	lead: React.ReactNode;
	title: React.ReactNode;
}) {
	const kind = resolvePrizeKind(prize);
	const switchKind = (next: TPrizeKind) => {
		if (next === kind) return;
		if (next === "DINHEIRO") onChange({ ...prize, valor: 0, descricao: prize.descricao.trim() ? prize.descricao : CASH_PRIZE_DEFAULT_DESCRIPTION });
		else onChange({ ...prize, valor: null, descricao: prize.descricao === CASH_PRIZE_DEFAULT_DESCRIPTION ? "" : prize.descricao });
	};
	return (
		<div className="flex w-full flex-col gap-3 rounded-xl border border-border bg-card p-3 shadow-2xs sm:flex-row sm:items-start">
			<div className="flex items-center gap-3 sm:w-44 sm:shrink-0">
				{lead}
				<span className="text-sm font-bold">{title}</span>
			</div>
			<div className="flex min-w-0 flex-1 flex-col gap-2">
				<SegmentedControl
					aria-label="Tipo do prêmio"
					value={kind}
					options={[
						{ value: "DINHEIRO", label: "Dinheiro" },
						{ value: "OUTRO", label: "Outro prêmio" },
					]}
					onChange={(value) => editable && switchKind(value)}
				/>
				{kind === "DINHEIRO" ? (
					<div className="flex flex-wrap items-center gap-2">
						<InlineNumber
							label="Valor do prêmio"
							prefix="R$"
							placeholder="0"
							editable={editable}
							value={prize.valor}
							onChange={(value) => onChange({ ...prize, valor: value })}
						/>
						<div className="min-w-48 flex-1">
							<TextInput
								label="Descrição do prêmio"
								showLabel={false}
								placeholder={CASH_PRIZE_DEFAULT_DESCRIPTION}
								value={prize.descricao}
								editable={editable}
								handleChange={(value) => onChange({ ...prize, descricao: value })}
							/>
						</div>
					</div>
				) : (
					<div className="flex items-center gap-2">
						<Gift className="size-4 shrink-0 text-muted-foreground" aria-hidden />
						<div className="min-w-0 flex-1">
							<TextInput
								label="Prêmio"
								showLabel={false}
								placeholder="Ex.: folga no sábado, vale-compras, jantar..."
								value={prize.descricao}
								editable={editable}
								handleChange={(value) => onChange({ ...prize, descricao: value })}
							/>
						</div>
					</div>
				)}
				{kind === "DINHEIRO" && !(prize.valor && prize.valor > 0) ? <span className="text-xs font-medium text-destructive">Informe o valor do prêmio.</span> : null}
				{kind === "OUTRO" && !prize.descricao.trim() ? <span className="text-xs font-medium text-destructive">Descreva o prêmio.</span> : null}
			</div>
			{editable ? (
				<Button type="button" variant="ghost-destructive" size="icon-sm" aria-label="Remover prêmio" className="self-end sm:self-start" onClick={onRemove}>
					<Trash2 />
				</Button>
			) : null}
		</div>
	);
}
