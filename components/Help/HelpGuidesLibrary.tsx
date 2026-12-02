"use client";

import { HELP_GUIDE_MODULE_LABELS, type THelpGuideMaterial } from "@/app/_content/help-guides";
import {
	HelpGuideMaterialIcon,
	helpGuideMaterialHref,
	type THelpGuideVideoRequest,
	trackHelpGuide,
} from "@/components/HelpGuides/HelpGuideMaterialActions";
import { useHelpGuideVideo } from "@/components/HelpGuides/HelpGuideVideoDialog";
import { describeHelpGuideMaterial, helpGuideDownloadUrl, listHelpGuidesByModule, type TResolvedHelpGuide } from "@/lib/help/guides";
import { Download } from "lucide-react";

const LOCATION = "help_center";

const EDITION_LABELS: Record<NonNullable<THelpGuideMaterial["terminologia"]>, string> = {
	DINHEIRO: "Programa em reais",
	PONTOS: "Programa em pontos",
};

/**
 * Os guias na Central de Ajuda, por módulo: uma lista, não uma grade de cartões — o que diferencia
 * um guia do outro é o título e o que ele ensina. As edições aparecem lado a lado, com o programa a
 * que servem; dentro do app cada organização só vê a sua.
 */
export function HelpGuidesLibrary() {
	const groups = listHelpGuidesByModule();
	const video = useHelpGuideVideo();

	return (
		<section id="guias" className="scroll-mt-[60px] pt-20 sm:pt-24">
			<div className="mx-auto max-w-[1240px] px-6">
				<h2 className="m-0 text-[32px] font-semibold leading-[1.05] tracking-[-0.035em] sm:text-[40px]">Guias</h2>
				<p className="m-0 mt-3 max-w-[640px] text-[17px] leading-[1.6] text-[#5b6a70]">
					Passo a passo com as telas do sistema, para ler no navegador, baixar ou imprimir e deixar no balcão.
				</p>
				<div className="mt-10 flex flex-col gap-12">
					{groups.map(({ modulo, guides }) => (
						<div key={modulo}>
							<h3 className="m-0 mb-4 text-[20px] font-semibold tracking-[-0.02em]">{HELP_GUIDE_MODULE_LABELS[modulo]}</h3>
							<ul className="m-0 list-none divide-y divide-[#eef1f2] rounded-3xl border border-[rgba(14,18,20,0.08)] bg-white p-0">
								{guides.map((guide) => (
									<li key={guide.id} className="grid grid-cols-1 items-center gap-4 px-6 py-5 md:grid-cols-[minmax(0,1fr)_auto] sm:px-7">
										<div className="flex min-w-0 flex-col gap-1">
											<span className="text-[17px] font-semibold leading-[1.3] tracking-[-0.015em] text-[#0e1214]">{guide.titulo}</span>
											<span className="text-[15px] leading-[1.55] text-[#5b6a70]">{guide.descricao}</span>
										</div>
										<div className="flex flex-wrap items-center gap-2 md:justify-end">
											{guide.materiais.map((material, index) => (
												<LibraryMaterial key={index} guide={guide} material={material} onPlayVideo={video.play} />
											))}
										</div>
									</li>
								))}
							</ul>
						</div>
					))}
				</div>
			</div>
			{video.dialog}
		</section>
	);
}

type LibraryMaterialProps = {
	guide: TResolvedHelpGuide;
	material: THelpGuideMaterial;
	onPlayVideo: (request: THelpGuideVideoRequest) => void;
};

function LibraryMaterial({ guide, material, onPlayVideo }: LibraryMaterialProps) {
	const label = (
		<>
			<HelpGuideMaterialIcon material={material} className="size-4 text-[#24549c]" />
			<span className="flex flex-col items-start leading-[1.2]">
				{material.terminologia ? <span className="text-[11px] font-medium text-[#687a80]">{EDITION_LABELS[material.terminologia]}</span> : null}
				<span>{describeHelpGuideMaterial(material)}</span>
			</span>
		</>
	);
	const chip =
		"inline-flex min-h-10 items-center gap-2 rounded-full border border-[#e3e8ea] bg-white px-3.5 py-1.5 text-[13px] font-medium text-[#0e1214] transition-colors hover:border-[#24549c] hover:text-[#24549c]";
	const href = helpGuideMaterialHref(guide, material);

	if (material.tipo === "VIDEO" || !href) {
		return (
			<button
				type="button"
				className={chip}
				onClick={() => {
					trackHelpGuide({ guideId: guide.id, material: material.tipo, action: "abrir", location: LOCATION });
					if (material.tipo === "VIDEO") onPlayVideo({ guide, material });
				}}
			>
				{label}
			</button>
		);
	}

	return (
		<span className="inline-flex items-center gap-1">
			<a
				href={href}
				target="_blank"
				rel="noopener noreferrer"
				className={chip}
				onClick={() => trackHelpGuide({ guideId: guide.id, material: material.tipo, action: "abrir", location: LOCATION })}
			>
				{label}
			</a>
			{material.tipo === "PDF" ? (
				<a
					href={helpGuideDownloadUrl(material.url, guide.titulo, guide.atualizadoEm)}
					aria-label={`Baixar o PDF: ${guide.titulo}${material.terminologia ? ` (${EDITION_LABELS[material.terminologia].toLowerCase()})` : ""}`}
					title="Baixar PDF"
					className="inline-flex size-10 items-center justify-center rounded-full border border-[#e3e8ea] bg-white text-[#687a80] transition-colors hover:border-[#24549c] hover:text-[#24549c]"
					onClick={() => trackHelpGuide({ guideId: guide.id, material: material.tipo, action: "baixar", location: LOCATION })}
				>
					<Download className="size-4" aria-hidden />
				</a>
			) : null}
		</span>
	);
}
