"use client";

import type { TCreateStockMovementOutput } from "@/app/api/inventory/movements/route";
import { getErrorMessage } from "@/lib/errors";
import { createStockMovement } from "@/lib/mutations/stock-movements";
import { useStockMovementContext, useStockMovementItemsByIds, useStockMovementSuggestions } from "@/lib/queries/stock-movements";
import type { TStockMovementItem } from "@/lib/stock/movement-items";
import { getStockMovementDateIssue, STOCK_MOVEMENT_NATURES_BY_DIRECTION } from "@/lib/stock/movement-natures";
import { stockEntityKey } from "@/lib/stock/stock-entity-key";
import type { TStockMovementDirectionEnum, TStockMovementNatureEnum } from "@/schemas/enums";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
	buildCreateStockMovementPayload,
	resolveMovementLine,
	type TMovementLine,
	type TMovementLineContext,
	type TOutflowMode,
	type TResolvedMovementLine,
} from "../helpers/lines";
import type { TMovementStageId } from "../helpers/stages";

/** Saldos que um produto oferece para movimentar: o próprio (quando rastreado) e o de cada variante rastreada. */
export function getStockEntityOptions(item: TStockMovementItem) {
	const options: { productVariantId: string | null; nome: string; quantidade: number }[] = [];
	if (item.rastreamentoEstoqueAtivo) options.push({ productVariantId: null, nome: item.nome, quantidade: item.quantidade });
	for (const variant of item.variantes) options.push({ productVariantId: variant.id, nome: variant.nome, quantidade: variant.quantidade });
	return options;
}

function createLine(item: TStockMovementItem, productVariantId: string | null): TMovementLine {
	const variant = productVariantId ? item.variantes.find((candidate) => candidate.id === productVariantId) : null;
	return {
		key: stockEntityKey({ productId: item.id, productVariantId }),
		productId: item.id,
		productVariantId,
		nome: item.nome,
		varianteNome: variant?.nome ?? null,
		unidade: item.unidade,
		imagemCapaUrl: variant?.imagemCapaUrl ?? item.imagemCapaUrl,
		nature: null,
		lossReason: null,
		mode: null,
		quantity: null,
		remaining: null,
		unitCost: null,
		lotId: null,
		newLot: null,
	};
}

/** Trocar de direção mantém os itens e as quantidades; o resto só vale para a direção anterior. */
function resetLineForDirection(line: TMovementLine): TMovementLine {
	return { ...line, nature: null, lossReason: null, mode: null, remaining: null, unitCost: null, lotId: null, newLot: null };
}

const FALLBACK_NATURE: Record<TStockMovementDirectionEnum, TStockMovementNatureEnum> = { ENTRADA: "COMPRA", SAIDA: "VENDA" };

type TMovementResult = TCreateStockMovementOutput & { direction: TStockMovementDirectionEnum };

type TMovementContext = {
	canViewCosts: boolean;
	direction: TStockMovementDirectionEnum;
	setDirection: (direction: TStockMovementDirectionEnum) => void;

	stage: TMovementStageId;
	goToStage: (stage: TMovementStageId) => void;
	isStageLocked: (stage: TMovementStageId) => boolean;
	next: () => void;
	back: () => void;

	lines: TMovementLine[];
	isSelected: (key: string) => boolean;
	toggleEntity: (item: TStockMovementItem, productVariantId: string | null) => void;
	addEntities: (entries: { item: TStockMovementItem; productVariantId: string | null }[]) => void;
	removeLine: (key: string) => void;
	updateLine: (key: string, changes: Partial<Omit<TMovementLine, "key" | "productId" | "productVariantId">>) => void;
	/** Produto cujo seletor de variantes está aberto. */
	pickerItem: TStockMovementItem | null;
	setPickerItem: (item: TStockMovementItem | null) => void;

	suggestions: ReturnType<typeof useStockMovementSuggestions>["data"];
	suggestionsLoading: boolean;

	defaultNature: TStockMovementNatureEnum;
	setDefaultNature: (nature: TStockMovementNatureEnum) => void;
	globalMode: TOutflowMode;
	setGlobalMode: (mode: TOutflowMode) => void;
	movementDate: Date | null;
	setMovementDate: (date: Date | null) => void;
	dateIssue: string | null;
	notes: string;
	setNotes: (notes: string) => void;

	contextByKey: Map<string, TMovementLineContext>;
	contextLoading: boolean;
	contextError: string | null;
	resolvedByKey: Map<string, TResolvedMovementLine>;
	/** Primeiro problema que impede seguir da etapa de quantidades. */
	firstIssue: { nome: string; text: string } | null;
	movingCount: number;
	ignoredCount: number;
	quantitiesReady: boolean;

	submit: () => void;
	isSubmitting: boolean;
	result: TMovementResult | null;
	restart: () => void;
};

