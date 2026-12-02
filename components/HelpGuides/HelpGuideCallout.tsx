"use client";

import type { THelpGuideId } from "@/app/_content/help-guides";
import { Callout } from "@/components/ui/callout";
import { resolveHelpGuides } from "@/lib/help/guides";
import type { TCashbackProgramTerminologyEnum } from "@/schemas/enums";
import { BookOpen, X } from "lucide-react";
import { useEffect, useState } from "react";
import { HelpGuideMaterialActions } from "./HelpGuideMaterialActions";
import { useHelpGuideVideo } from "./HelpGuideVideoDialog";

type HelpGuideCalloutProps = {
	guide: THelpGuideId;
	location: string;
	/** A frase do aviso: por que ler agora ("Antes de ativar, veja…"). O título do guia vem do catálogo. */
	title: string;
	terminologia?: TCashbackProgramTerminologyEnum | null;
	className?: string;
};

const STORAGE_PREFIX = "help-guide-callout-dismissed:";

function readDismissed(key: string) {
	try {
		return window.localStorage.getItem(key) === "1";
	} catch {
		return false;
	}
}

/**
 * Aviso com um guia antes de uma decisão que custa caro desfazer (ligar a baixa automática de
 * estoque). Só vai onde a decisão acontece; dispensado, não volta neste navegador — é conveniência,
 * e o botão GUIA da tela continua lá.
 */
export function HelpGuideCallout({ guide: id, location, title, terminologia, className }: HelpGuideCalloutProps) {
	const storageKey = `${STORAGE_PREFIX}${id}:${location}`;
	// null até ler o navegador: o aviso não pisca para quem já o dispensou.
	const [dismissed, setDismissed] = useState<boolean | null>(null);
	const video = useHelpGuideVideo();
	useEffect(() => setDismissed(readDismissed(storageKey)), [storageKey]);

	const [guide] = resolveHelpGuides([id], terminologia);
	if (!guide || dismissed !== false) return video.dialog;

	function dismiss() {
		setDismissed(true);
		try {
			window.localStorage.setItem(storageKey, "1");
		} catch {
			// sem armazenamento o aviso só volta na próxima visita
		}
	}

	return (
		<>
			<Callout.Root tone="info" className={className}>
				<div className="flex items-start justify-between gap-3">
					<Callout.Title>
						<BookOpen className="h-3.5 w-3.5" aria-hidden />
						{title}
					</Callout.Title>
					<button
						type="button"
						onClick={dismiss}
						aria-label="Dispensar aviso"
						className="-m-1 rounded-md p-1 text-muted-foreground transition-colors hover:bg-background/60 hover:text-foreground"
					>
						<X className="h-3.5 w-3.5" aria-hidden />
					</button>
				</div>
				<Callout.Description>
					<span className="font-medium">{guide.titulo}.</span> {guide.descricao}
				</Callout.Description>
				<HelpGuideMaterialActions guide={guide} location={location} onPlayVideo={video.play} />
			</Callout.Root>
			{video.dialog}
		</>
	);
}
