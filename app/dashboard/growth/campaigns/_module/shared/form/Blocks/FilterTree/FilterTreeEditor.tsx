"use client";

import { Button } from "@/components/ui/button";
import type { TFilterTreePath } from "@/lib/campaigns/filter-tree";
import { cn } from "@/lib/utils";
import type {
	TCampaignAudienceSliceFilterConfig,
	TCampaignClientMetricFilterConfig,
	TCampaignCustomFieldFilterConfig,
	TCampaignFilterCondition,
	TCampaignFilterLogicOperatorEnum,
	TCampaignFilterTreeNode,
	TCampaignFiltersTree,
	TCampaignLocationFilterConfig,
	TCampaignTagFilterConfig,
	TCampaignTopBuyersProductFilterConfig,
} from "@/schemas/campaigns";
import type { TCampaignClientMetricEnum } from "@/schemas/enums";
import { Ban, Pencil, Plus, Trash2, TriangleAlert, Users, X } from "lucide-react";
import { useState } from "react";
import AudienceSliceEditor from "../FilterEditors/AudienceSliceEditor";
import ClientMetricEditor from "../FilterEditors/ClientMetricEditor";
import { CONDITION_TONE_CLASSES, ConditionDetails, getConditionVisual } from "../FilterEditors/ConditionDetails";
import CustomFieldEditor from "../FilterEditors/CustomFieldEditor";
import LocationEditor from "../FilterEditors/LocationEditor";
import TagEditor from "../FilterEditors/TagEditor";
import TopBuyersProductEditor from "../FilterEditors/TopBuyersProductEditor";
import { ADD_FILTER_CATEGORIES, type TAddFilterAction } from "./add-filter-catalog";

export type TFilterTreeActions = {
	addFilterCondition: (path: TFilterTreePath, condicao: TCampaignFilterCondition) => void;
	updateFilterCondition: (path: TFilterTreePath, condicao: TCampaignFilterCondition) => void;
	addFilterGroup: (path: TFilterTreePath, operador: TCampaignFilterLogicOperatorEnum) => void;
	updateFilterGroupOperator: (path: TFilterTreePath, operador: TCampaignFilterLogicOperatorEnum) => void;
	removeFilterNode: (path: TFilterTreePath) => void;
};

type TGroupNode = TCampaignFiltersTree | Extract<TCampaignFilterTreeNode, { tipo: "GRUPO" }>;

const OPERATOR_OPTIONS: { value: TCampaignFilterLogicOperatorEnum; label: string; hint: string }[] = [
	{ value: "AND", label: "TODOS", hint: "Entram os clientes que atendem a todos os filtros." },
	{ value: "OR", label: "QUALQUER UM", hint: "Entram os clientes que atendem a pelo menos um filtro." },
	{ value: "NOT", label: "EXCETO", hint: "Ficam de fora os clientes que atendem ao filtro." },
];

const CONNECTOR_LABEL: Record<TCampaignFilterLogicOperatorEnum, string | null> = { AND: "E", OR: "OU", NOT: null };

type TEditorState =
	| {
			kind: "location";
			path: TFilterTreePath;
			mode: "add" | "edit";
			focusLevel?: "estados" | "cidades" | "bairros";
			initialValue?: TCampaignLocationFilterConfig;
			id?: string;
	  }
	| { kind: "topBuyers"; path: TFilterTreePath; mode: "add" | "edit"; initialValue?: TCampaignTopBuyersProductFilterConfig; id?: string }
	| { kind: "customField"; path: TFilterTreePath; mode: "add" | "edit"; initialValue?: TCampaignCustomFieldFilterConfig; id?: string }
	| {
			kind: "clientMetric";
			path: TFilterTreePath;
			mode: "add" | "edit";
			initialMetric?: TCampaignClientMetricEnum;
			initialValue?: TCampaignClientMetricFilterConfig;
			id?: string;
	  }
	| { kind: "tag"; path: TFilterTreePath; mode: "add" | "edit"; initialValue?: TCampaignTagFilterConfig; id?: string }
	| { kind: "audienceSlice"; path: TFilterTreePath; mode: "add" | "edit"; initialValue?: TCampaignAudienceSliceFilterConfig; id?: string };

