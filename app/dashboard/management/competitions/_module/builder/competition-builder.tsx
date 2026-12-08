"use client";

import { CompetitionSummary } from "@/components/SellerCompetitions/Form/CompetitionSummary";
import { CriteriaFields } from "@/components/SellerCompetitions/Form/CriteriaFields";
import { FormatFields } from "@/components/SellerCompetitions/Form/FormatFields";
import { ParticipantsFields } from "@/components/SellerCompetitions/Form/ParticipantsFields";
import { SellerViewPreview, WhatsappConversationPreview } from "@/components/SellerCompetitions/Form/Previews";
import { PrizesFields } from "@/components/SellerCompetitions/Form/PrizesFields";
import { VisibilityFields } from "@/components/SellerCompetitions/Form/VisibilityFields";
import SegmentedControl from "@/components/Utils/SegmentedControl";
import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import { createSellerCompetition } from "@/lib/mutations/seller-competitions";
import { appRoutes } from "@/lib/navigation/routes";
import { buildSellerCompetitionPayload, findFirstInvalidSellerCompetitionSection, validateSellerCompetitionSection } from "@/lib/seller-competitions/form";
import { cn } from "@/lib/utils";
import { type TSellerCompetitionState, useInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Check, Loader2, MessageCircle, Rocket, Save, Smartphone, Trophy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { COMPETITION_STAGE_ORDER, COMPETITION_STAGES, type TCompetitionStageId, stageForSection } from "./stages";

const BACK_TO_URL = appRoutes.management.competitions();

function stageErrors(state: TSellerCompetitionState, stage: TCompetitionStageId) {
	const section = COMPETITION_STAGES[stage].section;
	return section ? validateSellerCompetitionSection(state, section) : [];
}

/**
 * Construtor de competição: uma decisão por etapa, com a tela do vendedor (ou a imagem do WhatsApp)
 * ao lado mudando a cada escolha. Nada é gravado até a revisão — onde sai como rascunho ou já
 * publicada. Depois de criada, a competição vive na página dela.
 */
export function CompetitionBuilder({ organizationHasErp, organizationName }: { organizationHasErp: boolean; organizationName: string }) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const hook = useInternalSellerCompetitionState();
	const { state } = hook;
	const [currentStage, setCurrentStage] = useState<TCompetitionStageId>("formato");
	const [furthestIndex, setFurthestIndex] = useState(0);
	const [dirty, setDirty] = useState(false);
	const [previewMode, setPreviewMode] = useState<"VENDEDOR" | "WHATSAPP">("VENDEDOR");

	// Qualquer edição liga o aviso de saída; o estado inicial (padrões) não conta como trabalho.
	const [initialState] = useState(state);
	useEffect(() => {
		if (state !== initialState) setDirty(true);
	}, [state, initialState]);
	useEffect(() => {
		if (!dirty) return;
		function handleBeforeUnload(event: BeforeUnloadEvent) {
			event.preventDefault();
			event.returnValue = "";
		}
		window.addEventListener("beforeunload", handleBeforeUnload);
		return () => window.removeEventListener("beforeunload", handleBeforeUnload);
	}, [dirty]);

	const currentIndex = COMPETITION_STAGE_ORDER.indexOf(currentStage);

	// No celular as seis etapas não cabem: a barra rola sozinha até a etapa atual, que senão ficaria fora da tela.
	const stepperRef = useRef<HTMLOListElement>(null);
	useEffect(() => {
		const list = stepperRef.current;
		const active = list?.querySelector<HTMLElement>('[aria-current="step"]');
		if (!list || !active) return;
		const target = active.offsetLeft - list.offsetLeft - (list.clientWidth - active.offsetWidth) / 2;
		list.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
	}, [currentStage]);
	const errors = useMemo(() => stageErrors(state, currentStage), [state, currentStage]);
	const meta = COMPETITION_STAGES[currentStage];

	const goTo = (stage: TCompetitionStageId) => {
		const index = COMPETITION_STAGE_ORDER.indexOf(stage);
		setCurrentStage(stage);
		setFurthestIndex((furthest) => Math.max(furthest, index));
		window.scrollTo({ top: 0, behavior: "smooth" });
	};

	const { mutate, isPending, variables } = useMutation({
		mutationKey: ["create-seller-competition"],
		mutationFn: createSellerCompetition,
		onSuccess: async (response) => {
			setDirty(false);
			toast.success(response.message);
			await queryClient.invalidateQueries({ queryKey: ["seller-competitions"] });
			router.push(appRoutes.management.competition(response.data.insertedId));
		},
		onError: (error) => {
			setDirty(true);
			toast.error(getErrorMessage(error));
		},
	});

	const submit = (publish: boolean) => {
		const invalid = findFirstInvalidSellerCompetitionSection(state);
		if (invalid) {
			const stage = stageForSection(invalid);
			goTo(stage);
			toast.error(validateSellerCompetitionSection(state, invalid)[0] ?? "Revise os campos da etapa.");
			return;
		}
		// Sair da página depois de salvar não deve perguntar nada.
		setDirty(false);
		mutate({ ...buildSellerCompetitionPayload(state), publish });
	};

	const isReview = currentStage === "revisao";

	return (
		<div className="mx-auto flex w-full max-w-7xl flex-col gap-4 px-3 py-4 lg:px-6">
			<header className="flex w-full flex-col gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-sm">
				<div className="flex items-center gap-2">
					<Button type="button" variant="ghost" size="sm" asChild>
						<Link href={BACK_TO_URL}>
							<ArrowLeft />
							VOLTAR
						</Link>
					</Button>
					<span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
						<Trophy className="size-3.5 text-brand" aria-hidden />
						Nova competição
					</span>
				</div>
				<label className="flex flex-col gap-1">
					<span className="sr-only">Nome da competição</span>
					<input
						value={state.competition.titulo}
						onChange={(event) => hook.updateCompetition({ titulo: event.target.value })}
						placeholder="Dê um nome à competição — ex.: Desafio de Dezembro"
						maxLength={120}
						className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1 text-xl font-bold tracking-tight outline-none placeholder:font-medium placeholder:text-muted-foreground/60 hover:border-border focus:border-primary/50 focus:bg-background sm:text-2xl"
					/>
				</label>
			</header>

			<nav aria-label="Etapas da competição" className="w-full">
				<ol ref={stepperRef} className="flex w-full items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
					{COMPETITION_STAGE_ORDER.map((stageId, index) => {
						const stage = COMPETITION_STAGES[stageId];
						const Icon = stage.icon;
						const isActive = stageId === currentStage;
						const isReached = index <= furthestIndex;
						const hasErrors = isReached && !isActive && stageErrors(state, stageId).length > 0;
						const isComplete = isReached && !isActive && !hasErrors && index < furthestIndex;
						return (
							<li key={stageId} className="flex min-w-[128px] flex-1 items-center">
								<button
									type="button"
									disabled={!isReached}
									aria-current={isActive ? "step" : undefined}
									onClick={() => goTo(stageId)}
									className={cn(
										"flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
										isActive ? "bg-primary/10" : isReached && "hover:bg-primary/5",
									)}
								>
									<span
										className={cn(
											"flex size-7 shrink-0 items-center justify-center rounded-full border transition-colors",
											isActive && "border-primary bg-primary text-primary-foreground",
											isComplete && "border-primary bg-primary/15 text-primary",
											hasErrors && "border-warning bg-warning-surface text-warning-surface-foreground",
											!isActive && !isComplete && !hasErrors && "border-border text-muted-foreground",
										)}
									>
										{isComplete ? <Check className="size-3.5" aria-hidden /> : <Icon className="size-3.5" aria-hidden />}
									</span>
									<span className="flex min-w-0 flex-col">
										<span className="text-[0.65rem] font-medium text-muted-foreground">Etapa {index + 1}</span>
										<span className={cn("truncate text-xs font-semibold", isActive ? "text-foreground" : "text-foreground/70")}>{stage.label}</span>
									</span>
								</button>
							</li>
						);
					})}
				</ol>
			</nav>

			<div className={cn("grid w-full grid-cols-1 items-start gap-4", !isReview && "lg:grid-cols-[minmax(0,1fr)_400px]")}>
				<section className="flex w-full flex-col gap-5 rounded-2xl border border-border bg-background p-4 shadow-sm lg:p-5">
					<div className="flex flex-col gap-0.5">
						<h2 className="text-lg font-bold tracking-tight">{meta.title}</h2>
						<p className="text-sm text-muted-foreground">{meta.description}</p>
					</div>

					{currentStage === "formato" ? (
						<FormatFields
							competition={state.competition}
							period={state.period}
							updateCompetition={hook.updateCompetition}
							updatePeriod={hook.updatePeriod}
							lockedStart={false}
							showTitle={false}
						/>
					) : null}
					{currentStage === "pontuacao" ? (
						<CriteriaFields criteria={state.criteria} addCriterion={hook.addCriterion} updateCriterion={hook.updateCriterion} removeCriterion={hook.removeCriterion} />
					) : null}
					{currentStage === "premios" ? (
						<PrizesFields
							prizes={state.prizes}
							addPrize={hook.addPrize}
							updatePrize={hook.updatePrize}
							removePrize={hook.removePrize}
							organizationHasErp={organizationHasErp}
						/>
					) : null}
					{currentStage === "participantes" ? (
						<ParticipantsFields
							competition={state.competition}
							participantIds={state.participantIds}
							updateCompetition={hook.updateCompetition}
							updateParticipantIds={hook.updateParticipantIds}
						/>
					) : null}
					{currentStage === "visibilidade" ? <VisibilityFields competition={state.competition} updateCompetition={hook.updateCompetition} /> : null}
					{isReview ? (
						<div className="flex flex-col gap-5">
							<CompetitionSummary state={state} onEdit={(section) => goTo(section)} />
							<div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
								<PreviewFrame icon={Smartphone} title="O que o vendedor vê no app e no link">
									<SellerViewPreview state={state} />
								</PreviewFrame>
								<PreviewFrame icon={MessageCircle} title={state.competition.envioRanking.ativo ? "O que chega no WhatsApp" : "O que chegaria no WhatsApp (envio desligado)"}>
									<WhatsappConversationPreview state={state} organizationName={organizationName} />
								</PreviewFrame>
							</div>
						</div>
					) : null}

					<div className="flex w-full flex-col gap-2 border-t border-border pt-4">
						{errors.length > 0 ? (
							<ul className="flex flex-col gap-0.5 text-xs font-medium text-warning-surface-foreground">
								{errors.map((error) => (
									<li key={error}>{error}</li>
								))}
							</ul>
						) : null}
						<div className="flex w-full flex-wrap items-center justify-between gap-2">
							<Button type="button" variant="ghost" size="sm" disabled={currentIndex === 0} onClick={() => goTo(COMPETITION_STAGE_ORDER[currentIndex - 1] ?? "formato")}>
								<ArrowLeft />
								VOLTAR
							</Button>
							{isReview ? (
								<div className="flex flex-wrap items-center gap-2">
									<Button type="button" variant="outline" size="sm" disabled={isPending} onClick={() => submit(false)}>
										{isPending && variables?.publish === false ? <Loader2 className="animate-spin" /> : <Save />}
										SALVAR RASCUNHO
									</Button>
									<Button type="button" size="sm" disabled={isPending} onClick={() => submit(true)}>
										{isPending && variables?.publish === true ? <Loader2 className="animate-spin" /> : <Rocket />}
										PUBLICAR
									</Button>
								</div>
							) : (
								<Button type="button" size="sm" disabled={errors.length > 0} onClick={() => goTo(COMPETITION_STAGE_ORDER[currentIndex + 1] ?? "revisao")}>
									CONTINUAR
									<ArrowRight />
								</Button>
							)}
						</div>
					</div>
				</section>

				{!isReview ? (
					<aside className="hidden flex-col gap-3 lg:sticky lg:top-4 lg:flex">
						<div className="flex items-center justify-between gap-2">
							<span className="text-xs font-semibold text-muted-foreground">Prévia</span>
							<SegmentedControl
								aria-label="Prévia"
								value={previewMode}
								options={[
									{ value: "VENDEDOR", label: "Tela do vendedor" },
									{ value: "WHATSAPP", label: "WhatsApp" },
								]}
								onChange={setPreviewMode}
							/>
						</div>
						<div className="max-h-[calc(100vh-7rem)] overflow-y-auto rounded-2xl border border-dashed border-border bg-muted/20 p-2">
							{previewMode === "VENDEDOR" ? <SellerViewPreview state={state} /> : <WhatsappConversationPreview state={state} organizationName={organizationName} />}
						</div>
						<p className="text-[0.7rem] text-muted-foreground">
							{previewMode === "WHATSAPP" && !state.competition.envioRanking.ativo
								? "Envio desligado: nenhuma mensagem sai. Ligue em Visibilidade e envio."
								: "Um time de exemplo pontuado pelas suas regras, visto por um vendedor."}
						</p>
					</aside>
				) : null}
			</div>
		</div>
	);
}

function PreviewFrame({ icon: Icon, title, children }: { icon: typeof Smartphone; title: string; children: React.ReactNode }) {
	return (
		<div className="flex flex-col gap-2">
			<span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
				<Icon className="size-3.5" aria-hidden />
				{title}
			</span>
			<div className="flex flex-col gap-2 rounded-2xl border border-dashed border-border bg-muted/20 p-2">{children}</div>
		</div>
	);
}
