"use client";

import { ResponsiveMenu } from "@/components/Utils/ResponsiveMenu";
import { LoadingButton } from "@/components/loading-button";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { ChevronDown } from "lucide-react";
import { createContext, type ReactNode, useContext, useId, useState } from "react";
import type { TAgentIcon } from "./icons";

/**
 * Peças dos menus de edição do agente, como no canvas "Agente de IA — página dedicada":
 * ícone duotone num quadrado de tom, item com chave que abre seus ajustes, opções em cartão e
 * controle segmentado. Cor por significado, sempre pelos tokens do `DESIGN.md`:
 *
 * - `blue` (info): o que a Bia consulta e decide sozinha.
 * - `gold` (warning): o que mexe com dinheiro ou fala em nome da loja (preço, orçamento, cashback).
 * - `neutral`: a equipe e os ajustes técnicos.
 * - `red` (destructive): o que tira a conversa da Bia sem ela responder.
 *
 * Desligado, o quadrado perde o tom: dá para ver o que está valendo sem ler os interruptores.
 */
/**
 * Menu aberto por quem só pode ler. O `fieldset` desabilitado trava também os botões de expandir;
 * com isto, o que fica recolhido abre sozinho para dar para ler tudo.
 */
const AgentReadOnlyContext = createContext(false);
export function useAgentReadOnly() {
	return useContext(AgentReadOnlyContext);
}

export const AGENT_TONE_CLASSES = {
	blue: "bg-info-surface text-info",
	gold: "bg-warning-surface text-warning-surface-foreground",
	neutral: "bg-muted text-foreground",
	red: "bg-destructive-surface text-destructive",
	green: "bg-success-surface text-success-surface-foreground",
} as const;
export type TAgentTone = keyof typeof AGENT_TONE_CLASSES;

const TILE_SIZES = {
	sm: { box: "size-8 rounded-[10px]", icon: 18 },
	md: { box: "size-9 rounded-[10px]", icon: 20 },
	lg: { box: "size-11 rounded-[14px]", icon: 24 },
	xl: { box: "size-[52px] rounded-[14px]", icon: 26 },
} as const;

export function AgentIconTile({
	icon: Icon,
	tone,
	size = "md",
	off = false,
	className,
}: {
	icon: TAgentIcon;
	tone: TAgentTone;
	size?: keyof typeof TILE_SIZES;
	off?: boolean;
	className?: string;
}) {
	const tile = TILE_SIZES[size];
	return (
		<span
			className={cn(
				"flex shrink-0 items-center justify-center transition-colors",
				tile.box,
				off ? "bg-muted text-muted-foreground/70" : AGENT_TONE_CLASSES[tone],
				className,
			)}
		>
			<Icon size={tile.icon} />
		</span>
	);
}

/** Rótulo de grupo ("VENDA", "EQUIPE"). */
export function AgentGroupLabel({ children }: { children: ReactNode }) {
	return <span className="w-fit rounded-[4px] bg-info/20 px-2 py-1 text-xs font-medium tracking-tight">{children}</span>;
}

export function AgentSection({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
	return (
		<section className="flex w-full flex-col gap-2">
			<div className="flex items-center justify-between gap-2">
				<AgentGroupLabel>{label}</AgentGroupLabel>
				{aside ? <span className="text-xs text-muted-foreground">{aside}</span> : null}
			</div>
			<div className="flex w-full flex-col gap-3">{children}</div>
		</section>
	);
}

type AgentToggleProps = {
	icon: TAgentIcon;
	tone: TAgentTone;
	title: string;
	/** Exemplo do que o cliente pergunta, em itálico. */
	quote?: string;
	description?: ReactNode;
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
	disabled?: boolean;
};

function AgentToggleHead({
	icon,
	tone,
	title,
	quote,
	description,
	checked,
	onCheckedChange,
	disabled,
	size,
}: AgentToggleProps & { size: "sm" | "md" }) {
	return (
		<div className="flex items-center gap-3">
			<AgentIconTile icon={icon} tone={tone} size={size} off={!checked} />
			<div className="flex min-w-0 grow flex-col gap-0.5">
				<span className="text-sm font-bold tracking-tight">{title}</span>
				{quote ? <span className="text-xs italic text-muted-foreground">“{quote}”</span> : null}
				{description ? <span className="text-xs leading-relaxed text-muted-foreground">{description}</span> : null}
			</div>
			<Switch checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} aria-label={title} />
		</div>
	);
}

