import { TrackedAnchor, TrackedLink } from "@/app/_components/ledger/TrackedLink";
import { SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS, resolveOrganizationSubscriptionAccess } from "@/config";
import { db } from "@/services/drizzle";
import { ArrowRight } from "lucide-react";
import { unstable_cache } from "next/cache";
import Image from "next/image";
import { FeaturedStoreLogos } from "./FeaturedStoreLogos";
import { HERO_STRIP_ORDER, LANDING_INTEGRATIONS } from "./integrations-data";
import { SIGNUP_HREF } from "./links";
import { Container, PILL_BUTTON } from "./primitives";

const CHIP =
	"absolute -translate-y-1/2 whitespace-nowrap rounded-[10px] border border-[#dce6f3] bg-white px-[1.8cqw] py-[1.1cqw] text-[clamp(10px,2.25cqw,13px)] leading-tight font-semibold text-[#192f50] shadow-[0_7px_16px_-6px_rgba(26,61,122,0.22),0_2px_4px_rgba(26,61,122,0.04)]";
const ARC_LABEL =
	"absolute left-1/2 -translate-x-1/2 -translate-y-1/2 text-[clamp(10px,2.3cqw,13px)] font-bold tracking-[0.1em] text-[#24549c] uppercase";
const PURCHASE_CHIP = `${CHIP} top-[42%] @max-[405px]:top-[42.5%] @max-[405px]:w-[28%] @max-[405px]:text-center @max-[405px]:whitespace-normal`;

const stripIntegrations = HERO_STRIP_ORDER.map((slug) => LANDING_INTEGRATIONS.find((i) => i.slug === slug)).filter((i) => !!i);

// Curadoria da landing: uma nova conta nunca aparece automaticamente como referência pública.
const FEATURED_STORES = ["ampere-mais", "congelatte", "famoso-pao", "fran-farma", "belle-petit"];

const getFeaturedStores = unstable_cache(
	async () => {
		const stores = await db.query.organizations.findMany({
			columns: { slug: true, nome: true, logoUrl: true, ...SUBSCRIPTION_ACCESS_ORGANIZATION_COLUMNS },
			where: (org, { inArray }) => inArray(org.slug, FEATURED_STORES),
		});
		const publicStorage = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/`;
		return FEATURED_STORES.flatMap((slug) => {
			const store = stores.find((org) => org.slug === slug);
			if (!store?.logoUrl?.startsWith(publicStorage) || !resolveOrganizationSubscriptionAccess(store).active) return [];
			return [{ nome: store.nome, logoUrl: store.logoUrl }];
		}).slice(0, 5);
	},
	["landing-featured-stores", ...FEATURED_STORES],
	{ revalidate: 3600 },
);

async function FeaturedStores() {
	const stores = await getFeaturedStores().catch((error) => {
		console.error("Erro ao carregar as lojas em destaque na landing.", error);
		return [];
	});
	return <FeaturedStoreLogos stores={stores} />;
}

function HeroIllustration() {
	return (
		<div className="@container relative mx-auto aspect-[6/5] w-full max-w-[600px]">
			<Image src="/images/landing/hero-illustration.svg" alt="" fill preload unoptimized className="object-contain" />
			<span className={`${ARC_LABEL} top-[8%]`}>Fidelização</span>
			<span className={`${PURCHASE_CHIP} left-0`}>Compra registrada</span>
			<span className={`${PURCHASE_CHIP} right-0`}>
				<span className="text-[#7a5117] @max-[405px]:block">+ R$ 6,00</span> de cashback
			</span>
			<span className={`${ARC_LABEL} top-[92%]`}>Recuperação</span>
			<span className={`${CHIP} top-[80%] right-0 @max-[360px]:-right-2`}>Sumiu há 60 dias · mensagem enviada</span>
			<span className={`${CHIP} top-[80%] left-[16%] -translate-x-1/2`}>Voltou ao balcão</span>
		</div>
	);
}

export function LandingHero() {
	return (
		<section id="top" className="bg-white pt-[136px] pb-20 sm:pt-[168px] sm:pb-[104px]">
			<Container className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,460px),1fr))] items-center gap-14">
				<div className="max-w-[560px]">
					<h1 className="text-[44px] font-semibold leading-[1.02] tracking-[-0.04em] text-balance sm:text-[64px]">
						Fidelize quem compra. Recupere quem parou de comprar.
					</h1>
					<FeaturedStores />
					<p className="mt-6 text-[17px] leading-[1.55] text-pretty text-[#5b6a70] sm:text-[18px]">
						O RecompraCRM lê as vendas da sua loja e trabalha em duas frentes: um programa de cashback que dá motivo para o cliente voltar, e campanhas no
						WhatsApp da loja para quem sumiu. Use as duas ou comece só pela recuperação.
					</p>
					<div className="mt-8 flex flex-wrap gap-3">
						<TrackedLink
							href={SIGNUP_HREF}
							event="landing_cta_clicked"
							controlEvent="lead"
							properties={{ cta_id: "hero_testar_15_dias", location: "hero" }}
							className={`${PILL_BUTTON} bg-[#24549c] text-white hover:bg-[#1a3d7a]`}
						>
							Testar 15 dias grátis
							<ArrowRight className="h-4 w-4" aria-hidden />
						</TrackedLink>
						<TrackedAnchor
							href="#cashback"
							event="landing_cta_clicked"
							properties={{ cta_id: "hero_ver_como_funciona", location: "hero" }}
							className={`${PILL_BUTTON} border border-[#dfe4e6] bg-white text-[#0e1214] hover:bg-[#f7f8fa]`}
						>
							Ver como funciona
						</TrackedAnchor>
					</div>
					<p className="mt-4 text-[13px] text-[#687a80]">Sem cartão de crédito · Configuração em um dia · Suporte humano</p>
				</div>

				<HeroIllustration />
			</Container>

			<Container className="mt-16">
				<div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-t border-[#e3e8ea] pt-6">
					<p className="text-[13px] text-[#687a80]">Importa vendas de</p>
					<div className="flex flex-wrap items-center gap-x-9 gap-y-4">
						{stripIntegrations.map((integration) => (
							<Image
								key={integration.slug}
								src={integration.logo}
								alt={integration.name}
								className={`h-6 w-auto object-contain opacity-60 grayscale ${integration.stripMaxWidth}`}
								sizes="110px"
							/>
						))}
					</div>
				</div>
			</Container>
		</section>
	);
}
