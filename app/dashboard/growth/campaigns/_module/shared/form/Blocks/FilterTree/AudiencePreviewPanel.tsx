"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getRFMConfigByLabel, RFMLabels } from "@/utils/rfm";
import { Loader2, RotateCw, TriangleAlert, Users } from "lucide-react";

type TAudiencePreviewData = { totalClients: number; bySegment: Record<string, number>; clientsWithoutRfm?: number };

type AudiencePreviewPanelProps = {
	title: string;
	data: TAudiencePreviewData | undefined;
	isLoading: boolean;
	isFetching: boolean;
	isError: boolean;
	onRetry: () => void;
	/** Nada a calcular ainda (sem segmentação e sem filtro). */
	idleText?: string | null;
	/** Grupos vazios que a prévia deixou de fora (`pruneIncompleteFilterGroups`). */
	prunedGroups: number;
};

const SEGMENT_ORDER = new Map(RFMLabels.map((label, index) => [label.text, index]));
const MAX_LEGEND_ITEMS = 4;

/** Prévia da audiência/público: total e de que segmentos ele vem. */
export default function AudiencePreviewPanel({
	title,
	data,
	isLoading,
	isFetching,
	isError,
	onRetry,
	idleText,
	prunedGroups,
}: AudiencePreviewPanelProps) {
	const segments = Object.entries(data?.bySegment ?? {})
		.filter(([, count]) => count > 0)
		.sort(([a, countA], [b, countB]) => countB - countA || (SEGMENT_ORDER.get(a) ?? 99) - (SEGMENT_ORDER.get(b) ?? 99));
	const withoutRfm = data?.clientsWithoutRfm ?? 0;
	const total = data?.totalClients ?? 0;
	const legend = segments.slice(0, MAX_LEGEND_ITEMS);
	const hiddenSegments = segments.length - legend.length;

	return (
		<section aria-live="polite" className="text-numeric flex w-full flex-col gap-3 rounded-2xl border border-border bg-card p-3">
			<div className="flex items-center justify-between gap-2">
				<p className="text-label flex items-center gap-2 text-muted-foreground">
					<Users className="size-4" aria-hidden />
					{title}
				</p>
				{isFetching && !isLoading ? <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Atualizando prévia" /> : null}
			</div>

			{idleText ? (
				<p className="text-sm text-muted-foreground">{idleText}</p>
			) : isLoading ? (
				<div className="flex items-center gap-2 text-sm text-muted-foreground">
					<Loader2 className="size-4 animate-spin" aria-hidden />
					Calculando a prévia...
				</div>
			) : isError ? (
				<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-destructive-surface px-3 py-2 text-sm text-destructive-surface-foreground">
					<span className="flex items-center gap-2">
						<TriangleAlert className="size-4 shrink-0" aria-hidden />
						Não foi possível calcular a prévia.
					</span>
					<Button type="button" variant="ghost" size="sm" className="h-9 rounded-xl" onClick={onRetry}>
						<RotateCw className="size-4" aria-hidden />
						TENTAR DE NOVO
					</Button>
				</div>
			) : (
				<>
					<p className="flex items-baseline gap-2">
						<strong className="text-3xl font-extrabold leading-none">{total.toLocaleString("pt-BR")}</strong>
						<span className="text-sm text-muted-foreground">{total === 1 ? "cliente" : "clientes"}</span>
					</p>
					{total > 0 && (segments.length > 0 || withoutRfm > 0) ? (
						<div className="flex flex-col gap-2">
							<div className="flex h-2 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
								{segments.map(([segment, count]) => (
									<span key={segment} className={cn("h-full", getRFMConfigByLabel(segment).backgroundCollor)} style={{ width: `${(count / total) * 100}%` }} />
								))}
								{withoutRfm > 0 ? <span className="h-full bg-muted-foreground/40" style={{ width: `${(withoutRfm / total) * 100}%` }} /> : null}
							</div>
							<ul className="flex flex-wrap gap-x-3 gap-y-1">
								{legend.map(([segment, count]) => (
									<li key={segment} className="text-micro flex items-center gap-1.5">
										<span className={cn("size-2 rounded-full", getRFMConfigByLabel(segment).backgroundCollor)} aria-hidden />
										<span className="text-muted-foreground">{segment}</span>
										<span className="font-semibold">{count.toLocaleString("pt-BR")}</span>
									</li>
								))}
								{hiddenSegments > 0 ? (
									<li className="text-micro text-muted-foreground">
										+{hiddenSegments} {hiddenSegments === 1 ? "segmento" : "segmentos"}
									</li>
								) : null}
								{withoutRfm > 0 ? (
									<li className="text-micro flex items-center gap-1.5">
										<span className="size-2 rounded-full bg-muted-foreground/40" aria-hidden />
										<span className="text-muted-foreground">SEM SEGMENTO</span>
										<span className="font-semibold">{withoutRfm.toLocaleString("pt-BR")}</span>
									</li>
								) : null}
							</ul>
						</div>
					) : null}
				</>
			)}

			{prunedGroups > 0 && !idleText ? (
				<p className="text-micro flex items-center gap-1.5 text-warning-surface-foreground">
					<TriangleAlert className="size-3.5 shrink-0" aria-hidden />
					{prunedGroups === 1 ? "Um grupo vazio ficou fora da prévia." : `${prunedGroups} grupos vazios ficaram fora da prévia.`}
				</p>
			) : null}
		</section>
	);
}
