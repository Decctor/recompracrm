"use client";

import type { THelpGuideId } from "@/app/_content/help-guides";
import { Button } from "@/components/ui/button";
import { describeHelpGuideMaterial, resolveHelpGuides } from "@/lib/help/guides";
import { cn } from "@/lib/utils";
import type { TCashbackProgramTerminologyEnum } from "@/schemas/enums";
import { HelpGuideMaterialIcon, helpGuideMaterialHref, trackHelpGuide } from "./HelpGuideMaterialActions";
import { useHelpGuideVideo } from "./HelpGuideVideoDialog";

type HelpGuideLinkProps = {
	guide: THelpGuideId;
	location: string;
	terminologia?: TCashbackProgramTerminologyEnum | null;
	/** `button` no estado vazio (ação secundária); `inline` dentro de um diálogo ou de um texto. */
	variant?: "button" | "inline";
	className?: string;
};

/**
 * Um guia como ação direta, para onde a pessoa está prestes a fazer a tarefa (estado vazio, diálogo
 * de confirmação): abre o primeiro material do guia e diz o formato ao lado.
 */
export function HelpGuideLink({ guide: id, location, terminologia, variant = "button", className }: HelpGuideLinkProps) {
	const video = useHelpGuideVideo();
	const [guide] = resolveHelpGuides([id], terminologia);
	if (!guide) return null;
	const material = guide.materiais[0];
	const href = helpGuideMaterialHref(guide, material);
	const track = () => trackHelpGuide({ guideId: guide.id, material: material.tipo, action: "abrir", location });

	const content = (
		<>
			<HelpGuideMaterialIcon material={material} className={variant === "button" ? "h-4 w-4 min-h-4 min-w-4" : undefined} />
			<span>Guia: {guide.titulo}</span>
			{/* O formato some no celular: o título do guia é o que precisa caber. */}
			<span className={cn("font-normal", variant === "button" ? "hidden text-muted-foreground sm:inline" : "opacity-75")}>
				· {describeHelpGuideMaterial(material)}
			</span>
		</>
	);

	if (variant === "inline") {
		const inlineClass = cn("inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-primary underline-offset-4 hover:underline", className);
		return (
			<>
				{href ? (
					<a href={href} target="_blank" rel="noopener noreferrer" className={inlineClass} onClick={track}>
						{content}
					</a>
				) : (
					<button
						type="button"
						className={inlineClass}
						onClick={() => {
							track();
							if (material.tipo === "VIDEO") video.play({ guide, material });
						}}
					>
						{content}
					</button>
				)}
				{video.dialog}
			</>
		);
	}

	return (
		<>
			{href ? (
				<Button
					variant="outline"
					size="sm"
					className={cn("flex h-auto min-h-8 items-center gap-1.5 py-1.5 text-left whitespace-normal", className)}
					asChild
				>
					<a href={href} target="_blank" rel="noopener noreferrer" onClick={track}>
						{content}
					</a>
				</Button>
			) : (
				<Button
					variant="outline"
					size="sm"
					className={cn("flex h-auto min-h-8 items-center gap-1.5 py-1.5 text-left whitespace-normal", className)}
					onClick={() => {
						track();
						if (material.tipo === "VIDEO") video.play({ guide, material });
					}}
				>
					{content}
				</Button>
			)}
			{video.dialog}
		</>
	);
}
