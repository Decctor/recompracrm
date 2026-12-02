"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import type { THelpGuideVideoRequest } from "./HelpGuideMaterialActions";

// O player só é baixado quando alguém abre um vídeo: os pontos de ajuda ficam em telas de trabalho.
const MuxPlayer = dynamic(() => import("@mux/mux-player-react"), { ssr: false });

/**
 * Estado do vídeo aberto, para quem mostra guias. O diálogo vive fora do popover que pediu o vídeo:
 * o popover fecha ao perder o foco e levaria o player junto.
 */
export function useHelpGuideVideo() {
	const [request, setRequest] = useState<THelpGuideVideoRequest | null>(null);
	const play = useCallback((next: THelpGuideVideoRequest) => setRequest(next), []);
	const dialog = request ? <HelpGuideVideoDialog request={request} onClose={() => setRequest(null)} /> : null;
	return { play, dialog };
}

function HelpGuideVideoDialog({ request, onClose }: { request: THelpGuideVideoRequest; onClose: () => void }) {
	const { guide, material } = request;
	return (
		<Dialog open onOpenChange={(open) => (open ? null : onClose())}>
			<DialogContent className="sm:max-w-3xl">
				<DialogHeader>
					<DialogTitle>{guide.titulo}</DialogTitle>
					<DialogDescription>{guide.descricao}</DialogDescription>
				</DialogHeader>
				<div className="relative aspect-video w-full overflow-hidden rounded-lg bg-black">
					{material.fonte.provedor === "MUX" ? (
						<MuxPlayer
							streamType="on-demand"
							playbackId={material.fonte.playbackId}
							metadata={{ video_title: guide.titulo }}
							autoPlay
							style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
						/>
					) : (
						// biome-ignore lint/a11y/useMediaCaption: os vídeos de guia são narrados sobre a tela; legenda entra quando houver
						<video src={material.fonte.url} controls autoPlay playsInline className="absolute inset-0 h-full w-full" />
					)}
				</div>
			</DialogContent>
		</Dialog>
	);
}
