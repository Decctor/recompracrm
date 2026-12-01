import { BrandLogo } from "@/components/Brand/BrandLogo";
import { OrgColorsProvider } from "@/components/Providers/OrgColorsProvider";
import { derivePoiTheme, getPoiThemeStyle } from "@/lib/point-of-interaction/theme";
import { db } from "@/services/drizzle";
import { LinkIcon } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";

export const metadata: Metadata = {
	title: "Link indisponível",
	robots: { index: false, follow: false },
};

/**
 * Destino de todo link que não resolve (código desconhecido, vencido, revogado ou com destino que
 * deixou de existir). Com `org`, a página veste a marca da loja: quem chega aqui veio de um QR ou
 * de uma mensagem dela, e uma tela genérica pareceria golpe.
 */
export default async function LinkUnavailablePage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
	const { org: orgId } = await searchParams;
	const org = orgId
		? await db.query.organizations.findFirst({
				where: (fields, { eq }) => eq(fields.id, orgId),
				columns: { nome: true, logoUrl: true, corPrimaria: true, corPrimariaForeground: true, corSecundaria: true, corSecundariaForeground: true },
			})
		: null;

	const content = (
		<main className="min-h-dvh w-full bg-[var(--poi-tint,var(--background))] flex flex-col items-center justify-center gap-8 px-4 py-10">
			<section className="w-full max-w-sm flex flex-col items-center text-center gap-4 rounded-2xl border border-border bg-card px-6 py-8 shadow-sm">
				{org?.logoUrl ? (
					<div className="relative size-16 overflow-hidden rounded-2xl bg-white ring-1 ring-border">
						<Image src={org.logoUrl} alt={org.nome} fill sizes="64px" className="object-contain p-1.5" />
					</div>
				) : (
					<span className="flex size-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
						<LinkIcon className="size-6" aria-hidden="true" />
					</span>
				)}
				<div className="flex flex-col gap-2">
					<h1 className="text-xl font-extrabold tracking-tight text-foreground text-balance">Este link não está mais disponível</h1>
					<p className="text-sm leading-relaxed text-muted-foreground text-pretty">
						{org
							? `Ele pode ter vencido ou sido substituído. Peça um novo na ${org.nome} ou identifique-se no próximo atendimento.`
							: "Ele pode ter vencido ou sido substituído. Peça um novo a quem enviou."}
					</p>
				</div>
			</section>
			<div className="relative h-8 w-32 opacity-80">
				<BrandLogo lockup="horizontal" tone="blue" alt="RecompraCRM" fill className="object-contain" />
			</div>
		</main>
	);

	if (!org) return content;
	return (
		<OrgColorsProvider
			corPrimaria={org.corPrimaria}
			corPrimariaForeground={org.corPrimariaForeground}
			corSecundaria={org.corSecundaria}
			corSecundariaForeground={org.corSecundariaForeground}
		>
			<div className="contents" style={getPoiThemeStyle(derivePoiTheme(org))}>
				{content}
			</div>
		</OrgColorsProvider>
	);
}
