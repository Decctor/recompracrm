import SelectInput from "@/components/Inputs/SelectInput";
import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Chip } from "@/components/ui/chip";
import {
	COUPON_CALENDAR_ORDINALS,
	COUPON_CALENDAR_WEEKDAYS_DISPLAY_ORDER,
	COUPON_CALENDAR_WEEKDAY_LABELS,
	type TCouponCalendarOrdinal,
	formatCouponCalendarLabel,
	getCouponCalendarDraftIssue,
	getCouponCalendarOrdinalShortLabel,
	listNextCouponCalendarDays,
} from "@/lib/coupons/calendar";
import { instantToDayKey, weekdayOfKey } from "@/lib/seller-competitions/calendar";
import { cn } from "@/lib/utils";
import type { TCouponCalendarRule } from "@/schemas/coupons";
import type { TCouponCalendarRuleTypeEnum, TWeekdayEnum } from "@/schemas/enums";
import type { TUseInternalCouponState } from "@/state-hooks/use-internal-coupon-state";
import { CalendarCheck, CalendarClock, CalendarDays, CalendarRange, CircleAlert, type LucideIcon, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useRef } from "react";

const RULE_TYPES: Array<{ value: TCouponCalendarRuleTypeEnum; label: string; shortLabel: string; icon: LucideIcon }> = [
	{ value: "SEMANAL", label: "Dias da semana", shortLabel: "Semana", icon: CalendarDays },
	{ value: "MENSAL_DIA", label: "Dias do mês", shortLabel: "Mês", icon: CalendarRange },
	{ value: "MENSAL_ORDINAL", label: "Semana do mês", shortLabel: "Ocorrência", icon: CalendarClock },
];

const WEEKDAY_BY_INDEX: TWeekdayEnum[] = ["DOMINGO", "SEGUNDA", "TERCA", "QUARTA", "QUINTA", "SEXTA", "SABADO"];
const MONTH_DAYS = Array.from({ length: 31 }, (_, index) => index + 1);
const PREVIEW_DAYS = 6;

function createRule(type: TCouponCalendarRuleTypeEnum): TCouponCalendarRule {
	if (type === "SEMANAL") return { tipo: "SEMANAL", diasSemana: [] };
	if (type === "MENSAL_DIA") return { tipo: "MENSAL_DIA", diasMes: [] };
	return { tipo: "MENSAL_ORDINAL", ordinal: 1, diaSemana: "QUINTA" };
}

function toggle<T>(list: T[], item: T): T[] {
	return list.includes(item) ? list.filter((value) => value !== item) : [...list, item];
}

/** Tipo da regra: controle segmentado, para não se confundir com os chips de dia logo abaixo. */
function RuleTypeSwitch({ value, onChange }: { value: TCouponCalendarRuleTypeEnum; onChange: (type: TCouponCalendarRuleTypeEnum) => void }) {
	return (
		<div role="radiogroup" aria-label="Tipo de regra" className="grid min-w-0 flex-1 grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5">
			{RULE_TYPES.map((type) => {
				const selected = value === type.value;
				const Icon = type.icon;
				return (
					<button
						key={type.value}
						type="button"
						role="radio"
						aria-checked={selected}
						aria-label={type.label}
						onClick={() => (selected ? undefined : onChange(type.value))}
						className={cn(
							"flex h-7 min-w-0 items-center justify-center gap-1.5 rounded-md px-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 sm:px-1.5",
							selected ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
						)}
					>
						{/* No celular cada opção tem ~70px: o ícone sairia do espaço do rótulo e cortaria "Ocorrência". */}
						<Icon className={cn("hidden h-3.5 w-3.5 shrink-0 sm:block", selected && "text-primary")} />
						<span className="truncate sm:hidden">{type.shortLabel}</span>
						<span className="hidden truncate sm:inline">{type.label}</span>
					</button>
				);
			})}
		</div>
	);
}

function DayToggle({ label, pressed, onClick }: { label: string; pressed: boolean; onClick: () => void }) {
	return (
		<button
			type="button"
			aria-pressed={pressed}
			onClick={onClick}
			className={cn(
				"flex h-8 items-center justify-center rounded-md border text-xs font-semibold tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
				pressed ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted",
			)}
		>
			{label}
		</button>
	);
}

