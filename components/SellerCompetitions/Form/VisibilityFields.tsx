"use client";

import SelectInput from "@/components/Inputs/SelectInput";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { BadgeDollarSign, Eye, EyeOff, Hash, MessageCircle, UserRound } from "lucide-react";
import { OptionCards } from "./OptionCards";

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WEEKDAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({ id: hour, value: String(hour), label: `${String(hour).padStart(2, "0")}:00` }));

export function formatDeliveryHour(hour: number) {
	return `${String(hour).padStart(2, "0")}h`;
}

/** "Resultado às 09h do dia seguinte a cada rodada; parcial toda segunda às 09h." */
export function describeRankingDelivery(competition: Pick<TUseInternalSellerCompetitionState["state"]["competition"], "envioRanking" | "recorrencia">) {
	const delivery = competition.envioRanking;
	if (!delivery.ativo) return "Sem envio no WhatsApp. O ranking fica no app e no link de cada vendedor.";
	const result = `Resultado às ${formatDeliveryHour(delivery.hora)} do dia seguinte ao fim de cada rodada`;
	if (competition.recorrencia === "SEMANAL") return `${result}.`;
	return `${result}; parcial toda ${WEEKDAY_NAMES[delivery.diaSemana]} às ${formatDeliveryHour(delivery.hora)}.`;
}

type VisibilityFieldsProps = {
	competition: TUseInternalSellerCompetitionState["state"]["competition"];
	updateCompetition: TUseInternalSellerCompetitionState["updateCompetition"];
	editable?: boolean;
};

/**
 * O que cada vendedor vê dos colegas e quando recebe o ranking. O gestor sempre vê tudo; o que fica
 * oculto nem sai do servidor — na tela, no link e na imagem do WhatsApp.
 */
export function VisibilityFields({ competition, updateCompetition, editable = true }: VisibilityFieldsProps) {
	const delivery = competition.envioRanking;
	const hasPartial = competition.recorrencia !== "SEMANAL";
	const anonymous = competition.exibicaoIdentidade === "ANONIMA";
	const showValues = competition.exibicaoValores === "VALORES";

	return (
		<div className="flex w-full flex-col gap-5">
			<OptionCards
				label="Nomes no ranking"
				value={competition.exibicaoIdentidade}
				disabled={!editable}
				options={[
					{ value: "NOMINAL", label: "Nomes visíveis", description: "Todos veem quem está em cada posição.", icon: Eye, tone: "primary" },
					{
						value: "ANONIMA",
						label: "Anônimo",
						description: "Cada um vê a própria posição e os pontos dos outros, sem saber de quem são.",
						icon: EyeOff,
						tone: "neutral",
					},
				]}
				onChange={(value) => updateCompetition({ exibicaoIdentidade: value })}
			/>
			<OptionCards
				label="Números dos colegas"
				value={competition.exibicaoValores}
				disabled={!editable}
				options={[
					{ value: "SO_PONTOS", label: "Só os pontos", description: "Quanto cada colega vendeu fica oculto.", icon: Hash, tone: "info" },
					{
						value: "VALORES",
						label: "Pontos e valores",
						description: "O valor de cada critério fica visível para todos.",
						icon: BadgeDollarSign,
						tone: "success",
					},
				]}
				onChange={(value) => updateCompetition({ exibicaoValores: value })}
			/>

			<div className="flex flex-col gap-1.5">
				<span className="text-xs font-medium text-muted-foreground">Como um vendedor vê um colega</span>
				<div className="flex items-center gap-3 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
					<span className="w-6 text-center text-sm font-black tabular-nums text-muted-foreground">2º</span>
					{anonymous ? (
						<span className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
							<UserRound className="size-4" aria-hidden />
						</span>
					) : (
						<span className="flex size-8 items-center justify-center rounded-full bg-primary/10 text-[0.65rem] font-bold text-primary">MS</span>
					)}
					<span className="flex min-w-0 flex-1 flex-col">
						<span className={cn("truncate text-sm font-semibold", anonymous && "text-muted-foreground")}>{anonymous ? "Vendedor oculto" : "Maria Souza"}</span>
						<span className="truncate text-xs text-muted-foreground">{showValues ? "R$ 12.480,00 vendidos · 96 vendas" : "Valores ocultos"}</span>
					</span>
					<span className="text-sm font-black tabular-nums">1.248 pts</span>
				</div>
			</div>

			<div className={cn("flex flex-col gap-4 rounded-xl border p-3.5 transition-colors", delivery.ativo ? "border-success/40 bg-success/[0.04]" : "border-border bg-card")}>
				<label className="flex cursor-pointer items-start gap-3">
					<span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", delivery.ativo ? "bg-success/15 text-success" : "bg-muted text-muted-foreground")}>
						<MessageCircle className="size-[18px]" aria-hidden />
					</span>
					<span className="flex min-w-0 flex-1 flex-col gap-0.5">
						<span className="text-sm font-semibold">Enviar o ranking no WhatsApp</span>
						<span className="text-xs leading-snug text-muted-foreground">
							Pelo número da RecompraCRM, com uma imagem do placar nas cores da loja. A imagem mostra só pontos, nunca dinheiro.
						</span>
					</span>
					<Switch
						checked={delivery.ativo}
						disabled={!editable}
						aria-label="Enviar o ranking no WhatsApp"
						onCheckedChange={(value) => updateCompetition({ envioRanking: { ...delivery, ativo: value } })}
					/>
				</label>
				{delivery.ativo ? (
					<div className="flex flex-col gap-3 border-t border-success/20 pt-3">
						{/* Rodada semanal não tem parcial: o resultado já sai toda semana. */}
						{hasPartial ? (
							<div className="flex flex-col gap-1.5">
								<span className="text-xs font-medium text-muted-foreground">Dia da parcial semanal</span>
								<div role="radiogroup" aria-label="Dia da parcial" className="flex flex-wrap gap-1.5">
									{WEEKDAYS.map((label, day) => {
										const selected = delivery.diaSemana === day;
										return (
											<button
												key={label}
												type="button"
												role="radio"
												aria-checked={selected}
												disabled={!editable}
												onClick={() => updateCompetition({ envioRanking: { ...delivery, diaSemana: day } })}
												className={cn(
													"h-8 min-w-11 rounded-lg border px-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed",
													selected ? "border-success bg-success text-white" : "border-border bg-card hover:border-success/40",
												)}
											>
												{label}
											</button>
										);
									})}
								</div>
							</div>
						) : null}
						<p className="text-xs font-medium text-success">{describeRankingDelivery(competition)}</p>
					</div>
				) : null}
				<div className="w-full sm:max-w-64">
					<SelectInput
						label={delivery.ativo ? "Horário da apuração e do envio" : "Horário da apuração"}
						value={String(delivery.hora)}
						editable={editable}
						resetOptionLabel="SELECIONE"
						options={HOUR_OPTIONS}
						handleChange={(value) => updateCompetition({ envioRanking: { ...delivery, hora: Number(value) } })}
						onReset={() => updateCompetition({ envioRanking: { ...delivery, hora: 9 } })}
					/>
				</div>
				<p className="text-xs text-muted-foreground">
					A rodada é apurada nesse horário do dia seguinte ao último dia dela — a folga para as vendas das integrações chegarem. Depois de apurado, o resultado
					não muda.
				</p>
			</div>
		</div>
	);
}