/** Item de primeiro nível: os ajustes (`children`) só aparecem com ele ligado. */
export function AgentToggleItem({ children, ...props }: AgentToggleProps & { children?: ReactNode }) {
	return (
		<div className="flex w-full flex-col gap-3 rounded-[10px] border border-border bg-card px-4 py-3">
			<AgentToggleHead {...props} size="md" />
			{props.checked && children ? <div className="flex flex-col gap-3 border-t border-border pt-3">{children}</div> : null}
		</div>
	);
}

/** Ajuste dentro de um item, um nível abaixo. */
export function AgentToggleRow(props: AgentToggleProps) {
	return <AgentToggleHead {...props} size="sm" />;
}

/** Linha com ícone e um controle à direita ou embaixo (segmentado, horário, select). */
export function AgentSettingRow({
	icon,
	tone,
	title,
	description,
	children,
	stacked = false,
}: {
	icon: TAgentIcon;
	tone: TAgentTone;
	title: string;
	description?: ReactNode;
	children: ReactNode;
	/** Controle embaixo do texto, para os que não cabem ao lado no celular. */
	stacked?: boolean;
}) {
	return (
		<div className={cn("flex gap-3", stacked ? "items-start" : "flex-wrap items-center")}>
			<AgentIconTile icon={icon} tone={tone} size="sm" />
			<div className={cn("flex min-w-0 grow flex-col gap-0.5", !stacked && "basis-48")}>
				<span className="text-sm font-bold tracking-tight">{title}</span>
				{description ? <span className="text-xs leading-relaxed text-muted-foreground">{description}</span> : null}
				{stacked ? <div className="pt-2">{children}</div> : null}
			</div>
			{!stacked ? <div className="shrink-0">{children}</div> : null}
		</div>
	);
}

export type TAgentOption<T extends string> = { value: T; label: string; description?: string; icon?: TAgentIcon; tone?: TAgentTone };

function RadioDot({ selected }: { selected: boolean }) {
	return (
		<span
			aria-hidden="true"
			className={cn("block size-4 shrink-0 rounded-full border bg-card transition-[border]", selected ? "border-[5px] border-primary" : "border-border")}
		/>
	);
}

const OPTION_BOX =
	"relative flex rounded-[10px] border bg-card text-left transition-[border-color,background,box-shadow] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60";
const OPTION_SELECTED = "border-primary bg-info-surface/50 shadow-[inset_0_0_0_1px_var(--color-primary)]";