type FilterTreeEditorProps = TFilterTreeActions & {
	filtros: TCampaignFiltersTree;
	/** Texto do estado vazio: "audiência" na campanha, "público" no público. */
	audienceNoun: string;
};

/**
 * Árvore de filtros de campanha e de público. Uma só implementação para as duas telas: a regra de
 * EXCETO (um item) é mantida pelas operações de `lib/campaigns/filter-tree.ts`, então aqui nenhum
 * botão fica desabilitado sem explicação.
 */
export default function FilterTreeEditor({ filtros, audienceNoun, ...actions }: FilterTreeEditorProps) {
	const [editor, setEditor] = useState<TEditorState | null>(null);
	const [addPanelKey, setAddPanelKey] = useState<string | null>(null);

	function runAddAction(path: TFilterTreePath, action: TAddFilterAction) {
		setAddPanelKey(null);
		switch (action.kind) {
			case "location":
				return setEditor({ kind: "location", path, mode: "add", focusLevel: action.focusLevel });
			case "clientMetric":
				return setEditor({ kind: "clientMetric", path, mode: "add", initialMetric: action.metric });
			case "topBuyers":
				return setEditor({ kind: "topBuyers", path, mode: "add" });
			case "customField":
				return setEditor({ kind: "customField", path, mode: "add" });
			case "tag":
				return setEditor({ kind: "tag", path, mode: "add" });
			case "audienceSlice":
				return setEditor({ kind: "audienceSlice", path, mode: "add" });
			case "group":
				return actions.addFilterGroup(path, "OR");
		}
	}

	function openEdit(path: TFilterTreePath, condicao: TCampaignFilterCondition) {
		const base = { path, mode: "edit" as const, id: condicao.id };
		if (condicao.tipo === "LOCALIZAÇÃO") setEditor({ ...base, kind: "location", initialValue: condicao.configuracao });
		else if (condicao.tipo === "METRICA_CLIENTE") setEditor({ ...base, kind: "clientMetric", initialValue: condicao.configuracao });
		else if (condicao.tipo === "TAG") setEditor({ ...base, kind: "tag", initialValue: condicao.configuracao });
		else if (condicao.tipo === "FATIA") setEditor({ ...base, kind: "audienceSlice", initialValue: condicao.configuracao });
		else if (condicao.tipo === "CAMPO_PERSONALIZADO") setEditor({ ...base, kind: "customField", initialValue: condicao.configuracao });
		else setEditor({ ...base, kind: "topBuyers", initialValue: condicao.configuracao });
	}

	function commit(condicao: TCampaignFilterCondition) {
		if (!editor) return;
		const withId = editor.id ? { ...condicao, id: editor.id } : condicao;
		if (editor.mode === "add") actions.addFilterCondition(editor.path, withId);
		else actions.updateFilterCondition(editor.path, withId);
	}

	const closeEditor = () => setEditor(null);
	const isEmpty = filtros.itens.length === 0;

	return (
		<div className="flex w-full flex-col gap-3">
			{isEmpty ? (
				<div className="flex flex-col items-center gap-1 rounded-2xl border border-dashed border-border px-4 py-5 text-center">
					<Users className="size-5 text-muted-foreground" aria-hidden />
					<p className="text-sm font-medium">Sem filtros: entram todos os clientes das segmentações.</p>
					<p className="text-micro text-muted-foreground">Adicione um filtro para refinar {audienceNoun} por compra, clube, cadastro ou localização.</p>
				</div>
			) : (
				<GroupBody
					node={filtros}
					path={[]}
					actions={actions}
					onEdit={openEdit}
					addPanelKey={addPanelKey}
					setAddPanelKey={setAddPanelKey}
					onAdd={runAddAction}
				/>
			)}

			<AddFilterControl
				panelKey="root"
				label="ADICIONAR FILTRO"
				openKey={addPanelKey}
				setOpenKey={setAddPanelKey}
				onSelect={(action) => runAddAction([], action)}
				prominent
			/>

			{editor?.kind === "location" ? (
				<LocationEditor
					initialValue={editor.initialValue}
					focusLevel={editor.focusLevel}
					onConfirm={(configuracao) => commit({ tipo: "LOCALIZAÇÃO", configuracao })}
					closeModal={closeEditor}
				/>
			) : null}
			{editor?.kind === "topBuyers" ? (
				<TopBuyersProductEditor
					initialValue={editor.initialValue}
					onConfirm={(configuracao) => commit({ tipo: "TOP_COMPRADORES_PRODUTO", configuracao })}
					closeModal={closeEditor}
				/>
			) : null}
			{editor?.kind === "customField" ? (
				<CustomFieldEditor
					initialValue={editor.initialValue}
					onConfirm={(configuracao) => commit({ tipo: "CAMPO_PERSONALIZADO", configuracao })}
					closeModal={closeEditor}
				/>
			) : null}
			{editor?.kind === "clientMetric" ? (
				<ClientMetricEditor
					initialValue={editor.initialValue}
					initialMetric={editor.initialMetric}
					onConfirm={(configuracao) => commit({ tipo: "METRICA_CLIENTE", configuracao })}
					closeModal={closeEditor}
				/>
			) : null}
			{editor?.kind === "tag" ? (
				<TagEditor initialValue={editor.initialValue} onConfirm={(configuracao) => commit({ tipo: "TAG", configuracao })} closeModal={closeEditor} />
			) : null}
			{editor?.kind === "audienceSlice" ? (
				<AudienceSliceEditor
					initialValue={editor.initialValue}
					onConfirm={(configuracao) => commit({ tipo: "FATIA", configuracao })}
					closeModal={closeEditor}
				/>
			) : null}
		</div>
	);
}

