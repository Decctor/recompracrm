"use client";

import { StagedFlowActionBar, type TStagedFlowMessage } from "@/components/StagedFlow/StagedFlowActionBar";
import { Button } from "@/components/ui/button";
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, CircleAlert, CircleCheck, Info, Loader2, Pointer, Trash2 } from "lucide-react";
import { useMovement } from "./movement-provider";

/** Barra fixa no rodapé: o que falta (ou que está tudo certo) e a ação da etapa. */
export default function MovementActionBar() {
	const { stage, direction, lines, resolvedByKey, dateIssue, contextLoading, contextError, firstIssue, movingCount, ignoredCount, quantitiesReady } =
		useMovement();
	const { next, back, submit, isSubmitting } = useMovement();
	const outflow = direction === "SAIDA";

	let message: TStagedFlowMessage;
	if (stage === "items") {
		message =
			lines.length === 0
				? { tone: "mute", icon: Pointer, text: outflow ? "Toque nos itens que saíram." : "Toque nos itens que entraram." }
				: { tone: "ok", icon: CircleCheck, text: `${lines.length} ${lines.length === 1 ? "item selecionado" : "itens selecionados"}.` };
	} else if (lines.length === 0) {
		message = { tone: "warn", icon: CircleAlert, text: "Nenhum item selecionado. Volte e escolha os itens." };
	} else if (dateIssue) {
		message = { tone: "bad", icon: CircleAlert, text: dateIssue };
	} else if (contextError) {
		message = { tone: "bad", icon: CircleAlert, text: contextError };
	} else if (contextLoading) {
		message = { tone: "mute", icon: Loader2, text: "Lendo os saldos…" };
	} else if (firstIssue) {
		message = { tone: "warn", icon: CircleAlert, text: `${firstIssue.nome}: ${firstIssue.text}` };
	} else if (movingCount === 0) {
		message = { tone: "warn", icon: CircleAlert, text: "Sobrou o saldo inteiro de todos os itens: nada saiu." };
	} else if (stage === "quantities") {
		message = {
			tone: "info",
			icon: Info,
			text:
				ignoredCount > 0
					? `${movingCount} a registrar. ${ignoredCount} sem saída ${ignoredCount === 1 ? "fica" : "ficam"} de fora.`
					: "Tudo preenchido. Continue para revisar.",
		};
	} else {
		message = { tone: "ok", icon: CircleCheck, text: "Tudo certo. Confira e registre." };
	}

	const isReview = stage === "review";
	const allLoss =
		lines.length > 0 &&
		lines.every((line) => {
			const resolved = resolvedByKey.get(line.key);
			return !resolved || resolved.ignored || resolved.natureza === "PERDA";
		});
	const SubmitIcon = allLoss ? Trash2 : outflow ? ArrowUpFromLine : ArrowDownToLine;
	const primaryDisabled = isReview ? !quantitiesReady || isSubmitting : stage === "items" ? lines.length === 0 : !quantitiesReady;

	return (
		<StagedFlowActionBar message={message} onBack={stage !== "items" ? back : undefined} backDisabled={isSubmitting}>
			<Button
				type="button"
				variant={isReview && allLoss ? "destructive" : "brand"}
				className="h-14 min-w-[200px] flex-1 gap-2 rounded-full px-6 text-base font-bold sm:flex-none"
				disabled={primaryDisabled}
				onClick={() => (isReview ? submit() : next())}
			>
				{isReview ? (
					isSubmitting ? (
						<Loader2 className="h-[18px] w-[18px] animate-spin" />
					) : (
						<SubmitIcon className="h-[18px] w-[18px]" />
					)
				) : (
					<ArrowRight className="h-[18px] w-[18px]" />
				)}
				{isReview ? (allLoss ? "REGISTRAR PERDA" : outflow ? "REGISTRAR SAÍDA" : "REGISTRAR ENTRADA") : "CONTINUAR"}
			</Button>
		</StagedFlowActionBar>
	);
}
