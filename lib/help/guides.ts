import { HELP_GUIDES, type THelpGuide, type THelpGuideId, type THelpGuideMaterial, type THelpGuideModule } from "@/app/_content/help-guides";
import type { TCashbackProgramTerminologyEnum } from "@/schemas/enums";

export type TResolvedHelpGuide = THelpGuide & { id: THelpGuideId };

/**
 * Os materiais de um guia que servem para a organização: os sem terminologia valem para todas, os
 * marcados só para a terminologia do programa dela. Sem programa conhecido vale a edição em reais,
 * a mesma que a demo dos guias usa.
 */
export function resolveHelpGuideMaterials(guide: THelpGuide, terminologia?: TCashbackProgramTerminologyEnum | null): THelpGuideMaterial[] {
	const target = terminologia ?? "DINHEIRO";
	return guide.materiais.filter((material) => !material.terminologia || material.terminologia === target);
}

/**
 * Os guias de um ponto do app, na ordem pedida, cada um só com os materiais da organização. Um guia
 * que fica sem material (o de venda com desconto num programa em pontos) não aparece.
 */
export function resolveHelpGuides(ids: readonly THelpGuideId[], terminologia?: TCashbackProgramTerminologyEnum | null): TResolvedHelpGuide[] {
	return ids.flatMap((id) => {
		const guide: THelpGuide = HELP_GUIDES[id];
		const materiais = resolveHelpGuideMaterials(guide, terminologia);
		return materiais.length > 0 ? [{ ...guide, id, materiais }] : [];
	});
}

/** Todos os guias com todos os materiais (as edições lado a lado), por módulo, na ordem do catálogo: a Central de Ajuda. */
export function listHelpGuidesByModule() {
	const groups = new Map<THelpGuideModule, TResolvedHelpGuide[]>();
	for (const [id, guide] of Object.entries(HELP_GUIDES) as [THelpGuideId, THelpGuide][]) {
		const list = groups.get(guide.modulo) ?? [];
		list.push({ ...guide, id });
		groups.set(guide.modulo, list);
	}
	return [...groups.entries()].map(([modulo, guides]) => ({ modulo, guides }));
}

/** A versão entra na URL para que uma publicação nova não seja servida do cache da versão anterior. */
export function versionHelpGuideUrl(url: string, atualizadoEm: string) {
	return appendQuery(url, "v", atualizadoEm);
}

/** URL que baixa o PDF com um nome legível (o Storage responde `Content-Disposition: attachment` com `?download=`). */
export function helpGuideDownloadUrl(url: string, titulo: string, atualizadoEm: string) {
	return appendQuery(versionHelpGuideUrl(url, atualizadoEm), "download", `${titulo}.pdf`);
}

/** O que a pessoa vai abrir, antes de abrir: formato e tamanho. */
export function describeHelpGuideMaterial(material: THelpGuideMaterial) {
	switch (material.tipo) {
		case "PDF":
			return `PDF · ${material.paginas === 1 ? "1 página" : `${material.paginas} páginas`}`;
		case "VIDEO":
			return `Vídeo · ${formatHelpGuideDuration(material.duracaoSegundos)}`;
		case "PAGINA":
			return material.tempoLeitura ? `Tutorial · ${material.tempoLeitura} de leitura` : "Tutorial";
	}
}

export function formatHelpGuideDuration(seconds: number) {
	if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
	return `${Math.round(seconds / 60)} min`;
}

/** `PAGINA` interna (um tutorial de `/help`) ou externa — ambas abrem em nova aba para não tirar a pessoa da tarefa. */
export function isExternalHelpGuideHref(href: string) {
	return /^https?:\/\//.test(href);
}

function appendQuery(url: string, key: string, value: string) {
	return `${url}${url.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}`;
}
