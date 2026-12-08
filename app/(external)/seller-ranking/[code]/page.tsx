import { CompetitionBoard, type TCompetitionBoardData } from "@/components/SellerCompetitions/CompetitionBoard";
import { darkenUntilReadableWithWhite } from "@/lib/organizations/colors";
import { loadCompetitionBoard } from "@/lib/seller-competitions/board";
import { resolveSellerRankingLinkCode } from "@/lib/seller-competitions/seller-link";
import { db } from "@/services/drizzle";
import type { Metadata } from "next";
import Image from "next/image";
import type { ReactNode } from "react";
import { SellerRankingPeriodNavigation } from "./period-navigation";

// Ranking ao vivo: nada aqui pode ser servido de cache.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
	title: "Ranking da competição",
	robots: { index: false, follow: false },
};

/** Cabeçalho na cor da loja, escurecida até o texto branco passar 4.5:1 (a cor vem do banco sem garantia de contraste). */
function Shell({
	organizationName,
	logoUrl,
	primaryColor,
	children,
}: {
	organizationName: string | null;
	logoUrl: string | null;
	primaryColor?: string | null;
	children: ReactNode;
}) {
	const background = primaryColor ? darkenUntilReadableWithWhite(primaryColor) : null;
	return (
		<main className="min-h-screen w-full bg-background pb-10">
			<header className="w-full bg-primary px-4 pt-6 pb-10 text-white" style={background ? { backgroundColor: background } : undefined}>
				<div className="mx-auto flex w-full max-w-3xl items-center gap-3">
					{logoUrl ? (
						<div className="relative size-11 shrink-0 overflow-hidden rounded-xl bg-background">
							<Image src={logoUrl} alt={organizationName ?? ""} fill className="object-cover" sizes="44px" />
						</div>
					) : null}
					<div className="flex min-w-0 flex-col">
						<span className="truncate text-base font-black">{organizationName ?? "RecompraCRM"}</span>
						<span className="text-xs opacity-80">Competição de vendedores</span>
					</div>
				</div>
			</header>
			<div className="mx-auto -mt-6 w-full max-w-3xl px-3">{children}</div>
		</main>
	);
}

function Unavailable({ message }: { message: string }) {
	return (
		<Shell organizationName={null} logoUrl={null}>
			<div className="rounded-xl border border-border bg-card px-4 py-8 text-center">
				<p className="text-sm text-muted-foreground">{message}</p>
			</div>
		</Shell>
	);
}

/**
 * A página do botão "Ver ranking" da mensagem do WhatsApp. O código do link é a credencial: ele
 * diz qual vendedor está vendo, e o placar sai com o anonimato da competição aplicado para ele. O
 * acesso é contado no redirecionamento (`/redirects?link=`), não aqui.
 */
export default async function SellerRankingPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ periodo?: string }> }) {
	const [{ code }, { periodo }] = await Promise.all([params, searchParams]);
	const link = await resolveSellerRankingLinkCode(code);
	if (!link) return <Unavailable message="Este link não é válido ou não está mais disponível." />;

	const [seller, competition, organization] = await Promise.all([
		db.query.sellers.findFirst({
			where: (fields, { and, eq }) => and(eq(fields.id, link.vendedorId), eq(fields.organizacaoId, link.organizacaoId)),
			columns: { id: true, ativo: true },
		}),
		db.query.sellerCompetitions.findFirst({
			where: (fields, { and, eq }) => and(eq(fields.id, link.competicaoId), eq(fields.organizacaoId, link.organizacaoId)),
		}),
		db.query.organizations.findFirst({
			where: (fields, { eq }) => eq(fields.id, link.organizacaoId),
			columns: { nome: true, logoUrl: true, corPrimaria: true },
		}),
	]);
	// Vendedor desligado perde a visão da equipe, mesmo com o link antigo no celular.
	if (!seller?.ativo || !organization) return <Unavailable message="Este link não está mais disponível." />;
	if (!competition?.dataPublicacao || competition.dataCancelamento) return <Unavailable message="Esta competição não está mais disponível." />;

	const viewer = { tipo: "VENDEDOR" as const, vendedorId: seller.id };
	const board = await loadCompetitionBoard({ competition, periodId: periodo ?? null, viewer }).catch(() =>
		loadCompetitionBoard({ competition, periodId: null, viewer }),
	);
	// Mesmo formato que o app recebe da rota: datas viram texto.
	const data = JSON.parse(JSON.stringify({ ...board, visao: viewer.tipo })) as TCompetitionBoardData;

	return (
		<Shell organizationName={organization.nome} logoUrl={organization.logoUrl} primaryColor={organization.corPrimaria}>
			<SellerRankingPeriodNavigation code={code} board={data} />
		</Shell>
	);
}
