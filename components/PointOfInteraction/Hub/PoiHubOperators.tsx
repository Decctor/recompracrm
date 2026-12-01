"use client";

import type { TGetPoiHubSummaryOutput } from "@/app/api/point-of-interaction/hub/summary/route";
import EditSeller from "@/components/Modals/Sellers/EditSeller";
import NewSeller from "@/components/Modals/Sellers/NewSeller";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { formatNameAsInitials } from "@/lib/formatting";
import { appRoutes } from "@/lib/navigation/routes";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Pencil, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

type TPoiHubSellers = NonNullable<TGetPoiHubSummaryOutput["data"]["vendedores"]>;

/**
 * Quem opera o balcão e o que cada um registrou hoje. Editar e criar abrem os mesmos modais da página
 * de vendedores, aqui mesmo — só para quem pode editar usuários (a regra de `PUT /api/sellers`).
 */
export function PoiHubOperators({
	sellers,
	canEdit,
	user,
	summaryQueryKey,
}: {
	sellers: TPoiHubSellers;
	canEdit: boolean;
	user: TAuthUserSession["user"];
	summaryQueryKey: unknown[];
}) {
	const queryClient = useQueryClient();
	const [editingSellerId, setEditingSellerId] = useState<string | null>(null);
	const [creating, setCreating] = useState(false);
	const callbacks = { onSuccess: () => queryClient.invalidateQueries({ queryKey: summaryQueryKey }) };

	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon>
					<Users />
				</Section.Icon>
				<Section.Title>Operadores</Section.Title>
				<Section.Count>{sellers.ativos} {sellers.ativos === 1 ? "ativo" : "ativos"}</Section.Count>
				<Section.Actions>
					<Button variant="ghost" size="sm" asChild>
						<Link href={appRoutes.management.sellers()}>
							GERENCIAR VENDEDORES
							<ChevronRight className="h-3.5 w-3.5" />
						</Link>
					</Button>
				</Section.Actions>
			</Section.Header>
			<Section.Body>
				{sellers.lista.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum vendedor cadastrado.</p> : null}
				<div className="grid grid-cols-1 gap-2 sm:grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
					{sellers.lista.map((seller) => (
						<div key={seller.id} className="flex items-center gap-2.5 rounded-lg border border-border py-2 pr-1.5 pl-2.5">
							{seller.avatarUrl ? (
								<img src={seller.avatarUrl} alt="" className={cn("h-8 w-8 min-w-8 rounded-full object-cover", !seller.ativo && "opacity-50 grayscale")} />
							) : (
								<span
									className={cn(
										"flex h-8 w-8 min-w-8 items-center justify-center rounded-full text-[0.7rem] font-bold",
										seller.ativo ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
									)}
									aria-hidden="true"
								>
									{formatNameAsInitials(seller.nome)}
								</span>
							)}
							<span className="flex min-w-0 flex-1 flex-col">
								<span className="truncate text-xs font-bold">{seller.nome}</span>
								<span className="truncate text-[0.7rem] text-muted-foreground">
									{seller.ativo
										? seller.transacoesHoje > 0
											? `${seller.transacoesHoje} ${seller.transacoesHoje === 1 ? "transação" : "transações"} hoje`
											: "nenhuma transação hoje"
										: "inativo"}
								</span>
							</span>
							{canEdit ? (
								<Button variant="ghost" size="icon-sm" aria-label={`Editar ${seller.nome}`} onClick={() => setEditingSellerId(seller.id)}>
									<Pencil className="h-3.5 w-3.5" />
								</Button>
							) : (
								<Button variant="ghost" size="icon-sm" aria-label={`Ver ${seller.nome}`} asChild>
									<Link href={appRoutes.management.seller(seller.id)}>
										<ChevronRight className="h-4 w-4" />
									</Link>
								</Button>
							)}
						</div>
					))}
					{canEdit ? (
						<button
							type="button"
							onClick={() => setCreating(true)}
							className="flex min-h-12 items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-xs font-semibold text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
						>
							<Plus className="h-3.5 w-3.5" />
							NOVO OPERADOR
						</button>
					) : null}
				</div>
			</Section.Body>
			{editingSellerId ? <EditSeller sellerId={editingSellerId} user={user} callbacks={callbacks} closeModal={() => setEditingSellerId(null)} /> : null}
			{creating ? <NewSeller user={user} callbacks={callbacks} closeModal={() => setCreating(false)} /> : null}
		</Section.Root>
	);
}
