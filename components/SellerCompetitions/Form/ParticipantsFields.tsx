"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatNameAsInitials } from "@/lib/formatting";
import { useSellersSimplified } from "@/lib/queries/sellers";
import { cn } from "@/lib/utils";
import type { TUseInternalSellerCompetitionState } from "@/state-hooks/use-internal-seller-competition-state";
import { Check, ListChecks, PhoneOff, Search, Users } from "lucide-react";
import { useState } from "react";
import { OptionCards } from "./OptionCards";

/** 10–13 dígitos: o mesmo critério do envio. */
export function hasDialablePhone(phone: string | null | undefined) {
	const digits = (phone ?? "").replace(/\D/g, "");
	return digits.length >= 10 && digits.length <= 13;
}

/** "1 participante está sem celular… Ele continua" / "3 participantes estão sem celular… Eles continuam". */
export function describeMissingPhones(count: number) {
	return count === 1
		? "1 participante está sem celular no cadastro e não vai receber o ranking no WhatsApp. Ele continua concorrendo e vê o ranking no app."
		: `${count} participantes estão sem celular no cadastro e não vão receber o ranking no WhatsApp. Eles continuam concorrendo e veem o ranking no app.`;
}

type ParticipantsFieldsProps = {
	competition: TUseInternalSellerCompetitionState["state"]["competition"];
	participantIds: TUseInternalSellerCompetitionState["state"]["participantIds"];
	updateCompetition: TUseInternalSellerCompetitionState["updateCompetition"];
	updateParticipantIds: TUseInternalSellerCompetitionState["updateParticipantIds"];
	editable?: boolean;
};

export function ParticipantsFields({ competition, participantIds, updateCompetition, updateParticipantIds, editable = true }: ParticipantsFieldsProps) {
	const { data: sellers, isLoading } = useSellersSimplified();
	const [search, setSearch] = useState("");
	const allActive = competition.escopoParticipantes === "TODOS_ATIVOS";
	const roster = sellers ?? [];
	const participants = roster.filter((seller) => allActive || participantIds.includes(seller.id));
	const withoutPhone = participants.filter((seller) => !hasDialablePhone(seller.telefone)).length;
	const normalizedSearch = search.trim().toLowerCase();
	const visible = normalizedSearch ? roster.filter((seller) => seller.nome.toLowerCase().includes(normalizedSearch)) : roster;

	const toggle = (sellerId: string) =>
		updateParticipantIds(participantIds.includes(sellerId) ? participantIds.filter((id) => id !== sellerId) : [...participantIds, sellerId]);

	return (
		<div className="flex w-full flex-col gap-4">
			<OptionCards
				value={competition.escopoParticipantes}
				disabled={!editable}
				options={[
					{
						value: "TODOS_ATIVOS",
						label: "Todos os vendedores ativos",
						description: `${roster.length > 0 ? `${roster.length} hoje. ` : ""}Quem for cadastrado depois entra sozinho.`,
						icon: Users,
						tone: "primary",
					},
					{ value: "SELECIONADOS", label: "Escolher quem participa", description: "Só os vendedores marcados na lista.", icon: ListChecks, tone: "info" },
				]}
				onChange={(value) => updateCompetition({ escopoParticipantes: value })}
			/>

			{!allActive ? (
				<div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3 shadow-2xs">
					<div className="flex flex-wrap items-center gap-2">
						<div className="relative min-w-48 flex-1">
							<Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
							<Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar vendedor" className="h-9 rounded-md pl-9" />
						</div>
						<span className="text-xs font-medium text-muted-foreground tabular-nums">
							{participantIds.length} de {roster.length} {participantIds.length === 1 ? "marcado" : "marcados"}
						</span>
						{editable ? (
							<>
								<Button type="button" variant="ghost" size="xs" onClick={() => updateParticipantIds(roster.map((seller) => seller.id))}>
									MARCAR TODOS
								</Button>
								<Button type="button" variant="ghost" size="xs" onClick={() => updateParticipantIds([])}>
									LIMPAR
								</Button>
							</>
						) : null}
					</div>
					{isLoading ? <p className="py-4 text-center text-xs text-muted-foreground">Carregando vendedores...</p> : null}
					<div className="grid max-h-80 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
						{visible.map((seller) => {
							const selected = participantIds.includes(seller.id);
							const noPhone = !hasDialablePhone(seller.telefone);
							return (
								<button
									key={seller.id}
									type="button"
									role="checkbox"
									aria-checked={selected}
									disabled={!editable}
									onClick={() => toggle(seller.id)}
									className={cn(
										"flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed",
										selected ? "border-primary/50 bg-primary/[0.06]" : "border-transparent hover:bg-muted/50",
									)}
								>
									<Avatar className="size-8">
										<AvatarImage src={seller.avatarUrl ?? undefined} alt={seller.nome} />
										<AvatarFallback className="text-[0.65rem]">{formatNameAsInitials(seller.nome)}</AvatarFallback>
									</Avatar>
									<span className="flex min-w-0 flex-1 flex-col">
										<span className="truncate text-sm font-medium">{seller.nome}</span>
										{noPhone ? (
											<span className="flex items-center gap-1 text-[0.7rem] text-warning-surface-foreground">
												<PhoneOff className="size-3" aria-hidden />
												Sem celular: não recebe no WhatsApp
											</span>
										) : null}
									</span>
									<span
										className={cn(
											"flex size-5 shrink-0 items-center justify-center rounded-md border",
											selected ? "border-primary bg-primary text-primary-foreground" : "border-border",
										)}
									>
										{selected ? <Check className="size-3" aria-hidden /> : null}
									</span>
								</button>
							);
						})}
						{!isLoading && visible.length === 0 ? (
							<p className="col-span-full py-4 text-center text-xs text-muted-foreground">Nenhum vendedor encontrado.</p>
						) : null}
					</div>
				</div>
			) : null}

			{sellers && withoutPhone > 0 ? (
				<div className="flex items-start gap-2 rounded-lg border border-warning/35 bg-warning-surface px-3 py-2 text-xs text-warning-surface-foreground">
					<PhoneOff className="mt-px size-3.5 shrink-0" aria-hidden />
					<span>{describeMissingPhones(withoutPhone)}</span>
				</div>
			) : null}
		</div>
	);
}
