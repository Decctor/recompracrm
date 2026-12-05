/** Tons das mensagens e marcas dos fluxos em etapas, sobre as superfícies semânticas do tema (DESIGN.md §2). */
export const STAGED_FLOW_TONE_CLASSES = {
	ok: "bg-success-surface text-success-surface-foreground",
	warn: "bg-warning-surface text-warning-surface-foreground",
	info: "bg-info-surface text-info-surface-foreground",
	bad: "bg-destructive/10 text-destructive",
	mute: "bg-muted text-muted-foreground",
} as const;
export type TStagedFlowTone = keyof typeof STAGED_FLOW_TONE_CLASSES;