type GroupBodyProps = {
	node: TGroupNode;
	path: TFilterTreePath;
	actions: TFilterTreeActions;
	onEdit: (path: TFilterTreePath, condicao: TCampaignFilterCondition) => void;
	addPanelKey: string | null;
	setAddPanelKey: (key: string | null) => void;
	onAdd: (path: TFilterTreePath, action: TAddFilterAction) => void;
};

function GroupBody({ node, path, actions, onEdit, addPanelKey, setAddPanelKey, onAdd }: GroupBodyProps) {
	const isRoot = path.length === 0;
	const isExclusion = node.operador === "NOT";
	const connector = CONNECTOR_LABEL[node.operador];
	const panelKey = path.join("-");

	const items = node.itens.map((child, index) => {
		const childPath = [...path, index];
		return (
			<div key={childPath.join("-")} className="flex flex-col gap-1.5">
				{index > 0 && connector ? <Connector label={connector} /> : null}
				{child.tipo === "GRUPO" ? (
					<GroupBody
						node={child}
						path={childPath}
						actions={actions}
						onEdit={onEdit}
						addPanelKey={addPanelKey}
						setAddPanelKey={setAddPanelKey}
						onAdd={onAdd}
					/>
				) : (
					<ConditionCard condicao={child.condicao} onEdit={() => onEdit(childPath, child.condicao)} onRemove={() => actions.removeFilterNode(childPath)} />
				)}
			</div>
		);
	});

	const header = (
		<GroupHeader
			operador={node.operador}
			itemCount={node.itens.length}
			onChange={(operador) => actions.updateFilterGroupOperator(path, operador)}
			onRemove={isRoot ? undefined : () => actions.removeFilterNode(path)}
		/>
	);

	if (isRoot) {
		return (
			<div className="flex w-full flex-col gap-2">
				{header}
				<div className={cn("flex flex-col gap-1.5", isExclusion && "rounded-2xl border border-destructive/25 bg-destructive-surface/60 p-2.5")}>
					{items}
				</div>
			</div>
		);
	}

	return (
		<div
			className={cn(
				"flex w-full flex-col gap-2 rounded-2xl border p-2.5",
				isExclusion ? "border-destructive/25 bg-destructive-surface/60" : "border-border bg-muted/40",
			)}
		>
			{header}
			{node.itens.length === 0 ? (
				<p className="flex items-start gap-2 rounded-xl bg-warning-surface px-3 py-2 text-sm text-warning-surface-foreground">
					<TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
					Grupo vazio. Adicione um filtro a ele ou remova o grupo; até lá ele fica fora da prévia e impede salvar.
				</p>
			) : (
				<div className="flex flex-col gap-1.5">{items}</div>
			)}
			<AddFilterControl
				panelKey={panelKey}
				label={isExclusion ? "ADICIONAR À EXCLUSÃO" : "ADICIONAR AO GRUPO"}
				openKey={addPanelKey}
				setOpenKey={setAddPanelKey}
				onSelect={(action) => onAdd(path, action)}
				groupLabel="Subgrupo"
			/>
		</div>
	);
}

