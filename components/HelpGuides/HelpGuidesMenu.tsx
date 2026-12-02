"use client";

import type { THelpGuideId } from "@/app/_content/help-guides";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { resolveHelpGuides } from "@/lib/help/guides";
import { cn } from "@/lib/utils";
import type { TCashbackProgramTerminologyEnum } from "@/schemas/enums";
import { ArrowUpRight, BookOpen } from "lucide-react";
import { useMemo, useState } from "react";
import { HelpGuideMaterialActions } from "./HelpGuideMaterialActions";
import { useHelpGuideVideo } from "./HelpGuideVideoDialog";

type HelpGuidesMenuProps = {
	/** Os guias da tela, o dela primeiro. */
	guides: readonly THelpGuideId[];
	/** Onde o botão está, para o evento de abertura (`inventory_recount`, `poi_hub`…). */
	location: string;
	/** Cabeçalho do popover quando há mais de um guia ("Guias do estoque"). */
	title?: string;
	/** Terminologia do programa da organização: escolhe a edição dos guias do balcão. */
	terminologia?: TCashbackProgramTerminologyEnum | null;
	className?: string;
};

/**
 * O botão GUIA de uma tela: discreto, sempre no mesmo lugar, nunca dispensado. Abre um popover com
 * o que cada guia ensina e os materiais (formato e tamanho à vista), em vez de levar direto para um
 * arquivo que a pessoa não sabe o que é.
 */
export function HelpGuidesMenu({ guides: ids, location, title, terminologia, className }: HelpGuidesMenuProps) {
	const guides = useMemo(() => resolveHelpGuides(ids, terminologia), [ids, terminologia]);
	const [open, setOpen] = useState(false);
	const video = useHelpGuideVideo();

	if (guides.length === 0) return null;
	const single = guides.length === 1;

	return (
		<>
			<Popover open={open} onOpenChange={setOpen}>
				<PopoverTrigger
					render={
						<Button variant="outline" size="sm" className={cn("flex shrink-0 items-center gap-1.5", className)}>
							<BookOpen className="h-4 w-4 min-h-4 min-w-4" />
							{single ? "GUIA" : "GUIAS"}
						</Button>
					}
				/>
				<PopoverContent align="end" className="w-[min(calc(100vw-2rem),24rem)] gap-0 p-0">
					<div className="flex flex-col gap-0.5 px-4 pt-4 pb-3">
						<p className="text-sm font-semibold tracking-tight">{single ? guides[0].titulo : (title ?? "Guias")}</p>
						<p className="text-xs text-muted-foreground">
							{single ? guides[0].descricao : "Passo a passo com as telas do sistema, para ler na tela ou imprimir."}
						</p>
					</div>
					<ul className={cn("flex max-h-[min(60vh,480px)] flex-col overflow-y-auto border-t border-border", single && "border-t-0")}>
						{guides.map((guide) => (
							<li key={guide.id} className={cn("flex flex-col gap-2 px-4 py-3", !single && "border-b border-border last:border-b-0")}>
								{single ? null : (
									<div className="flex flex-col gap-0.5">
										<span className="text-sm font-medium leading-snug">{guide.titulo}</span>
										<span className="text-xs leading-snug text-muted-foreground">{guide.descricao}</span>
									</div>
								)}
								<HelpGuideMaterialActions
									guide={guide}
									location={location}
									onPlayVideo={(request) => {
										setOpen(false);
										video.play(request);
									}}
								/>
							</li>
						))}
					</ul>
					<a
						href="/help#guias"
						target="_blank"
						rel="noopener noreferrer"
						className="flex items-center justify-between gap-2 rounded-b-2xl border-t border-border px-4 py-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
					>
						Todos os guias na Central de Ajuda
						<ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
					</a>
				</PopoverContent>
			</Popover>
			{video.dialog}
		</>
	);
}
