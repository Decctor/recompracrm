"use client";

import type { TGetCustomFieldsOutputDefault } from "@/app/api/custom-fields/route";
import ControlCustomField from "@/components/Modals/CustomFields/ControlCustomField";
import NewCustomField from "@/components/Modals/CustomFields/NewCustomField";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { listNativeCustomFields } from "@/lib/custom-fields/native-catalog";
import { getErrorMessage } from "@/lib/errors";
import { createCustomField } from "@/lib/mutations/custom-fields";
import { useCustomFields } from "@/lib/queries/custom-fields";
import { cn } from "@/lib/utils";
import { CUSTOM_FIELD_TYPE_LABELS } from "@/schemas/enums";
import type { TShopOrderFieldPlacement, TShopSettingsConfiguration } from "@/schemas/shop";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ListChecks, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type TCustomField = TGetCustomFieldsOutputDefault["customFields"][number];
type TModality = TShopOrderFieldPlacement["modalidades"][number];

const MODALITY_OPTIONS: Array<{ value: TModality; label: string }> = [
	{ value: "RETIRADA", label: "Retirada" },
	{ value: "ENTREGA", label: "Entrega" },
];

// Ao colocar uma pergunta nova: obrigatória e nas modalidades que a loja atende. Descartáveis,
// o caso que motivou o recurso, nasce só na entrega — no balcão a pessoa pede na hora.
function buildDefaultPlacement(campoId: string, config: TShopSettingsConfiguration, chaveNativa?: string | null): TShopOrderFieldPlacement {
	const served = MODALITY_OPTIONS.map((option) => option.value).filter((modality) =>
		modality === "RETIRADA" ? config.atendimento.retirada.ativo : config.atendimento.entrega.ativo,
	);
	const modalidades: TModality[] =
		chaveNativa === "descartaveis" && config.atendimento.entrega.ativo ? ["ENTREGA"] : served.length > 0 ? served : ["RETIRADA", "ENTREGA"];
	return { campoId, obrigatorio: true, modalidades };
}

/**
 * Seção "Perguntas do pedido" das configurações da loja. A pergunta em si é um campo
 * personalizado de VENDA (definição compartilhada, editada pelos modais de campo); aqui se decide
 * só a COLOCAÇÃO no checkout: ordem, obrigatoriedade e modalidades. Tudo vai no rascunho do
 * painel e é gravado pelo SALVAR, junto com o resto da configuração.
 */