function Connector({ label }: { label: string }) {
	return (
		<div className="flex items-center gap-2 pl-4" aria-hidden>
			<span className="h-3 w-px bg-border" />
			<span className="text-label rounded-full bg-muted px-2 py-1 text-muted-foreground">{label}</span>
		</div>
	);
}

function GroupHeader({
	operador,
	itemCount,
	onChange,
	onRemove,
}: {
	operador: TCampaignFilterLogicOperatorEnum;
	itemCount: number;
	onChange: (operador: TCampaignFilterLogicOperatorEnum) => void;
	onRemove?: () => void;
}) {
	const hint = OPERATOR_OPTIONS.find((option) => option.value === operador)?.hint;
	// Com um item só, TODOS e QUALQUER UM dão no mesmo; a escolha que importa é incluir ou excluir.
	const showCombinationHint = itemCount > 1 || operador === "NOT";
	return (
		<div className="flex w-full flex-col gap-1.5">
			<div className="flex w-full flex-wrap items-center gap-x-3 gap-y-2">
				<span
					className={cn("text-label flex items-center gap-1.5", operador === "NOT" ? "text-destructive-surface-foreground" : "text-muted-foreground")}
				>
					{operador === "NOT" ? <Ban className="size-3.5" aria-hidden /> : null}
					{onRemove ? "GRUPO:" : "CLIENTES QUE ATENDEM A"}
				</span>
				<div
					role="radiogroup"
					aria-label="Como combinar os filtros"
					className="order-3 flex flex-wrap items-center gap-1 rounded-2xl bg-muted p-1 sm:order-2"
				>
					{OPERATOR_OPTIONS.map((option) => {
						const active = operador === option.value;
						return (
							<button
								key={option.value}
								type="button"
								role="radio"
								aria-checked={active}
								onClick={() => onChange(option.value)}
								className={cn(
									"text-label h-9 rounded-xl px-3 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
									active
										? option.value === "NOT"
											? "bg-destructive-surface text-destructive-surface-foreground shadow-sm"
											: "bg-background text-foreground shadow-sm"
										: "text-muted-foreground hover:bg-background/60 hover:text-foreground",
								)}
							>
								{option.label}
							</button>
						);
					})}
				</div>
				{onRemove ? (
					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label="Remover grupo"
						className="order-2 ml-auto size-11 rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive sm:order-3"
						onClick={onRemove}
					>
						<Trash2 className="size-4" />
					</Button>
				) : null}
			</div>
			{showCombinationHint && hint ? <p className="text-micro text-muted-foreground">{hint}</p> : null}
		</div>
	);
}

