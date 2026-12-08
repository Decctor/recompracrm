import CheckboxInput from "@/components/Inputs/CheckboxInput";
import SelectInput from "@/components/Inputs/SelectInput";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import type { TSellerCompetitionIdentityDisplayEnum, TSellerCompetitionValueDisplayEnum } from "@/schemas/enums";
import type { TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { Eye } from "lucide-react";

const IDENTITY_OPTIONS = [
	{ id: "NOMINAL", value: "NOMINAL", label: "NOMES VISÍVEIS" },
	{ id: "ANONIMA", value: "ANONIMA", label: "ANÔNIMO: CADA UM SÓ SE VÊ" },
];
const VALUE_OPTIONS = [
	{ id: "SO_PONTOS", value: "SO_PONTOS", label: "SÓ OS PONTOS DOS COLEGAS" },
	{ id: "VALORES", value: "VALORES", label: "PONTOS E VALORES DOS COLEGAS" },
];
const WEEKDAY_OPTIONS = ["DOMINGO", "SEGUNDA", "TERÇA", "QUARTA", "QUINTA", "SEXTA", "SÁBADO"].map((label, index) => ({
	id: index,
	value: String(index),
	label,
}));
const HOUR_OPTIONS = Array.from({ length: 24 }, (_, hour) => ({ id: hour, value: String(hour), label: `${String(hour).padStart(2, "0")}:00` }));

type SellerCompetitionVisibilityBlockProps = {
	competition: TUseInternalSellerCompetitionState["state"]["competition"];
	updateCompetition: TUseInternalSellerCompetitionState["updateCompetition"];
};

/**
 * O que cada vendedor vê dos colegas e quando recebe o ranking. O gestor sempre vê tudo; o que fica
 * oculto nem sai do servidor, na tela, no link e na imagem do WhatsApp.
 */
export default function SellerCompetitionVisibilityBlock({ competition, updateCompetition }: SellerCompetitionVisibilityBlockProps) {
	const delivery = competition.envioRanking;
	const hasPartial = competition.recorrencia !== "SEMANAL";
	return (
		<ResponsiveMenuSection title="VISIBILIDADE E ENVIO" icon={<Eye className="h-4 min-h-4 w-4 min-w-4" />}>
			<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
				<SelectInput
					label="NOMES NO RANKING"
					value={competition.exibicaoIdentidade}
					resetOptionLabel="SELECIONE"
					options={IDENTITY_OPTIONS}
					handleChange={(value) => updateCompetition({ exibicaoIdentidade: value as TSellerCompetitionIdentityDisplayEnum })}
					onReset={() => updateCompetition({ exibicaoIdentidade: "NOMINAL" })}
				/>
				<SelectInput
					label="VALORES NO RANKING"
					value={competition.exibicaoValores}
					resetOptionLabel="SELECIONE"
					options={VALUE_OPTIONS}
					handleChange={(value) => updateCompetition({ exibicaoValores: value as TSellerCompetitionValueDisplayEnum })}
					onReset={() => updateCompetition({ exibicaoValores: "SO_PONTOS" })}
				/>
			</div>
			<p className="text-xs text-muted-foreground">
				{competition.exibicaoIdentidade === "ANONIMA"
					? "Cada vendedor vê a própria posição e a pontuação dos demais, sem saber de quem é."
					: "Todos veem quem está em cada posição."}{" "}
				{competition.exibicaoValores === "SO_PONTOS" ? "Quanto cada colega vendeu fica oculto." : "Os valores de cada critério ficam visíveis para todos."}
			</p>
			<CheckboxInput
				labelTrue="ENVIAR O RANKING NO WHATSAPP"
				labelFalse="ENVIAR O RANKING NO WHATSAPP"
				description="Pelo número da RecompraCRM, com uma imagem do placar na identidade da loja. O resultado sai quando cada rodada é apurada; em rodadas maiores que uma semana, também uma parcial semanal."
				checked={delivery.ativo}
				justify="justify-start"
				handleChange={(value) => updateCompetition({ envioRanking: { ...delivery, ativo: value } })}
			/>
			<div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
				{/* Rodada semanal não tem parcial: o resultado já sai toda semana. */}
				{hasPartial ? (
					<SelectInput
						label="DIA DA PARCIAL"
						value={String(delivery.diaSemana)}
						editable={delivery.ativo}
						resetOptionLabel="SELECIONE"
						options={WEEKDAY_OPTIONS}
						handleChange={(value) => updateCompetition({ envioRanking: { ...delivery, diaSemana: Number(value) } })}
						onReset={() => updateCompetition({ envioRanking: { ...delivery, diaSemana: 1 } })}
					/>
				) : null}
				<SelectInput
					label={hasPartial ? "HORÁRIO" : "HORÁRIO DA APURAÇÃO E DO ENVIO"}
					value={String(delivery.hora)}
					resetOptionLabel="SELECIONE"
					options={HOUR_OPTIONS}
					handleChange={(value) => updateCompetition({ envioRanking: { ...delivery, hora: Number(value) } })}
					onReset={() => updateCompetition({ envioRanking: { ...delivery, hora: 9 } })}
				/>
			</div>
			<p className="text-xs text-muted-foreground">
				A rodada é apurada nesse horário do dia seguinte ao último dia dela — a folga para as vendas das integrações chegarem. Depois de apurado, o
				resultado não muda.
			</p>
		</ResponsiveMenuSection>
	);
}