function formatPreviewDay(key: string) {
	const weekday = COUPON_CALENDAR_WEEKDAY_LABELS[WEEKDAY_BY_INDEX[weekdayOfKey(key)]].curto.toLowerCase();
	return `${weekday} ${key.slice(8, 10)}/${key.slice(5, 7)}`;
}

/**
 * Dias de uso do cupom dentro da vigência (`condicaoCalendario`). Sem regra, vale todos os dias;
 * com várias, basta uma casar com o dia. A prévia mostra os próximos dias para conferir a regra.
 */
export default function CouponCalendarRulesBlock({
	coupon,
	updateCoupon,
}: {
	coupon: TUseInternalCouponState["state"]["coupon"];
	updateCoupon: TUseInternalCouponState["updateCoupon"];
}) {
	const rules = coupon.condicaoCalendario ?? [];
	// Os três donos deste bloco (assistente, seção do cadastro, modal) só aceitam um objeto parcial.
	// Guardar a última lista escrita faz dois cliques no mesmo tick somarem em vez de um apagar o outro.
	const latestRules = useRef(rules);
	latestRules.current = rules;

	function setRules(build: (current: TCouponCalendarRule[]) => TCouponCalendarRule[]) {
		const next = build(latestRules.current);
		latestRules.current = next;
		updateCoupon({ condicaoCalendario: next.length > 0 ? next : null });
	}
	function updateRule(index: number, build: (rule: TCouponCalendarRule) => TCouponCalendarRule) {
		setRules((current) => current.map((rule, position) => (position === index ? build(rule) : rule)));
	}

	const draftIssue = getCouponCalendarDraftIssue(rules);
	const label = draftIssue ? null : formatCouponCalendarLabel(rules);
	// A prévia respeita a vigência: começa no dia que vier por último entre hoje e o início, e para no fim.
	const todayKey = instantToDayKey(new Date());
	const startKey = coupon.vigenciaInicio ? instantToDayKey(coupon.vigenciaInicio) : null;
	const endKey = coupon.vigenciaFim ? instantToDayKey(coupon.vigenciaFim) : null;
	const fromKey = startKey && startKey > todayKey ? startKey : todayKey;
	const nextDays =
		rules.length > 0 && !draftIssue ? listNextCouponCalendarDays(rules, fromKey, PREVIEW_DAYS).filter((day) => !endKey || day <= endKey) : [];
	const noDayWithinValidity = rules.length > 0 && !draftIssue && nextDays.length === 0;

	return (
		<div className="w-full space-y-3 rounded-xl border border-border bg-card/50 p-3">
			<div>
				<p className="text-xs font-semibold uppercase">Dias de uso</p>
				<p className="text-xs text-muted-foreground">
					{rules.length === 0
						? "Sem restrição, o cupom vale todos os dias da vigência."
						: "O cupom só vale nos dias abaixo (horário de Brasília). Com mais de uma regra, basta uma valer."}
				</p>
			</div>

			{rules.map((rule, index) => (
				<div key={index} className="w-full space-y-2.5 rounded-lg border border-border bg-card p-2.5">
					<div className="flex w-full items-center gap-1.5">
						<RuleTypeSwitch value={rule.tipo} onChange={(type) => updateRule(index, () => createRule(type))} />
						<Button
							type="button"
							variant="ghost"
							size="icon-sm"
							aria-label="Remover regra"
							className="shrink-0 text-muted-foreground hover:text-destructive"
							onClick={() => setRules((current) => current.filter((_, position) => position !== index))}
						>
							<Trash2 />
						</Button>
					</div>

					{rule.tipo === "SEMANAL" ? (
						<div className="grid grid-cols-7 gap-1">
							{COUPON_CALENDAR_WEEKDAYS_DISPLAY_ORDER.map((weekday) => (
								<DayToggle
									key={weekday}
									label={COUPON_CALENDAR_WEEKDAY_LABELS[weekday].curto}
									pressed={rule.diasSemana.includes(weekday)}
									onClick={() =>
										updateRule(index, (current) => (current.tipo === "SEMANAL" ? { ...current, diasSemana: toggle(current.diasSemana, weekday) } : current))
									}
								/>
							))}
						</div>
					) : null}

					{rule.tipo === "MENSAL_DIA" ? (
						<div className="space-y-1.5">
							<div className="grid grid-cols-7 gap-1">
								{MONTH_DAYS.map((day) => (
									<DayToggle
										key={day}
										label={String(day)}
										pressed={rule.diasMes.includes(day)}
										onClick={() =>
											updateRule(index, (current) =>
												current.tipo === "MENSAL_DIA" ? { ...current, diasMes: toggle(current.diasMes, day).sort((a, b) => a - b) } : current,
											)
										}
									/>
								))}
							</div>
							{rule.diasMes.some((day) => day > 28) ? (
								<p className="flex items-center gap-1.5 text-xs text-muted-foreground">
									<CircleAlert className="h-3.5 w-3.5 shrink-0" />
									Os dias 29, 30 e 31 só valem nos meses que têm esses dias.
								</p>
							) : null}
						</div>
					) : null}

					{rule.tipo === "MENSAL_ORDINAL" ? (
						<div className="flex w-full flex-col gap-2 sm:flex-row sm:items-end">
							<div className="w-full sm:w-1/2">
								<SelectInput
									label="OCORRÊNCIA NO MÊS"
									value={String(rule.ordinal)}
									resetOptionLabel="1ª"
									options={COUPON_CALENDAR_ORDINALS.map((ordinal) => ({
										id: ordinal,
										value: String(ordinal),
										label: getCouponCalendarOrdinalShortLabel(ordinal).toUpperCase(),
									}))}
									handleChange={(value) =>
										updateRule(index, (current) =>
											current.tipo === "MENSAL_ORDINAL" ? { ...current, ordinal: Number(value) as TCouponCalendarOrdinal } : current,
										)
									}
									onReset={() => updateRule(index, (current) => (current.tipo === "MENSAL_ORDINAL" ? { ...current, ordinal: 1 } : current))}
								/>
							</div>
							<div className="w-full sm:w-1/2">
								<SelectInput
									label="DIA DA SEMANA"
									value={rule.diaSemana}
									resetOptionLabel="QUINTA-FEIRA"
									options={COUPON_CALENDAR_WEEKDAYS_DISPLAY_ORDER.map((weekday) => ({
										id: weekday,
										value: weekday,
										label: COUPON_CALENDAR_WEEKDAY_LABELS[weekday].singular.toUpperCase(),
									}))}
									handleChange={(value) =>
										updateRule(index, (current) => (current.tipo === "MENSAL_ORDINAL" ? { ...current, diaSemana: value as TWeekdayEnum } : current))
									}
									onReset={() => updateRule(index, (current) => (current.tipo === "MENSAL_ORDINAL" ? { ...current, diaSemana: "QUINTA" } : current))}
								/>
							</div>
						</div>
					) : null}
				</div>
			))}

			<Button type="button" variant="outline" size="sm" onClick={() => setRules((current) => [...current, createRule("SEMANAL")])}>
				<Plus />
				{rules.length === 0 ? "LIMITAR DIAS DE USO" : "ADICIONAR OUTRA REGRA"}
			</Button>

			{draftIssue && rules.length > 0 ? (
				<p className="flex items-center gap-1.5 text-xs font-medium text-warning-surface-foreground">
					<CircleAlert className="h-3.5 w-3.5 shrink-0" />
					{draftIssue}
				</p>
			) : null}

			{label ? (
				<div className="space-y-2">
					<p className="flex items-start gap-1.5 text-sm font-semibold text-primary">
						<CalendarCheck className="mt-0.5 h-4 w-4 shrink-0" />
						{label}.
					</p>
					{nextDays.length > 0 ? (
						<div className="flex flex-wrap items-center gap-1.5">
							<span className="text-xs text-muted-foreground">Próximos dias:</span>
							{nextDays.map((day) =>
								day === todayKey ? (
									<Chip.Root key={day} variant="success" size="xs" shape="pill" className="tabular-nums">
										<Chip.Label weight="semibold">hoje · {formatPreviewDay(day)}</Chip.Label>
									</Chip.Root>
								) : (
									<Chip.Root key={day} variant="muted" size="xs" shape="pill" className="tabular-nums">
										<Chip.Label>{formatPreviewDay(day)}</Chip.Label>
									</Chip.Root>
								),
							)}
						</div>
					) : null}
					{noDayWithinValidity ? (
						<Callout.Root tone="warning" className="gap-1 p-2.5">
							<Callout.Note>
								<TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" />
								Nenhum desses dias cai dentro da vigência: o cupom não poderá ser usado.
							</Callout.Note>
							<Callout.Description className="text-xs text-muted-foreground">Amplie a vigência ou escolha outros dias.</Callout.Description>
						</Callout.Root>
					) : null}
				</div>
			) : null}
		</div>
	);
}
