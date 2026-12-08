"use client";

import type { TGetSellerCompetitionsOutputById } from "@/app/api/seller-competitions/route";
import { CriteriaFields } from "@/components/SellerCompetitions/Form/CriteriaFields";
import { FormatFields } from "@/components/SellerCompetitions/Form/FormatFields";
import { ParticipantsFields } from "@/components/SellerCompetitions/Form/ParticipantsFields";
import { PrizesFields } from "@/components/SellerCompetitions/Form/PrizesFields";
import { VisibilityFields } from "@/components/SellerCompetitions/Form/VisibilityFields";
import SectionApplyBar from "@/components/Utils/SectionApplyBar";
import { Section } from "@/components/ui/section";
import type { TSellerCompetitionFormSection } from "@/lib/seller-competitions/form";
import { useSellerCompetitionSectionEditor, type TUseSellerCompetitionSectionEditor } from "@/state-hooks/use-seller-competition-section-editor";
import { CalendarRange, Eye, Gift, Info, Sparkles, Users } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type SectionCallbacks = { onMutate?: () => void; onSettled?: () => void };

type CompetitionRegistryTabProps = {
	competition: TGetSellerCompetitionsOutputById;
	canEdit: boolean;
	organizationHasErp: boolean;
	callbacks: SectionCallbacks;
};

/**
 * O cadastro da competição editável no lugar, seção por seção, com barra de aplicar — o idioma do
 * cadastro de cupom. Cancelada, fica só leitura. Mudanças de regra valem da rodada em andamento em
 * diante: rodada apurada guarda as regras com que foi apurada.
 */
export function CompetitionRegistryTab({ competition, canEdit, organizationHasErp, callbacks }: CompetitionRegistryTabProps) {
	const isCancelled = competition.situacao === "CANCELADA";
	const editable = canEdit && !isCancelled;
	const lockedStart = competition.periodosApurados > 0;

	return (
		<fieldset disabled={!editable} className="flex w-full min-w-0 flex-col gap-6">
			{!isCancelled && competition.situacao !== "RASCUNHO" ? (
				<p className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
					<Info className="mt-px size-3.5 shrink-0" aria-hidden />
					Mudanças nas regras e nos prêmios valem para a rodada em andamento e as próximas. Rodadas já apuradas guardam as regras com que foram apuradas.
				</p>
			) : null}
			{isCancelled ? (
				<p className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
					<Info className="mt-px size-3.5 shrink-0" aria-hidden />
					Competição cancelada: o cadastro fica só para consulta.
				</p>
			) : null}

			<EditableSection competition={competition} section="FORMATO" icon={CalendarRange} title="Formato e datas" callbacks={callbacks}>
				{(editor) => (
					<FormatFields
						competition={editor.state.competition}
						period={editor.state.period}
						updateCompetition={editor.updateCompetition}
						updatePeriod={editor.updatePeriod}
						lockedStart={lockedStart}
					/>
				)}
			</EditableSection>
			<EditableSection competition={competition} section="PONTUACAO" icon={Sparkles} title="Pontuação" callbacks={callbacks}>
				{(editor) => (
					<CriteriaFields
						criteria={editor.state.criteria}
						addCriterion={editor.addCriterion}
						updateCriterion={editor.updateCriterion}
						removeCriterion={editor.removeCriterion}
						editable={editable}
					/>
				)}
			</EditableSection>
			<EditableSection competition={competition} section="PREMIOS" icon={Gift} title="Prêmios por rodada" callbacks={callbacks}>
				{(editor) => (
					<PrizesFields
						prizes={editor.state.prizes}
						addPrize={editor.addPrize}
						updatePrize={editor.updatePrize}
						removePrize={editor.removePrize}
						organizationHasErp={organizationHasErp}
						editable={editable}
					/>
				)}
			</EditableSection>
			<EditableSection competition={competition} section="PARTICIPANTES" icon={Users} title="Participantes" callbacks={callbacks}>
				{(editor) => (
					<ParticipantsFields
						competition={editor.state.competition}
						participantIds={editor.state.participantIds}
						updateCompetition={editor.updateCompetition}
						updateParticipantIds={editor.updateParticipantIds}
						editable={editable}
					/>
				)}
			</EditableSection>
			<EditableSection competition={competition} section="VISIBILIDADE" icon={Eye} title="Visibilidade e envio" callbacks={callbacks}>
				{(editor) => <VisibilityFields competition={editor.state.competition} updateCompetition={editor.updateCompetition} editable={editable} />}
			</EditableSection>
		</fieldset>
	);
}

function EditableSection({
	competition,
	section,
	icon: Icon,
	title,
	callbacks,
	children,
}: {
	competition: TGetSellerCompetitionsOutputById;
	section: TSellerCompetitionFormSection;
	icon: LucideIcon;
	title: string;
	callbacks: SectionCallbacks;
	children: (editor: TUseSellerCompetitionSectionEditor) => ReactNode;
}) {
	const editor = useSellerCompetitionSectionEditor({ competition, section, callbacks });
	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon>
					<Icon />
				</Section.Icon>
				<Section.Title>{title}</Section.Title>
			</Section.Header>
			<Section.Body>
				{children(editor)}
				{editor.errors.length > 0 ? (
					<ul className="flex flex-col gap-0.5 text-xs font-medium text-warning-surface-foreground">
						{editor.errors.map((error) => (
							<li key={error}>{error}</li>
						))}
					</ul>
				) : null}
				<SectionApplyBar
					isDirty={editor.isDirty}
					isPending={editor.isPending}
					disabled={editor.errors.length > 0}
					disabledReason={editor.errors[0] ?? null}
					onApply={editor.apply}
					onDiscard={editor.discard}
				/>
			</Section.Body>
		</Section.Root>
	);
}