function ConditionCard({ condicao, onEdit, onRemove }: { condicao: TCampaignFilterCondition; onEdit: () => void; onRemove: () => void }) {
	const visual = getConditionVisual(condicao);
	const Icon = visual.icon;
	return (
		<div className="flex w-full items-center gap-1 rounded-2xl border border-border bg-background p-1.5">
			<button
				type="button"
				onClick={onEdit}
				aria-label={`Editar filtro ${visual.title.toLowerCase()}`}
				className="flex min-w-0 flex-1 items-start gap-3 rounded-xl p-1.5 text-left transition-colors outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
			>
				<span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", CONDITION_TONE_CLASSES[visual.tone])}>
					<Icon className="size-4" aria-hidden />
				</span>
				<span className="flex min-w-0 flex-col gap-1">
					<span className="text-label text-muted-foreground">{visual.title}</span>
					<span className="text-sm leading-snug">
						<ConditionDetails condicao={condicao} />
					</span>
				</span>
			</button>
			<div className="flex shrink-0 items-center">
				<Button
					type="button"
					variant="ghost"
					size="icon"
					aria-label="Editar filtro"
					className="size-11 rounded-xl text-muted-foreground"
					onClick={onEdit}
				>
					<Pencil className="size-4" />
				</Button>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					aria-label="Remover filtro"
					className="size-11 rounded-xl text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
					onClick={onRemove}
				>
					<Trash2 className="size-4" />
				</Button>
			</div>
		</div>
	);
}

function AddFilterControl({
	panelKey,
	label,
	openKey,
	setOpenKey,
	onSelect,
	groupLabel = "Grupo de filtros",
	prominent = false,
}: {
	panelKey: string;
	label: string;
	openKey: string | null;
	setOpenKey: (key: string | null) => void;
	onSelect: (action: TAddFilterAction) => void;
	groupLabel?: string;
	prominent?: boolean;
}) {
	const isOpen = openKey === panelKey;
	if (!isOpen) {
		return (
			<Button
				type="button"
				variant={prominent ? "outline" : "ghost"}
				size={prominent ? "default" : "sm"}
				className={cn("self-start", prominent ? "h-11 rounded-2xl" : "h-9 rounded-xl text-muted-foreground")}
				onClick={() => setOpenKey(panelKey)}
				aria-expanded={false}
			>
				<Plus className="size-4" aria-hidden />
				{label}
			</Button>
		);
	}

	return (
		<div className="flex w-full flex-col gap-3 rounded-2xl border border-border bg-background p-3 shadow-sm">
			<div className="flex items-center justify-between gap-2">
				<p className="text-label">O QUE VOCÊ QUER FILTRAR?</p>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					aria-label="Fechar lista de filtros"
					className="size-11 rounded-xl"
					onClick={() => setOpenKey(null)}
				>
					<X className="size-4" />
				</Button>
			</div>
			{ADD_FILTER_CATEGORIES.map((category) => (
				<div key={category.key} className="flex flex-col gap-1.5">
					<p className="text-label text-muted-foreground">{category.label}</p>
					<div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
						{category.options.map((option) => {
							const Icon = option.icon;
							const isGroup = option.action.kind === "group";
							return (
								<button
									key={option.key}
									type="button"
									onClick={() => onSelect(option.action)}
									className="flex min-h-11 items-center gap-3 rounded-xl border border-border p-2 text-left transition-colors outline-none hover:border-foreground/20 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
								>
									<span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", CONDITION_TONE_CLASSES[option.tone])}>
										<Icon className="size-4" aria-hidden />
									</span>
									<span className="flex min-w-0 flex-col">
										<span className="text-sm font-semibold">{isGroup ? groupLabel : option.label}</span>
										<span className="text-micro text-muted-foreground">{option.description}</span>
									</span>
								</button>
							);
						})}
					</div>
				</div>
			))}
		</div>
	);
}