const MovementContext = createContext<TMovementContext | null>(null);

export function useMovement() {
	const context = useContext(MovementContext);
	if (!context) throw new Error("useMovement must be used inside <MovementProvider>.");
	return context;
}

/** "Agora" que acompanha o relógio: o tablet do balcão fica com a página aberta. */
function useNow(intervalMs: number) {
	const [now, setNow] = useState(() => new Date());
	useEffect(() => {
		const timer = setInterval(() => setNow(new Date()), intervalMs);
		return () => clearInterval(timer);
	}, [intervalMs]);
	return now;
}

type MovementProviderProps = {
	initialDirection: TStockMovementDirectionEnum;
	initialProductId: string | null;
	initialProductVariantId: string | null;
	canViewCosts: boolean;
	children: ReactNode;
};

export function MovementProvider({ initialDirection, initialProductId, initialProductVariantId, canViewCosts, children }: MovementProviderProps) {
	const queryClient = useQueryClient();
	const now = useNow(60_000);

	const [direction, setDirectionState] = useState<TStockMovementDirectionEnum>(initialDirection);
	const [stage, setStage] = useState<TMovementStageId>("items");
	const [lines, setLines] = useState<TMovementLine[]>([]);
	const [pickerItem, setPickerItem] = useState<TStockMovementItem | null>(null);
	const [natureOverride, setNatureOverride] = useState<TStockMovementNatureEnum | null>(null);
	const [globalMode, setGlobalMode] = useState<TOutflowMode>("SAIU");
	const [movementDate, setMovementDate] = useState<Date | null>(null);
	const [notes, setNotes] = useState("");
	const [result, setResult] = useState<TMovementResult | null>(null);

	const suggestionsQuery = useStockMovementSuggestions({ direction });
	const suggestedNature = suggestionsQuery.data?.naturezaFrequente ?? null;
	const defaultNature =
		natureOverride ??
		(suggestedNature && STOCK_MOVEMENT_NATURES_BY_DIRECTION[direction].includes(suggestedNature) ? suggestedNature : FALLBACK_NATURE[direction]);

	const setDirection = useCallback(
		(next: TStockMovementDirectionEnum) => {
			if (next === direction) return;
			setDirectionState(next);
			setNatureOverride(null);
			setGlobalMode("SAIU");
			setLines((prev) => prev.map(resetLineForDirection));
		},
		[direction],
	);

	// Produto vindo da página do produto: entra já selecionado, ou abre o seletor quando há mais de um saldo.
	const initialItemQuery = useStockMovementItemsByIds({ ids: initialProductId ? [initialProductId] : [] });
	const initialHandled = useRef(false);
	useEffect(() => {
		if (initialHandled.current || !initialItemQuery.data) return;
		initialHandled.current = true;
		const item = initialItemQuery.data[0];
		if (!item) return;
		const options = getStockEntityOptions(item);
		const chosen = initialProductVariantId
			? options.find((option) => option.productVariantId === initialProductVariantId)
			: options.length === 1
				? options[0]
				: null;
		if (chosen) {
			setLines([createLine(item, chosen.productVariantId)]);
			setStage("quantities");
		} else if (options.length > 1) {
			setPickerItem(item);
		}
	}, [initialItemQuery.data, initialProductVariantId]);

	const isSelected = useCallback((key: string) => lines.some((line) => line.key === key), [lines]);

	const toggleEntity = useCallback((item: TStockMovementItem, productVariantId: string | null) => {
		const key = stockEntityKey({ productId: item.id, productVariantId });
		setLines((prev) =>
			prev.some((line) => line.key === key) ? prev.filter((line) => line.key !== key) : [...prev, createLine(item, productVariantId)],
		);
	}, []);

	const addEntities = useCallback((entries: { item: TStockMovementItem; productVariantId: string | null }[]) => {
		setLines((prev) => {
			const keys = new Set(prev.map((line) => line.key));
			const added = entries
				.map((entry) => createLine(entry.item, entry.productVariantId))
				.filter((line) => {
					if (keys.has(line.key)) return false;
					keys.add(line.key);
					return true;
				});
			return [...prev, ...added];
		});
	}, []);

	const removeLine = useCallback((key: string) => setLines((prev) => prev.filter((line) => line.key !== key)), []);

	const updateLine = useCallback<TMovementContext["updateLine"]>((key, changes) => {
		setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...changes } : line)));
	}, []);

	const dateIssue = movementDate ? getStockMovementDateIssue({ date: movementDate, now }) : null;

	const entities = useMemo(() => lines.map((line) => ({ productId: line.productId, productVariantId: line.productVariantId })), [lines]);
	const contextQuery = useStockMovementContext({
		entities,
		movementDate: dateIssue ? null : movementDate,
		enabled: stage !== "items" && !result,
	});
	const contextByKey = useMemo(
		() => new Map<string, TMovementLineContext>((contextQuery.data ?? []).map((context) => [stockEntityKey(context), context])),
		[contextQuery.data],
	);

	const resolvedByKey = useMemo(() => {
		const map = new Map<string, TResolvedMovementLine>();
		for (const line of lines) {
			map.set(
				line.key,
				resolveMovementLine({ line, direction, defaultNature, globalMode, context: contextByKey.get(line.key) ?? null, movementDate, now }),
			);
		}
		return map;
	}, [lines, direction, defaultNature, globalMode, contextByKey, movementDate, now]);

	const contextError = contextQuery.isError ? getErrorMessage(contextQuery.error) : null;
	// Enquanto o contexto recarrega (item novo, data trocada), o saldo na tela pode ser o anterior:
	// a etapa só libera com o contexto em dia.
	const contextLoading = stage !== "items" && lines.length > 0 && !contextError && (contextQuery.isFetching || contextByKey.size === 0);
	let firstIssue: { nome: string; text: string } | null = null;
	let movingCount = 0;
	let ignoredCount = 0;
	for (const line of lines) {
		const resolved = resolvedByKey.get(line.key);
		if (!resolved) continue;
		const nome = line.varianteNome ? `${line.nome} (${line.varianteNome})` : line.nome;
		if (!contextLoading && !contextError && !contextByKey.has(line.key) && !firstIssue)
			firstIssue = { nome, text: "Não foi possível ler o saldo deste item. Remova-o e escolha de novo." };
		if (resolved.issue && !firstIssue) firstIssue = { nome, text: resolved.issue };
		if (resolved.ignored) ignoredCount += 1;
		else if (resolved.quantity != null) movingCount += 1;
	}
	const quantitiesReady = lines.length > 0 && !dateIssue && !contextLoading && !contextError && !firstIssue && movingCount > 0;

	const isStageLocked = useCallback(
		(target: TMovementStageId) => {
			if (target === "items") return false;
			if (target === "quantities") return lines.length === 0;
			return !quantitiesReady;
		},
		[lines.length, quantitiesReady],
	);
	const goToStage = useCallback(
		(target: TMovementStageId) => {
			if (!isStageLocked(target)) setStage(target);
		},
		[isStageLocked],
	);
	const next = useCallback(() => {
		if (stage === "items" && lines.length > 0) setStage("quantities");
		else if (stage === "quantities" && quantitiesReady) setStage("review");
	}, [stage, lines.length, quantitiesReady]);
	const back = useCallback(() => {
		if (stage === "review") setStage("quantities");
		else if (stage === "quantities") setStage("items");
	}, [stage]);

	const { mutate, isPending } = useMutation({
		mutationKey: ["create-stock-movement"],
		mutationFn: createStockMovement,
		onSuccess: (data) => {
			toast.success(data.message);
			setResult({ ...data, direction });
			for (const key of [
				"product-stock-transactions",
				"products-stock",
				"product-stock-lots",
				"product-by-id",
				"product-stock-analytics",
				"product-price-cost-history",
				"stock-movement-suggestions",
				"stock-movement-items",
			]) {
				queryClient.invalidateQueries({ queryKey: [key] });
			}
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	const submit = useCallback(() => {
		if (!quantitiesReady || isPending) return;
		mutate(buildCreateStockMovementPayload({ direction, defaultNature, globalMode, movementDate, notes, lines, canViewCosts }));
	}, [quantitiesReady, isPending, mutate, direction, defaultNature, globalMode, movementDate, notes, lines, canViewCosts]);

	const restart = useCallback(() => {
		setResult(null);
		setLines([]);
		setNotes("");
		setMovementDate(null);
		setNatureOverride(null);
		setGlobalMode("SAIU");
		setStage("items");
	}, []);

	const value: TMovementContext = {
		canViewCosts,
		direction,
		setDirection,
		stage,
		goToStage,
		isStageLocked,
		next,
		back,
		lines,
		isSelected,
		toggleEntity,
		addEntities,
		removeLine,
		updateLine,
		pickerItem,
		setPickerItem,
		suggestions: suggestionsQuery.data,
		suggestionsLoading: suggestionsQuery.isLoading,
		defaultNature,
		setDefaultNature: setNatureOverride,
		globalMode,
		setGlobalMode,
		movementDate,
		setMovementDate,
		dateIssue,
		notes,
		setNotes,
		contextByKey,
		contextLoading,
		contextError,
		resolvedByKey,
		firstIssue,
		movingCount,
		ignoredCount,
		quantitiesReady,
		submit,
		isSubmitting: isPending,
		result,
		restart,
	};

	return <MovementContext.Provider value={value}>{children}</MovementContext.Provider>;
}
