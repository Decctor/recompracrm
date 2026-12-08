import type { TCompetitionBoardData } from "@/components/SellerCompetitions/CompetitionBoard";
import { darkenUntilReadableWithWhite } from "@/lib/organizations/colors";
import { loadCompetitionBoard } from "@/lib/seller-competitions/board";
import { sellerRankingAccessCookieName, verifySellerRankingAccessToken } from "@/lib/seller-competitions/ranking-access";
import { getSellerRankingAccessKey } from "@/lib/seller-competitions/ranking-access-key";
import { loadSellerRankingAccessContext } from "@/lib/seller-competitions/seller-link";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Image from "next/image";
import type { ReactNode } from "react";
import { SellerRankingPeriodNavigation } from "./period-navigation";
import { SellerRankingUnlockForm } from "./unlock-form";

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
 * A página do botão "Ver ranking" da mensagem do WhatsApp. O código do link diz qual vendedor está
 * vendo; a senha de operador, pedida uma vez por aparelho, prova que é ele (`ranking-access.ts`).
 * O placar sai com o anonimato da competição aplicado para ele. O acesso é contado no
 * redirecionamento (`/redirects?link=`), não aqui.
 */
export default async function SellerRankingPage({ params, searchParams }: { params: Promise<{ code: string }>; searchParams: Promise<{ periodo?: string }> }) {
	const [{ code }, { periodo }] = await Promise.all([params, searchParams]);
	const now = new Date();
	const context = await loadSellerRankingAccessContext({ code, now });
	if (!context.ok) return <Unavailable message={context.message} />;
	const { link, seller, competition, organization } = context;

	const cookieStore = await cookies();
	const hasAccess = verifySellerRankingAccessToken({
		key: getSellerRankingAccessKey(),
		token: cookieStore.get(sellerRankingAccessCookieName(link.linkId))?.value,
		linkId: link.linkId,
		vendedorId: seller.id,
		senhaOperador: seller.senhaOperador,
		now,
	});
	if (!hasAccess)
		return (
			<Shell organizationName={organization.nome} logoUrl={organization.logoUrl} primaryColor={organization.corPrimaria}>
				<SellerRankingUnlockForm code={code} />
			</Shell>
		);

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
