"use client";

import { QuantityStepper } from "@/components/StagedFlow/controls";
import { STAGED_FLOW_TONE_CLASSES } from "@/components/StagedFlow/tones";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatToMoney } from "@/lib/formatting";
import { formatMoneyInput, parseDecimalInput, useDecimalDraft } from "@/lib/hooks/use-decimal-draft";
import {
	STOCK_LOSS_REASONS_LABELS,
	STOCK_MOVEMENT_MAX_BACKDATE_DAYS,
	STOCK_MOVEMENT_NATURES,
	STOCK_MOVEMENT_NATURES_BY_DIRECTION,
} from "@/lib/stock/movement-natures";
import { cn } from "@/lib/utils";
import { StockLossReasonEnum } from "@/schemas/enums";
import dayjs from "dayjs";
import {
	AlertTriangle,
	ArrowUpDown,
	ArrowDownToLine,
	ArrowUpFromLine,
	CalendarClock,
	CalendarDays,
	ChevronDown,
	CircleAlert,
	Clock,
	History,
	Layers,
	PackageMinus,
	PackageOpen,
	Plus,
	Tag,
	X,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { formatLineQuantity, type TMovementLine, type TMovementLineContext, type TResolvedMovementLine } from "../helpers/lines";
import { useMovement } from "../components/movement-provider";
import {
	ChoicePill,
	formatDateTimeShort,
	ItemThumb,
	NATURE_ICONS,
	NATURE_TONES,
	NaturePill,
	Segmented,
	TONE_CLASSES,
} from "../components/movement-ui";

/**
 * Etapa 2. Em cima, um painel com o que vale para todos (quando, como informar, motivo); embaixo,
 * uma linha densa por item com só o que muda por item. O painel ocupa a altura do seu conteúdo:
 * nada de cartões lado a lado esticados até o vizinho mais alto.
 */
export default function StageQuantities() {
	const { direction, setDirection, lines, contextError } = useMovement();

	return (
		<section className="flex flex-col gap-4">
			<div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
				<div className="flex flex-col gap-1">
					<h2 className="text-[22px] font-extrabold tracking-tight">{direction === "SAIDA" ? "Quanto saiu, e por quê?" : "Quanto entrou, e por quê?"}</h2>
					<p className="text-sm text-muted-foreground">O que está no painel vale para todos os itens.</p>
				</div>
				{/* Também aqui: quem chega pelo produto pula a etapa de itens, onde a direção é escolhida. */}
				<Segmented
					ariaLabel="Direção da movimentação"
					value={direction}
					onChange={setDirection}
					options={[
						{ value: "SAIDA", label: "Saída", icon: ArrowUpFromLine, tone: "warning" },
						{ value: "ENTRADA", label: "Entrada", icon: ArrowDownToLine, tone: "success" },
					]}
				/>
			</div>

			<SettingsPanel />

			{contextError ? (
				<p className={cn("flex items-start gap-2 rounded-xl px-4 py-3 text-sm font-medium", STAGED_FLOW_TONE_CLASSES.bad)}>
					<CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
					{contextError}
				</p>
			) : null}

			<div className="flex flex-col gap-2">
				<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-1">
					<h3 className="text-label text-muted-foreground">
						{lines.length} {lines.length === 1 ? "item" : "itens"}
					</h3>
					<p className="text-[0.8rem] text-muted-foreground">Toque no motivo de um item para trocar só o dele.</p>
				</div>
				<ul className="flex flex-col gap-2">
					{lines.map((line) => (
						<li key={line.key}>
							<LineRow line={line} />
						</li>
					))}
				</ul>
			</div>
		</section>
	);
}

// Painel geral -----------------------------------------------------------------------------------

function PanelLabel({ icon: Icon, children }: { icon: typeof Clock; children: ReactNode }) {
	return (
		<span className="flex items-center gap-1.5 text-label text-muted-foreground">
			<Icon className="h-3.5 w-3.5" />
			{children}
		</span>
	);
}

function SettingsPanel() {
	const { direction } = useMovement();
	return (
		<section className="flex flex-col rounded-2xl border border-border bg-card shadow-sm">
			<div className="flex flex-col gap-4 p-4 lg:flex-row lg:items-start lg:gap-8">
				<WhenSection />
				{direction === "SAIDA" ? <ModeSection /> : null}
			</div>
			<div className="border-t border-border p-4">
				<NatureSection />
			</div>
		</section>
	);
}

function endOfYesterday(now: Date) {
	return dayjs(now).subtract(1, "day").hour(23).minute(59).second(0).millisecond(0).toDate();
}

function toInputValue(date: Date) {
	return dayjs(date).format("YYYY-MM-DDTHH:mm");
}

function WhenSection() {
	const { movementDate, setMovementDate, dateIssue } = useMovement();
	const [customOpen, setCustomOpen] = useState(false);
	const now = new Date();
	const yesterday = endOfYesterday(now);
	const isYesterday = movementDate?.getTime() === yesterday.getTime() && !customOpen;
	const isCustom = customOpen || (!!movementDate && !isYesterday);

	return (
		<div className="flex min-w-0 flex-1 flex-col gap-2">
			<PanelLabel icon={CalendarClock}>Quando</PanelLabel>
			<div className="flex flex-wrap items-center gap-2">
				<ChoicePill
					selected={!movementDate && !customOpen}
					onClick={() => {
						setMovementDate(null);
						setCustomOpen(false);
					}}
				>
					<Clock className="h-4 w-4" />
					Agora
				</ChoicePill>
				<ChoicePill
					selected={isYesterday}
					onClick={() => {
						setMovementDate(yesterday);
						setCustomOpen(false);
					}}
				>
					<History className="h-4 w-4" />
					Fechamento de ontem
				</ChoicePill>
				{isCustom ? (
					<label className="flex h-11 items-center gap-2 rounded-full border border-primary bg-primary/5 pr-2 pl-4 focus-within:ring-[3px] focus-within:ring-ring/50">
						<CalendarDays className="h-4 w-4 shrink-0 text-primary" />
						<span className="sr-only">Data e hora da movimentação</span>
						<input
							type="datetime-local"
							autoFocus={customOpen && !movementDate}
							value={movementDate ? toInputValue(movementDate) : ""}
							min={toInputValue(dayjs(now).subtract(STOCK_MOVEMENT_MAX_BACKDATE_DAYS, "day").toDate())}
							max={toInputValue(now)}
							onChange={(event) => setMovementDate(event.target.value ? dayjs(event.target.value).toDate() : null)}
							className="text-numeric h-full min-w-0 bg-transparent text-sm font-semibold outline-none"
						/>
					</label>
				) : (
					<ChoicePill selected={false} onClick={() => setCustomOpen(true)}>
						<CalendarDays className="h-4 w-4" />
						Outra data
					</ChoicePill>
				)}
			</div>
			{dateIssue ? (
				<p className="flex items-center gap-1.5 text-[0.8rem] font-semibold text-destructive">
					<CircleAlert className="h-3.5 w-3.5 shrink-0" />
					{dateIssue}
				</p>
			) : movementDate ? (
				<p className={cn("flex w-fit items-center gap-1.5 rounded-lg px-2.5 py-1 text-[0.8rem] font-semibold", TONE_CLASSES.info.tile)}>
					<History className="h-3.5 w-3.5 shrink-0" />
					Retroativo: saldos de {formatDateTimeShort(movementDate)}
				</p>
			) : null}
		</div>
	);
}

function ModeSection() {
	const { globalMode, setGlobalMode } = useMovement();
	return (
		<div className="flex flex-col gap-2 lg:w-[320px]">
			<PanelLabel icon={PackageOpen}>Informar</PanelLabel>
			<Segmented
				ariaLabel="Como informar as quantidades"
				value={globalMode}
				onChange={setGlobalMode}
				options={[
					{ value: "SAIU", label: "Quanto saiu", icon: PackageMinus },
					{ value: "SOBROU", label: "Quanto sobrou", icon: PackageOpen },
				]}
			/>
			<p className="text-[0.8rem] text-muted-foreground">
				{globalMode === "SOBROU" ? "Conte o que ficou; a saída é o saldo menos a sobra." : "Informe a quantidade que saiu de cada item."}
			</p>
		</div>
	);
}

function NatureSection() {
	const { direction, defaultNature, setDefaultNature } = useMovement();
	return (
		<div className="flex flex-col gap-2">
			<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
				<PanelLabel icon={Tag}>Motivo para todos</PanelLabel>
				<p className="text-[0.8rem] text-muted-foreground">{STOCK_MOVEMENT_NATURES[defaultNature].description}</p>
			</div>
			<div className="flex flex-wrap gap-2">
				{STOCK_MOVEMENT_NATURES_BY_DIRECTION[direction].map((natureza) => (
					<NaturePill key={natureza} natureza={natureza} selected={natureza === defaultNature} onClick={() => setDefaultNature(natureza)} />
				))}
			</div>
		</div>
	);
}

// Linha do item ----------------------------------------------------------------------------------

/** Falta de valor não é erro: a barra de baixo já diz o que falta. Vermelho fica para o que está errado. */
function isMissingValue(line: TMovementLine, resolved: TResolvedMovementLine) {
	return resolved.mode === "SOBROU" ? line.remaining == null : line.quantity == null || line.quantity <= 0;
}

function LineRow({ line }: { line: TMovementLine }) {
	const { direction, contextByKey, resolvedByKey, removeLine, movementDate, contextLoading } = useMovement();
	const [natureOpen, setNatureOpen] = useState(false);
	const context = contextByKey.get(line.key) ?? null;
	const resolved = resolvedByKey.get(line.key);
	if (!resolved) return null;
	const inflow = direction === "ENTRADA";
	const fullName = line.varianteNome ? `${line.nome} · ${line.varianteNome}` : line.nome;
	const issue = resolved.issue && !contextLoading && !isMissingValue(line, resolved) ? resolved.issue : null;
	const hasExtras = resolved.natureza === "PERDA" || inflow || (!!context && context.lotes.length > 0);

	const removeButton = (
		<Button
			type="button"
			variant="ghost"
			size="icon"
			className="h-11 w-11 shrink-0 rounded-full text-muted-foreground hover:text-destructive"
			aria-label={`Remover ${fullName}`}
			onClick={() => removeLine(line.key)}
		>
			<X className="h-5 w-5" />
		</Button>
	);

	return (
		<article
			className={cn(
				"flex flex-col gap-3 rounded-2xl border bg-card p-3 shadow-sm transition-colors",
				issue ? "border-destructive/60" : "border-border",
				resolved.ignored && "bg-muted/40",
			)}
		>
			<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
				<div className="flex min-w-0 basis-full items-center gap-3 md:basis-0 md:grow">
					<ItemThumb name={line.nome} imageUrl={line.imagemCapaUrl} />
					<div className="flex min-w-0 flex-1 flex-col gap-0.5">
						<span className="line-clamp-2 text-[0.95rem] font-bold leading-snug tracking-tight">{fullName}</span>
						<BalanceLine line={line} context={context} movementDate={movementDate} />
						<OutflowFromRemaining line={line} resolved={resolved} context={context} />
					</div>
					<span className="md:hidden">{removeButton}</span>
				</div>
				<QuantityBlock line={line} resolved={resolved} />
				<NatureChip line={line} resolved={resolved} open={natureOpen} onToggle={() => setNatureOpen((prev) => !prev)} />
				<span className="hidden md:block">{removeButton}</span>
			</div>

			{natureOpen ? <ItemOptions line={line} resolved={resolved} onDone={() => setNatureOpen(false)} /> : null}

			{hasExtras ? (
				<div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-t border-dashed border-border pt-3">
					{resolved.natureza === "PERDA" ? <LossReasonField line={line} /> : null}
					{!inflow && context && context.lotes.length > 0 ? <LotField line={line} context={context} /> : null}
					{inflow ? <InflowFields line={line} resolved={resolved} context={context} /> : null}
				</div>
			) : null}

			{issue ? (
				<p className="flex items-start gap-1.5 text-sm font-semibold text-destructive">
					<CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />
					{issue}
				</p>
			) : null}
			{resolved.warning ? (
				<p className={cn("flex items-start gap-2 rounded-xl px-3 py-2 text-sm font-medium", STAGED_FLOW_TONE_CLASSES.warn)}>
					<AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
					{resolved.warning}
				</p>
			) : null}
		</article>
	);
}

function BalanceLine({ line, context, movementDate }: { line: TMovementLine; context: TMovementLineContext | null; movementDate: Date | null }) {
	if (!context) return <Skeleton className="h-4 w-32" />;
	const unit = line.unidade;
	const changed = movementDate && Math.abs(context.saldoNaData - context.saldoAtual) > 1e-9;
	return (
		<span className="text-numeric truncate text-[0.8rem] text-muted-foreground">
			Saldo <span className="font-semibold text-foreground/80">{formatLineQuantity(movementDate ? context.saldoNaData : context.saldoAtual, unit)}</span>
			{movementDate ? ` em ${formatDateTimeShort(movementDate)}` : null}
			{changed ? ` · hoje ${formatLineQuantity(context.saldoAtual, unit)}` : null}
		</span>
	);
}

/** No modo sobrou, a saída calculada fica junto do saldo de onde ela sai. */
function OutflowFromRemaining({
	line,
	resolved,
	context,
}: {
	line: TMovementLine;
	resolved: TResolvedMovementLine;
	context: TMovementLineContext | null;
}) {
	if (resolved.mode !== "SOBROU" || !context || line.remaining == null || resolved.issue) return null;
	return (
		<span className={cn("text-numeric text-[0.8rem] font-bold", resolved.ignored ? "text-muted-foreground" : "text-foreground")}>
			{resolved.ignored ? "Nada saiu: o item fica de fora" : `Saiu ${formatLineQuantity(resolved.quantity ?? 0, line.unidade)}`}
		</span>
	);
}

/**
 * Uma linha só, na altura do stepper: rótulo do modo, stepper e o atalho "Acabou". O modo deste item
 * se troca no painel do motivo, para nada aqui embaixo desalinhar a linha.
 */
function QuantityBlock({ line, resolved }: { line: TMovementLine; resolved: TResolvedMovementLine }) {
	const { direction, globalMode, updateLine } = useMovement();
	const inflow = direction === "ENTRADA";
	const sobrou = resolved.mode === "SOBROU";
	// Tocar no rótulo alterna o modo só deste item; voltar ao modo do painel limpa a exceção.
	const toggleMode = () => {
		const nextMode = sobrou ? "SAIU" : "SOBROU";
		updateLine(line.key, { mode: nextMode === globalMode ? null : nextMode });
	};
	const unit = line.unidade;
	const label = inflow ? "Quanto entrou" : sobrou ? "Quanto sobrou" : "Quanto saiu";

	return (
		<div className="flex items-center gap-2">
			{inflow ? null : (
				<Button
					type="button"
					variant="ghost"
					onClick={toggleMode}
					aria-label={`${sobrou ? "Informando quanto sobrou" : "Informando quanto saiu"} de ${line.nome}. Trocar para ${sobrou ? "quanto saiu" : "quanto sobrou"}.`}
					className={cn("h-11 w-[104px] shrink-0 justify-end gap-1.5 rounded-full px-3 text-label", line.mode ? "text-primary" : "text-muted-foreground")}
				>
					<ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
					{sobrou ? "Sobrou" : "Saiu"}
				</Button>
			)}
			<QuantityStepper
				size="md"
				value={(sobrou ? line.remaining : line.quantity) ?? 0}
				unit={unit}
				step={unit === "UN" ? 1 : 0.5}
				min={0}
				onChange={(value) => updateLine(line.key, sobrou ? { remaining: value } : { quantity: value })}
				decreaseLabel={`Diminuir ${label.toLowerCase()}`}
				increaseLabel={`Aumentar ${label.toLowerCase()}`}
				inputLabel={label}
				showZero={sobrou && line.remaining === 0}
				onClear={() => updateLine(line.key, sobrou ? { remaining: null } : { quantity: null })}
			/>
			{sobrou ? (
				<ChoicePill size="sm" selected={line.remaining === 0} onClick={() => updateLine(line.key, { remaining: 0 })}>
					Acabou
				</ChoicePill>
			) : null}
		</div>
	);
}

/** O motivo do item: herdado (tracejado, "geral") ou próprio (na cor do motivo). */
function NatureChip({
	line,
	resolved,
	open,
	onToggle,
}: {
	line: TMovementLine;
	resolved: TResolvedMovementLine;
	open: boolean;
	onToggle: () => void;
}) {
	const Icon = NATURE_ICONS[resolved.natureza];
	const tone = NATURE_TONES[resolved.natureza];
	const overridden = line.nature != null;

	return (
		<button
			type="button"
			aria-expanded={open}
			aria-label={`Motivo de ${line.nome}: ${STOCK_MOVEMENT_NATURES[resolved.natureza].label}${overridden ? "" : " (geral)"}. Trocar o motivo ou como informar este item.`}
			onClick={onToggle}
			className={cn(
				"inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 md:ml-auto",
				overridden ? TONE_CLASSES[tone].selected : "border-dashed border-border text-foreground hover:bg-muted/60",
			)}
		>
			<Icon className={cn("h-4 w-4 shrink-0", !overridden && TONE_CLASSES[tone].icon)} />
			<span className="truncate">{STOCK_MOVEMENT_NATURES[resolved.natureza].label}</span>
			{overridden ? null : <span className="font-medium text-muted-foreground">· geral</span>}
			<ChevronDown className={cn("h-3.5 w-3.5 shrink-0 opacity-60 transition-transform", open && "rotate-180")} />
		</button>
	);
}

/** O que este item faz diferente do painel geral: o motivo e, na saída, como informar. */
function ItemOptions({ line, resolved, onDone }: { line: TMovementLine; resolved: TResolvedMovementLine; onDone: () => void }) {
	const { direction, globalMode, updateLine } = useMovement();
	const overridden = line.nature != null;
	return (
		<div className="flex flex-col gap-3 rounded-xl bg-muted/50 p-3">
			<div className="flex flex-col gap-1.5">
				<FieldLabel icon={Tag}>Motivo deste item</FieldLabel>
				<div className="flex flex-wrap gap-1.5">
					{STOCK_MOVEMENT_NATURES_BY_DIRECTION[direction].map((natureza) => (
						<NaturePill
							key={natureza}
							size="sm"
							natureza={natureza}
							selected={line.nature === natureza}
							onClick={() => {
								updateLine(line.key, { nature: natureza, lossReason: natureza === "PERDA" ? line.lossReason : null });
								onDone();
							}}
						/>
					))}
					{overridden ? (
						<ChoicePill
							size="sm"
							selected={false}
							onClick={() => {
								updateLine(line.key, { nature: null, lossReason: null });
								onDone();
							}}
						>
							Usar o geral
						</ChoicePill>
					) : null}
				</div>
			</div>
			{direction === "SAIDA" ? (
				<div className="flex flex-col gap-1.5">
					<FieldLabel icon={PackageOpen}>Informar deste item</FieldLabel>
					<div className="flex flex-wrap gap-1.5">
						{(["SAIU", "SOBROU"] as const).map((mode) => (
							<ChoicePill
								key={mode}
								size="sm"
								selected={resolved.mode === mode}
								onClick={() => updateLine(line.key, { mode: mode === globalMode ? null : mode })}
							>
								{mode === "SAIU" ? <PackageMinus className="h-3.5 w-3.5" /> : <PackageOpen className="h-3.5 w-3.5" />}
								{mode === "SAIU" ? "Quanto saiu" : "Quanto sobrou"}
								{mode === globalMode ? <span className="font-medium opacity-70">· geral</span> : null}
							</ChoicePill>
						))}
					</div>
				</div>
			) : null}
		</div>
	);
}

function FieldLabel({ icon: Icon, children }: { icon?: typeof Layers; children: ReactNode }) {
	return (
		<span className="flex items-center gap-1.5 text-label text-muted-foreground">
			{Icon ? <Icon className="h-3.5 w-3.5" /> : null}
			{children}
		</span>
	);
}

function LossReasonField({ line }: { line: TMovementLine }) {
	const { updateLine } = useMovement();
	return (
		<div className="flex flex-col gap-1.5">
			<FieldLabel>Motivo da perda</FieldLabel>
			<div className="flex flex-wrap gap-1.5">
				{StockLossReasonEnum.options.map((reason) => (
					<ChoicePill
						key={reason}
						size="sm"
						tone="destructive"
						selected={line.lossReason === reason}
						onClick={() => updateLine(line.key, { lossReason: line.lossReason === reason ? null : reason })}
					>
						{STOCK_LOSS_REASONS_LABELS[reason]}
					</ChoicePill>
				))}
			</div>
		</div>
	);
}

const FIELD_CLASS =
	"h-11 w-full rounded-xl border border-border bg-background px-3 text-sm outline-none focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50";

function LotField({ line, context }: { line: TMovementLine; context: TMovementLineContext }) {
	const { updateLine } = useMovement();
	return (
		<label className="flex w-full flex-col gap-1.5 sm:w-auto sm:min-w-[280px]">
			<FieldLabel icon={Layers}>Lote</FieldLabel>
			<select value={line.lotId ?? ""} onChange={(event) => updateLine(line.key, { lotId: event.target.value || null })} className={FIELD_CLASS}>
				<option value="">Mais antigo primeiro (automático)</option>
				{context.lotes.map((lot) => (
					<option key={lot.id} value={lot.id}>
						{`${lot.codigoLote ?? "Lote sem código"} · ${formatLineQuantity(lot.quantidadeAtual, line.unidade)}${lot.dataValidade ? ` · vence ${dayjs(lot.dataValidade).format("DD/MM/YY")}` : ""}`}
					</option>
				))}
			</select>
		</label>
	);
}

function InflowFields({ line, resolved, context }: { line: TMovementLine; resolved: TResolvedMovementLine; context: TMovementLineContext | null }) {
	const { canViewCosts, updateLine } = useMovement();
	const showCost = canViewCosts && resolved.natureza !== "BONIFICACAO";

	return (
		<>
			{showCost ? (
				<div className="flex w-full flex-col gap-1.5 sm:w-[220px]">
					<FieldLabel>Custo unitário</FieldLabel>
					<MoneyInput
						value={line.unitCost}
						onChange={(value) => updateLine(line.key, { unitCost: value })}
						placeholder={context?.precoCusto != null ? `atual ${formatToMoney(context.precoCusto)}` : "opcional"}
					/>
				</div>
			) : null}
			{resolved.natureza === "BONIFICACAO" ? (
				<span className={cn("rounded-lg px-2.5 py-1 text-[0.8rem] font-semibold", TONE_CLASSES.success.tile)}>Bonificação entra a custo zero</span>
			) : null}
			{line.newLot ? (
				<>
					<label className="flex w-full flex-col gap-1.5 sm:w-[200px]">
						<FieldLabel icon={Layers}>Código do lote</FieldLabel>
						<input
							value={line.newLot.code}
							onChange={(event) => updateLine(line.key, { newLot: { code: event.target.value, expirationDate: line.newLot?.expirationDate ?? null } })}
							placeholder="opcional"
							className={cn(FIELD_CLASS, "text-base")}
						/>
					</label>
					<label className="flex w-full flex-col gap-1.5 sm:w-[180px]">
						<FieldLabel>Validade</FieldLabel>
						<input
							type="date"
							value={line.newLot.expirationDate ? dayjs(line.newLot.expirationDate).format("YYYY-MM-DD") : ""}
							onChange={(event) =>
								updateLine(line.key, {
									newLot: { code: line.newLot?.code ?? "", expirationDate: event.target.value ? dayjs(event.target.value).endOf("day").toDate() : null },
								})
							}
							className={cn(FIELD_CLASS, "text-base")}
						/>
					</label>
					<Button
						type="button"
						variant="ghost"
						className="h-11 rounded-full px-3 text-[0.8rem] text-muted-foreground"
						onClick={() => updateLine(line.key, { newLot: null })}
					>
						<X className="h-3.5 w-3.5" />
						SEM LOTE
					</Button>
				</>
			) : (
				<Button
					type="button"
					variant="outline"
					className="h-11 rounded-full px-4 text-[0.8rem] font-semibold"
					onClick={() => updateLine(line.key, { newLot: { code: "", expirationDate: null } })}
				>
					<Plus className="h-3.5 w-3.5" />
					LOTE E VALIDADE
				</Button>
			)}
		</>
	);
}

function MoneyInput({ value, onChange, placeholder }: { value: number | null; onChange: (value: number | null) => void; placeholder: string }) {
	const { display, setDraft } = useDecimalDraft(value ?? 0, formatMoneyInput);
	return (
		<label className="flex h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 focus-within:border-primary focus-within:ring-[3px] focus-within:ring-ring/50">
			<span className="text-sm font-semibold text-muted-foreground">R$</span>
			<input
				inputMode="decimal"
				value={value == null ? "" : display}
				placeholder={placeholder}
				onChange={(event) => {
					const raw = event.target.value.replace(/[^\d,.]/g, "");
					setDraft(raw);
					onChange(raw ? parseDecimalInput(raw) : null);
				}}
				onBlur={() => setDraft(null)}
				className="text-numeric min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
			/>
		</label>
	);
}
