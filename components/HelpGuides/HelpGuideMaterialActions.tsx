"use client";

import type { THelpGuideId, THelpGuideMaterial } from "@/app/_content/help-guides";
import { captureClientEvent } from "@/lib/analytics/posthog-client";
import { describeHelpGuideMaterial, helpGuideDownloadUrl, type TResolvedHelpGuide, versionHelpGuideUrl } from "@/lib/help/guides";
import { cn } from "@/lib/utils";
import { BookOpenText, Download, FileText, PlayCircle } from "lucide-react";

export type THelpGuideVideoRequest = { guide: TResolvedHelpGuide; material: Extract<THelpGuideMaterial, { tipo: "VIDEO" }> };

/** Toda abertura de guia é um evento: diz quais pontos de ajuda são usados e quais podem sair. */
export function trackHelpGuide({
	guideId,
	material,
	action,
	location,
}: {
	guideId: THelpGuideId;
	material: THelpGuideMaterial["tipo"];
	action: "abrir" | "baixar";
	location: string;
}) {
	captureClientEvent({ event: "help_guide_opened", properties: { guide_id: guideId, material, action, location } });
}

/** Ícone do formato: o que a pessoa vai abrir, antes de abrir. */
export function HelpGuideMaterialIcon({ material, className }: { material: THelpGuideMaterial; className?: string }) {
	const Icon = material.tipo === "PDF" ? FileText : material.tipo === "VIDEO" ? PlayCircle : BookOpenText;
	return <Icon className={cn("h-3.5 w-3.5 min-h-3.5 min-w-3.5", className)} aria-hidden />;
}

/** O endereço que abre o material (PDF e página); vídeo abre no diálogo e não tem endereço. */
export function helpGuideMaterialHref(guide: TResolvedHelpGuide, material: THelpGuideMaterial) {
	if (material.tipo === "PDF") return versionHelpGuideUrl(material.url, guide.atualizadoEm);
	if (material.tipo === "PAGINA") return material.href;
	return null;
}

type HelpGuideMaterialActionsProps = {
	guide: TResolvedHelpGuide;
	location: string;
	onPlayVideo: (request: THelpGuideVideoRequest) => void;
	className?: string;
};

/**
 * Os materiais de um guia como ações compactas: abrir (nova aba, para não tirar a pessoa da tarefa),
 * baixar o PDF com nome legível, assistir o vídeo no diálogo. Cada uma diz formato e tamanho.
 */
export function HelpGuideMaterialActions({ guide, location, onPlayVideo, className }: HelpGuideMaterialActionsProps) {
	return (
		<div className={cn("flex flex-wrap items-center gap-1.5", className)}>
			{guide.materiais.map((material, index) => {
				const label = describeHelpGuideMaterial(material);
				const chip =
					"inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
				if (material.tipo === "VIDEO") {
					return (
						<button
							key={index}
							type="button"
							className={chip}
							onClick={() => {
								trackHelpGuide({ guideId: guide.id, material: material.tipo, action: "abrir", location });
								onPlayVideo({ guide, material });
							}}
						>
							<HelpGuideMaterialIcon material={material} className="text-primary" />
							{label}
						</button>
					);
				}
				const href = helpGuideMaterialHref(guide, material) ?? "#";
				return (
					<span key={index} className="inline-flex items-center gap-1">
						<a
							href={href}
							target="_blank"
							rel="noopener noreferrer"
							className={chip}
							onClick={() => trackHelpGuide({ guideId: guide.id, material: material.tipo, action: "abrir", location })}
						>
							<HelpGuideMaterialIcon material={material} className="text-primary" />
							{label}
						</a>
						{material.tipo === "PDF" ? (
							<a
								href={helpGuideDownloadUrl(material.url, guide.titulo, guide.atualizadoEm)}
								className={cn(chip, "w-7 justify-center px-0 text-muted-foreground hover:text-foreground")}
								aria-label={`Baixar o PDF: ${guide.titulo}`}
								title="Baixar PDF"
								onClick={() => trackHelpGuide({ guideId: guide.id, material: material.tipo, action: "baixar", location })}
							>
								<Download className="h-3.5 w-3.5" aria-hidden />
							</a>
						) : null}
					</span>
				);
			})}
		</div>
	);
}
