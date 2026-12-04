"use client";

import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { useClientTags } from "@/lib/queries/clients";
import { cn } from "@/lib/utils";
import { CampaignTagFilterConfigSchema, type TCampaignTagFilterConfig } from "@/schemas/campaigns";
import { Check, Tag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type TagEditorProps = {
	initialValue?: TCampaignTagFilterConfig;
	onConfirm: (config: TCampaignTagFilterConfig) => void;
	closeModal: () => void;
};

/** Editor da condição TAG: clientes com ao menos uma das tags. "Sem a tag" = esta condição num grupo EXCETO. */
export default function TagEditor({ initialValue, onConfirm, closeModal }: TagEditorProps) {
	const { data: tags = [], isLoading, isError } = useClientTags();
	const [tagIds, setTagIds] = useState<string[]>(initialValue?.tagIds ?? []);

	function toggleTag(tagId: string) {
		setTagIds((current) => (current.includes(tagId) ? current.filter((item) => item !== tagId) : [...current, tagId]));
	}

	function handleConfirm() {
		const parsed = CampaignTagFilterConfigSchema.safeParse({ tagIds });
		if (!parsed.success) {
			toast.error(parsed.error.issues[0]?.message ?? "Selecione ao menos uma tag.");
			return;
		}
		onConfirm(parsed.data);
		closeModal();
	}

	return (
		<ResponsiveMenu
			menuTitle="TAG"
			menuDescription="Clientes com ao menos uma das tags selecionadas. Para excluir quem tem a tag, use EXCETO no grupo."
			menuActionButtonText="CONFIRMAR"
			menuCancelButtonText="CANCELAR"
			menuActionButtonDisabled={tagIds.length === 0}
			actionFunction={handleConfirm}
			actionIsLoading={false}
			stateIsLoading={false}
			stateError={null}
			closeMenu={closeModal}
			dialogVariant="sm"
		>
			<ResponsiveMenuSection title="TAGS" icon={<Tag className="size-4" />}>
				{isLoading ? (
					<p className="text-sm text-muted-foreground">Carregando tags...</p>
				) : isError ? (
					<p className="rounded-xl bg-destructive-surface px-3 py-2 text-sm text-destructive-surface-foreground">Não foi possível carregar as tags.</p>
				) : tags.length === 0 ? (
					<div className="flex flex-col gap-1 rounded-2xl border border-dashed border-border px-4 py-4 text-center">
						<p className="text-sm font-medium">Nenhuma tag cadastrada ainda.</p>
						<p className="text-micro text-muted-foreground">Tags são criadas no cadastro do cliente: em Clientes, abra um cliente e use o bloco Tags.</p>
					</div>
				) : (
					<>
						<p className="text-micro text-muted-foreground">Toque para marcar. Entra quem tiver qualquer uma das tags marcadas.</p>
						<div className="flex w-full flex-wrap items-center gap-2">
							{tags.map((tag) => {
								const selected = tagIds.includes(tag.id);
								return (
									<button
										key={tag.id}
										type="button"
										onClick={() => toggleTag(tag.id)}
										aria-pressed={selected}
										style={selected ? { backgroundColor: tag.cor, color: tag.corForeground, borderColor: tag.cor } : undefined}
										className={cn(
											"flex h-10 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
											!selected && "border-border text-foreground/80 hover:bg-muted/60",
										)}
									>
										{selected ? (
											<Check className="size-4" aria-hidden />
										) : (
											<span className="size-2.5 rounded-full" style={{ backgroundColor: tag.cor }} aria-hidden />
										)}
										{tag.titulo}
									</button>
								);
							})}
						</div>
					</>
				)}
			</ResponsiveMenuSection>
		</ResponsiveMenu>
	);
}
