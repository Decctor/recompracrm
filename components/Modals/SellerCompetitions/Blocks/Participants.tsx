import CheckboxInput from "@/components/Inputs/CheckboxInput";
import MultipleSelectInput from "@/components/Inputs/MultipleSelectInput";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { useSellersSimplified } from "@/lib/queries/sellers";
import type { TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { Users } from "lucide-react";

type SellerCompetitionParticipantsBlockProps = {
	competition: TUseInternalSellerCompetitionState["state"]["competition"];
	participantIds: TUseInternalSellerCompetitionState["state"]["participantIds"];
	updateCompetition: TUseInternalSellerCompetitionState["updateCompetition"];
	updateParticipantIds: TUseInternalSellerCompetitionState["updateParticipantIds"];
};

/** 10–13 dígitos: o mesmo critério do envio. */
function hasDialablePhone(phone: string | null | undefined) {
	const digits = (phone ?? "").replace(/\D/g, "");
	return digits.length >= 10 && digits.length <= 13;
}

export default function SellerCompetitionParticipantsBlock({ competition, participantIds, updateCompetition, updateParticipantIds }: SellerCompetitionParticipantsBlockProps) {
	const { data: sellers } = useSellersSimplified();
	const allActive = competition.escopoParticipantes === "TODOS_ATIVOS";
	const participants = (sellers ?? []).filter((seller) => allActive || participantIds.includes(seller.id));
	const withoutPhone = participants.filter((seller) => !hasDialablePhone(seller.telefone)).length;

	return (
		<ResponsiveMenuSection title="PARTICIPANTES" icon={<Users className="h-4 min-h-4 w-4 min-w-4" />}>
			<CheckboxInput
				labelTrue="TODOS OS VENDEDORES ATIVOS"
				labelFalse="TODOS OS VENDEDORES ATIVOS"
				description="Quem for cadastrado depois entra automaticamente. Desmarque para escolher quem participa."
				checked={allActive}
				justify="justify-start"
				handleChange={(value) => updateCompetition({ escopoParticipantes: value ? "TODOS_ATIVOS" : "SELECIONADOS" })}
			/>
			{!allActive ? (
				<MultipleSelectInput
					label="VENDEDORES"
					selected={participantIds}
					resetOptionLabel="NENHUM VENDEDOR"
					options={(sellers ?? []).map((seller) => ({ id: seller.id, value: seller.id, label: seller.nome }))}
					handleChange={(value) => updateParticipantIds(value)}
					onReset={() => updateParticipantIds([])}
				/>
			) : null}
			{sellers && withoutPhone > 0 ? (
				<p className="text-xs text-muted-foreground">
					{withoutPhone === 1 ? "1 participante está sem celular" : `${withoutPhone} participantes estão sem celular`} no cadastro e não vai receber o
					ranking no WhatsApp. Ele continua concorrendo e vê o ranking no app.
				</p>
			) : null}
		</ResponsiveMenuSection>
	);
}