/** Escolha única em cartões lado a lado (tom de voz, modo de resposta, quem atende). */
export function AgentOptionCards<T extends string>({
	options,
	value,
	onChange,
	label,
	columns = 3,
	disabled,
}: {
	options: TAgentOption<T>[];
	value: T;
	onChange: (value: T) => void;
	label: string;
	columns?: 2 | 3;
	disabled?: boolean;
}) {
	return (
		<div role="radiogroup" aria-label={label} className={cn("grid grid-cols-1 gap-2", columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
			{options.map((option) => {
				const selected = option.value === value;
				return (
					<button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={selected}
						disabled={disabled}
						onClick={() => onChange(option.value)}
						className={cn(OPTION_BOX, "flex-row items-center gap-3 p-3 sm:flex-col sm:items-start", selected ? OPTION_SELECTED : "border-border")}
					>
						{option.icon ? <AgentIconTile icon={option.icon} tone={option.tone ?? "blue"} size="md" off={!selected} /> : null}
						<span className="flex min-w-0 grow flex-col gap-0.5 sm:pr-5">
							<span className="text-sm font-bold tracking-tight">{option.label}</span>
							{option.description ? <span className="text-xs leading-relaxed text-muted-foreground">{option.description}</span> : null}
						</span>
						<span className="sm:absolute sm:top-3 sm:right-3">
							<RadioDot selected={selected} />
						</span>
					</button>
				);
			})}
		</div>
	);
}

/** Escolha única em linhas (como ela escolhe, sobre estoque ela diz). */
export function AgentOptionRows<T extends string>({
	options,
	value,
	onChange,
	label,
	disabled,
}: {
	options: TAgentOption<T>[];
	value: T;
	onChange: (value: T) => void;
	label: string;
	disabled?: boolean;
}) {
	return (
		<div role="radiogroup" aria-label={label} className="flex w-full flex-col gap-2">
			{options.map((option) => {
				const selected = option.value === value;
				return (
					<button
						key={option.value}
						type="button"
						role="radio"
						aria-checked={selected}
						disabled={disabled}
						onClick={() => onChange(option.value)}
						className={cn(OPTION_BOX, "w-full items-center gap-3 px-4 py-3", selected ? OPTION_SELECTED : "border-border")}
					>
						{option.icon ? <AgentIconTile icon={option.icon} tone={option.tone ?? "blue"} size="md" off={!selected} /> : null}
						<span className="flex min-w-0 grow flex-col gap-0.5">
							<span className="text-sm font-bold tracking-tight">{option.label}</span>
							{option.description ? <span className="text-xs leading-relaxed text-muted-foreground">{option.description}</span> : null}
						</span>
						<RadioDot selected={selected} />
					</button>
				);
			})}
		</div>
	);
}

/** Radios simples com legenda, para escolhas sem ícone dentro de um item. */
export function AgentRadioList<T extends string>({
	legend,
	options,
	value,
	onChange,
	disabled,
}: {
	legend: string;
	options: TAgentOption<T>[];
	value: T;
	onChange: (value: T) => void;
	disabled?: boolean;
}) {
	return (
		<fieldset className="flex min-w-0 flex-col gap-2.5" disabled={disabled}>
			<legend className="mb-2.5 text-sm font-bold tracking-tight">{legend}</legend>
			{options.map((option) => (
				<label key={option.value} className="flex cursor-pointer items-start gap-2.5">
					<input type="radio" className="mt-0.5 size-4 shrink-0 accent-primary" checked={option.value === value} onChange={() => onChange(option.value)} />
					<span className="flex flex-col gap-0.5">
						<span className="text-sm font-medium">{option.label}</span>
						{option.description ? <span className="text-xs text-muted-foreground">{option.description}</span> : null}
					</span>
				</label>
			))}
		</fieldset>
	);
}

/** Controle segmentado para poucos valores curtos (1 MIN · 2 MIN · 3 MIN). */
export function AgentSegmented<T extends string | number>({
	options,
	value,
	onChange,
	label,
	disabled,
}: {
	options: Array<{ value: T; label: string }>;
	value: T | null;
	onChange: (value: T) => void;
	label: string;
	disabled?: boolean;
}) {
	return (
		<div role="radiogroup" aria-label={label} className="inline-flex w-fit flex-wrap gap-1 rounded-[10px] bg-muted p-1">
			{options.map((option) => {
				const selected = option.value === value;
				return (
					<button
						key={String(option.value)}
						type="button"
						role="radio"
						aria-checked={selected}
						disabled={disabled}
						onClick={() => onChange(option.value)}
						className={cn(
							"rounded-md px-2.5 py-1 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
							selected ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]" : "text-muted-foreground hover:text-foreground",
						)}
					>
						{option.label}
					</button>
				);
			})}
		</div>
	);
}

/** Nota de rodapé com ícone, para regras que valem sempre ("ela nunca informa custo"). */
export function AgentNote({ icon: Icon, children }: { icon: TAgentIcon; children: ReactNode }) {
	return (
		<p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
			<Icon size={16} className="mt-px shrink-0" />
			<span>{children}</span>
		</p>
	);
}

/** Parte recolhida de um menu ("Ajustes finos", "Regras por assunto · 2"). */
export function AgentDisclosure({
	title,
	icon: Icon,
	defaultOpen = false,
	children,
}: {
	title: ReactNode;
	icon?: TAgentIcon;
	defaultOpen?: boolean;
	children: ReactNode;
}) {
	const readOnly = useAgentReadOnly();
	const [expanded, setOpen] = useState(defaultOpen);
	const open = readOnly || expanded;
	const contentId = useId();
	return (
		<div className="flex w-full flex-col rounded-[10px] border border-border">
			<button
				type="button"
				aria-expanded={open}
				aria-controls={contentId}
				onClick={() => setOpen((current) => !current)}
				className="flex w-full items-center gap-2 rounded-[10px] px-4 py-3 text-left text-sm font-bold tracking-tight hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
			>
				{Icon ? <Icon size={18} className="shrink-0 text-muted-foreground" /> : null}
				<span className="grow">{title}</span>
				<ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
			</button>
			{open ? (
				<div id={contentId} className="flex flex-col gap-4 border-t border-border px-4 py-4">
					{children}
				</div>
			) : null}
		</div>
	);
}

export type TAgentChatLine = { from: "cliente" | "agente"; text: string } | { from: "pausa"; text: string };

/** Conversa de exemplo, como no WhatsApp: mostra o efeito de um ajuste em vez de descrevê-lo. */
export function AgentChatPreview({ label, lines, caption }: { label: string; lines: TAgentChatLine[]; caption?: ReactNode }) {
	return (
		<figure className="flex w-full flex-col gap-2 rounded-[10px] bg-muted/60 p-3">
			<figcaption className="text-[10px] font-bold tracking-wide text-muted-foreground">{label}</figcaption>
			<div className="flex flex-col gap-1.5">
				{lines.map((line, index) =>
					line.from === "pausa" ? (
						<span key={index} className="self-center py-1 text-[11px] font-medium text-muted-foreground">
							{line.text}
						</span>
					) : (
						<span
							key={index}
							className={cn(
								"max-w-[85%] rounded-xl px-3 py-2 text-sm leading-snug",
								line.from === "cliente" ? "self-start rounded-tl-sm bg-card" : "self-end rounded-tr-sm bg-success-surface text-success-surface-foreground",
							)}
						>
							{line.text}
						</span>
					),
				)}
			</div>
			{caption ? <span className="text-xs text-muted-foreground">{caption}</span> : null}
		</figure>
	);
}

type AgentEditDialogProps = {
	icon: TAgentIcon;
	tone: TAgentTone;
	title: string;
	/** Selo ao lado do título, como "SÓ EQUIPE RECOMPRACRM". */
	badge?: string;
	description: string;
	/** Mudanças desde que o menu abriu; o rodapé diz quantas e só deixa salvar com alguma. */
	changes: number;
	saving: boolean;
	canEdit: boolean;
	onCancel: () => void;
	onSave: () => void;
	children: ReactNode;
};

/** O que a página passa a todo menu: contagem de mudanças, salvar e cancelar. */
export type TAgentEditDialogControls = Pick<AgentEditDialogProps, "changes" | "saving" | "canEdit" | "onCancel" | "onSave">;

/**
 * Menu de edição de uma parte do agente. Cancelar volta ao que está salvo; salvar grava o agente
 * inteiro (o PUT é do registro todo). Um menu que leva a outro (AJUSTAR em "Passar para a equipe")
 * carrega as mudanças junto, e o rodapé conta as dos dois.
 */
export function AgentEditDialog({
	icon,
	tone,
	title,
	badge,
	description,
	changes,
	saving,
	canEdit,
	onCancel,
	onSave,
	children,
}: AgentEditDialogProps) {
	const dirtyText = !canEdit
		? "Só leitura"
		: changes === 0
			? "Nada alterado"
			: changes === 1
				? "1 alteração não salva"
				: `${changes} alterações não salvas`;
	return (
		<ResponsiveMenu.Root
			open
			lockClose={saving}
			onOpenChange={(open) => {
				if (!open) onCancel();
			}}
		>
			<ResponsiveMenu.Content dialogVariant="md" drawerVariant="xl">
				<ResponsiveMenu.Header className="flex-row items-start gap-3 space-y-0 text-left">
					<AgentIconTile icon={icon} tone={tone} size="lg" />
					<div className="flex min-w-0 flex-col gap-2 pt-1">
						<div className="flex flex-wrap items-center gap-2">
							<ResponsiveMenu.Title className="text-base leading-none font-medium uppercase">{title}</ResponsiveMenu.Title>
							{badge ? (
								<span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-bold tracking-wide text-muted-foreground">
									{badge}
								</span>
							) : null}
						</div>
						<ResponsiveMenu.Description className="text-sm leading-normal">{description}</ResponsiveMenu.Description>
					</div>
				</ResponsiveMenu.Header>
				<ResponsiveMenu.Body className="gap-6 py-4">
					<AgentReadOnlyContext value={!canEdit}>
						<fieldset disabled={!canEdit || saving} className="flex min-w-0 flex-col gap-6">
							{children}
						</fieldset>
					</AgentReadOnlyContext>
				</ResponsiveMenu.Body>
				<ResponsiveMenu.Footer className="items-center sm:justify-between">
					<span className="text-xs text-muted-foreground max-sm:order-last max-sm:text-center">{dirtyText}</span>
					<div className="flex flex-col-reverse gap-2 sm:flex-row">
						<ResponsiveMenu.Close variant="outline" disabled={saving}>
							{canEdit ? "CANCELAR" : "FECHAR"}
						</ResponsiveMenu.Close>
						{canEdit ? (
							<LoadingButton loading={saving} disabled={changes === 0} onClick={onSave}>
								SALVAR
							</LoadingButton>
						) : null}
					</div>
				</ResponsiveMenu.Footer>
			</ResponsiveMenu.Content>
		</ResponsiveMenu.Root>
	);
}