export default function ShopOrderFieldsSection({
	config,
	updateConfig,
}: {
	config: TShopSettingsConfiguration;
	updateConfig: (config: TShopSettingsConfiguration) => void;
}) {
	const queryClient = useQueryClient();
	const { data, isLoading } = useCustomFields({ entidade: "VENDA" });
	const [newFieldOpen, setNewFieldOpen] = useState(false);
	const [editFieldId, setEditFieldId] = useState<string | null>(null);

	const fields = data?.customFields ?? [];
	const fieldsById = new Map(fields.map((field) => [field.id, field]));
	const placements = config.camposPedido;
	const placedIds = new Set(placements.map((placement) => placement.campoId));
	const availableFields = fields.filter((field) => field.ativo && !placedIds.has(field.id));
	const takenNativeKeys = new Set(fields.map((field) => field.chaveNativa).filter(Boolean));
	const missingNativeFields = listNativeCustomFields("VENDA").filter((nativeField) => !takenNativeKeys.has(nativeField.chave));

	const setPlacements = (camposPedido: TShopOrderFieldPlacement[]) => updateConfig({ ...config, camposPedido });
	const updatePlacement = (campoId: string, changes: Partial<TShopOrderFieldPlacement>) =>
		setPlacements(placements.map((placement) => (placement.campoId === campoId ? { ...placement, ...changes } : placement)));
	const movePlacement = (index: number, direction: -1 | 1) => {
		const target = index + direction;
		if (target < 0 || target >= placements.length) return;
		const next = [...placements];
		[next[index], next[target]] = [next[target], next[index]];
		setPlacements(next);
	};
	const placeField = (campoId: string, chaveNativa?: string | null) =>
		setPlacements([...placements, buildDefaultPlacement(campoId, config, chaveNativa)]);

	const enableNativeFieldMutation = useMutation({
		mutationFn: (chave: string) =>
			createCustomField({
				customField: { entidade: "VENDA", chaveNativa: chave, titulo: null, tipo: null, descricao: null, opcoes: null, ativo: true },
			}),
		onSuccess: async (response, chave) => {
			await queryClient.invalidateQueries({ queryKey: ["custom-fields"] });
			placeField(response.data.insertedId, chave);
			toast.success("Pergunta criada. Salve as configurações para publicá-la no checkout.");
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	return (
		<div className="space-y-6">
			<div>
				<h2 className="text-xl font-black tracking-tight">Perguntas do pedido</h2>
				<p className="mt-1 text-sm text-muted-foreground">
					Perguntas feitas uma vez por pedido, no checkout. A resposta sai no ticket de preparo e na mensagem do pedido. Elas nunca mudam o valor: o que
					custa dinheiro é adicional do produto.
				</p>
			</div>

			{placements.length === 0 ? (
				<div className="rounded-2xl border border-dashed p-6 text-center">
					<ListChecks className="mx-auto size-6 text-muted-foreground" />
					<p className="mt-2 text-sm font-semibold">Nenhuma pergunta no checkout</p>
					<p className="mt-1 text-sm text-muted-foreground">Adicione uma pergunta pronta ou crie a sua.</p>
				</div>
			) : (
				<div className="divide-y rounded-2xl border">
					{placements.map((placement, index) => {
						const field = fieldsById.get(placement.campoId);
						return (
							<PlacementRow
								key={placement.campoId}
								placement={placement}
								field={field}
								isLoading={isLoading}
								isFirst={index === 0}
								isLast={index === placements.length - 1}
								onMove={(direction) => movePlacement(index, direction)}
								onChange={(changes) => updatePlacement(placement.campoId, changes)}
								onRemove={() => setPlacements(placements.filter((item) => item.campoId !== placement.campoId))}
								onEdit={() => setEditFieldId(placement.campoId)}
							/>
						);
					})}
				</div>
			)}

			<div className="space-y-3">
				{missingNativeFields.map((nativeField) => (
					<div key={nativeField.chave} className="flex flex-col gap-3 rounded-2xl border bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between">
						<div className="min-w-0">
							<p className="flex items-center gap-1.5 text-sm font-bold">
								<Sparkles className="size-4 text-primary" />
								{nativeField.titulo}
							</p>
							<p className="mt-0.5 text-xs text-muted-foreground">{(nativeField.opcoes ?? []).map((option) => option.titulo).join(" · ")}</p>
						</div>
						<Button
							variant="outline"
							size="sm"
							className="shrink-0"
							disabled={enableNativeFieldMutation.isPending}
							onClick={() => enableNativeFieldMutation.mutate(nativeField.chave)}
						>
							<Plus className="size-4" />
							ADICIONAR
						</Button>
					</div>
				))}

				{availableFields.length > 0 ? (
					<div className="rounded-2xl border p-4">
						<p className="text-xs font-black tracking-wider text-muted-foreground uppercase">Perguntas fora do checkout</p>
						<div className="mt-2 flex flex-wrap gap-2">
							{availableFields.map((field) => (
								<Button key={field.id} variant="secondary" size="sm" onClick={() => placeField(field.id, field.chaveNativa)}>
									<Plus className="size-4" />
									{field.titulo}
								</Button>
							))}
						</div>
					</div>
				) : null}

				<Button variant="outline" onClick={() => setNewFieldOpen(true)}>
					<Plus className="size-4" />
					CRIAR PERGUNTA
				</Button>
			</div>

			{newFieldOpen ? (
				<NewCustomField
					closeModal={() => setNewFieldOpen(false)}
					initialState={{
						customField: {
							entidade: "VENDA",
							chaveNativa: null,
							titulo: "",
							descricao: null,
							tipo: "ESCOLHA_UNICA",
							opcoes: [
								{ valor: "", titulo: "", legenda: null, icone: null },
								{ valor: "", titulo: "", legenda: null, icone: null },
							],
							ativo: true,
						},
					}}
					callbacks={{
						onSuccess: (response) => {
							placeField(response.data.insertedId);
							toast.info("Salve as configurações para publicar a pergunta no checkout.");
						},
					}}
				/>
			) : null}
			{editFieldId ? <ControlCustomField customFieldId={editFieldId} closeModal={() => setEditFieldId(null)} /> : null}
		</div>
	);
}

function PlacementRow({
	placement,
	field,
	isLoading,
	isFirst,
	isLast,
	onMove,
	onChange,
	onRemove,
	onEdit,
}: {
	placement: TShopOrderFieldPlacement;
	field: TCustomField | undefined;
	isLoading: boolean;
	isFirst: boolean;
	isLast: boolean;
	onMove: (direction: -1 | 1) => void;
	onChange: (changes: Partial<TShopOrderFieldPlacement>) => void;
	onRemove: () => void;
	onEdit: () => void;
}) {
	const toggleModality = (modality: TModality) => {
		const has = placement.modalidades.includes(modality);
		const next = has ? placement.modalidades.filter((item) => item !== modality) : [...placement.modalidades, modality];
		// Sem modalidade a pergunta nunca seria feita: remova-a em vez de esvaziar.
		if (next.length === 0) {
			toast.error("A pergunta precisa valer para ao menos uma modalidade. Para tirá-la do checkout, remova-a.");
			return;
		}
		onChange({ modalidades: MODALITY_OPTIONS.map((option) => option.value).filter((value) => next.includes(value)) });
	};

	// Campo desativado ou apagado: o checkout já o ignora; aqui ele aparece para ser removido.
	const isUnavailable = !isLoading && (!field || !field.ativo);

	return (
		<div className="flex flex-col gap-3 p-4">
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0">
					<p className={cn("text-sm font-bold", isUnavailable && "text-muted-foreground line-through")}>
						{field?.titulo ?? (isLoading ? "Carregando..." : "Pergunta removida")}
					</p>
					<p className="mt-0.5 text-xs text-muted-foreground">
						{isUnavailable
							? "Desativada: não aparece no checkout."
							: field
								? [CUSTOM_FIELD_TYPE_LABELS[field.tipo], (field.opcoes ?? []).map((option) => option.titulo).join(" · ")].filter(Boolean).join(" — ")
								: null}
					</p>
				</div>
				<div className="flex shrink-0 items-center gap-1">
					<Button variant="ghost" size="icon" className="size-8" aria-label="Subir" disabled={isFirst} onClick={() => onMove(-1)}>
						<ArrowUp className="size-4" />
					</Button>
					<Button variant="ghost" size="icon" className="size-8" aria-label="Descer" disabled={isLast} onClick={() => onMove(1)}>
						<ArrowDown className="size-4" />
					</Button>
					{field ? (
						<Button variant="ghost" size="icon" className="size-8" aria-label="Editar pergunta" onClick={onEdit}>
							<Pencil className="size-4" />
						</Button>
					) : null}
					<Button variant="ghost" size="icon" className="size-8" aria-label="Remover do checkout" onClick={onRemove}>
						<Trash2 className="size-4" />
					</Button>
				</div>
			</div>
			{!isUnavailable ? (
				<div className="flex flex-wrap items-center gap-x-5 gap-y-3">
					<label className="flex items-center gap-2 text-sm">
						<Switch checked={placement.obrigatorio} onCheckedChange={(obrigatorio) => onChange({ obrigatorio })} />
						Obrigatória
					</label>
					<div className="flex items-center gap-1.5">
						<span className="text-xs text-muted-foreground">Perguntar na</span>
						{MODALITY_OPTIONS.map((option) => {
							const isActive = placement.modalidades.includes(option.value);
							return (
								<button
									key={option.value}
									type="button"
									aria-pressed={isActive}
									onClick={() => toggleModality(option.value)}
									className={cn(
										"rounded-full border px-3 py-1 text-xs font-semibold transition-colors",
										isActive ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:border-primary/50",
									)}
								>
									{option.label}
								</button>
							);
						})}
					</div>
				</div>
			) : null}
		</div>
	);
}
