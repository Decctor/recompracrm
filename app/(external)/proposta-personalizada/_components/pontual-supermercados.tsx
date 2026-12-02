// Proposta comercial de uso único — Pontual Supermercados (5 lojas em Ituiutaba).
// Clube próprio (cadastro + cashback + campanhas de WhatsApp) sobre a plataforma RecompraCRM,
// com implementação e treinamento presencial, e o add-on de gestão de crescimento.
// Renderizada dentro do shell de impressão em ../page.tsx (A4). Não faz parte do produto.

import { BrandLogo } from "@/components/Brand/BrandLogo";
import { ARTHUR_WHATSAPP_NUMBER, LUCAS_WHATSAPP_NUMBER } from "@/config/internal-coms";
import {
	AlarmClock,
	ArrowRight,
	BadgeCheck,
	BarChart3,
	CalendarCheck,
	Check,
	ClipboardList,
	Gift,
	GraduationCap,
	HeartHandshake,
	LayoutDashboard,
	type LucideIcon,
	Megaphone,
	MessageCircleMore,
	Plug,
	QrCode,
	RefreshCw,
	ShieldCheck,
	Sparkles,
	Star,
	Store,
	Ticket,
	TrendingDown,
	Trophy,
	Users,
	Wallet,
} from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";
import { FaWhatsapp } from "react-icons/fa6";
import { Sheet, SheetFooter } from "./_shared";

/* -------------------------------------------------------------------------- */
/*  Paleta Pontual Supermercados (extraída do selo da marca)                    */
/* -------------------------------------------------------------------------- */

const BRAND = {
	red: "#A20202",
	redDeep: "#6B0101",
	lime: "#9DC543",
	// Verde da borda do selo — legível como texto sobre fundos claros
	green: "#006633",
	greenDeep: "#003D1F",
	cream: "#F9F0BD",
	ink: "#171717",
	border: "#E5E5E5",
	surface: "#F5F5F5",
} as const;

function hexToRgba(hex: string, alpha: number) {
	const h = hex.replace("#", "");
	const r = parseInt(h.slice(0, 2), 16);
	const g = parseInt(h.slice(2, 4), 16);
	const b = parseInt(h.slice(4, 6), 16);
	return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const heroGradient = {
	backgroundImage: `linear-gradient(135deg, ${BRAND.red} 0%, ${BRAND.redDeep} 100%)`,
};

const LOGO_SRC = "/logo-pontual-supermercados.png";
const TRAINING_PHOTO_SRC = "/proposta-treinamento-fran-farma.jpg";

/* -------------------------------------------------------------------------- */
/*  Dados da proposta                                                          */
/* -------------------------------------------------------------------------- */

const UNITS = 5;
const IMPLEMENTATION_FEE = 10000;
const PLATFORM_PRICE_PER_UNIT = 499.9;
const GROWTH_ADDON_PRICE_PER_UNIT = 399.9;
const TOTAL_PAGES = 10;

// Centavos sempre, exceto quando pedido (valores redondos de destaque, como a implementação).
function formatBRL(value: number, { cents = true }: { cents?: boolean } = {}) {
	const digits = cents ? 2 : 0;
	return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function pageIndex(n: number) {
	return `${String(n).padStart(2, "0")} / ${String(TOTAL_PAGES).padStart(2, "0")}`;
}

const STORES = ["Canaã II", "Natal", "Junqueira", "Ipiranga", "Platina"];

const SUPPORT_CONTACTS = [
	{ name: "Lucas Fernandes", phone: "34 99662-6855", whatsapp: LUCAS_WHATSAPP_NUMBER },
	{ name: "Arthur Carvalho", phone: "34 99948-0791", whatsapp: ARTHUR_WHATSAPP_NUMBER },
] as const;

const WHATSAPP_MESSAGE = "Olá! Quero conversar sobre a proposta do Pontual Supermercados.";

const SOLUTION_CARDS = [
	{
		icon: ClipboardList,
		title: "Cadastro no caixa",
		body: "Nome, WhatsApp e CPF na hora de pagar — ou pelo QR Code no encarte. Sem app, sem cartãozinho, sem travar a fila.",
	},
	{
		icon: Gift,
		title: "Cashback que traz de volta",
		body: "Parte de cada compra vira saldo com validade no CPF, usado na próxima visita. Um motivo concreto para voltar ao Pontual.",
	},
	{
		icon: MessageCircleMore,
		title: "WhatsApp na hora certa",
		body: "Aniversário, saldo a expirar, cliente sumido: mensagens automáticas pela API Oficial, com um motivo real para voltar.",
	},
];

const PROFILE_FIELDS = ["Nome completo", "Telefone / WhatsApp", "CPF", "Data de nascimento", "Gênero", "Consentimento LGPD"];

const DELIVERABLES = [
	{
		icon: Sparkles,
		title: "Clube com a cara do Pontual",
		body: "Percentual de cashback, validade e regras de resgate definidos junto com vocês.",
	},
	{
		icon: Plug,
		title: "Vendas das 5 lojas conectadas",
		body: "Integração com o PDV e importação do histórico, para a base já nascer segmentada.",
	},
	{
		icon: MessageCircleMore,
		title: "Campanhas automáticas",
		body: "Boas-vindas, aniversário, inatividade e cashback expirando rodando sozinhas, todos os dias.",
	},
	{
		icon: LayoutDashboard,
		title: "Painel de gestão",
		body: "Base de clientes, cashback emitido e resgatado, e faturamento atribuído a cada campanha.",
	},
	{
		icon: GraduationCap,
		title: "Treinamento presencial",
		body: "Operadores de caixa, fiscais e gerentes das 5 lojas preparados para cadastrar sem travar a fila.",
	},
	{
		icon: ShieldCheck,
		title: "LGPD by design",
		body: "Consentimento no cadastro, opt-out em toda mensagem e boas práticas de dados desde o primeiro dia.",
	},
];

/* -------------------------------------------------------------------------- */
/*  Proposta — Pontual Supermercados                                           */
/* -------------------------------------------------------------------------- */

export function PontualSupermercadosProposal() {
	return (
		<>
			<CoverSheet />
			<OpportunitySheet />
			<SolutionSheet />
			<RegistrationSheet />
			<CashbackSheet />
			<ReactivationSheet />
			<PointsSheet />
			<ImplementationSheet />
			<GrowthManagerSheet />
			<InvestmentSheet />
		</>
	);
}

/* -------------------------------------------------------------------------- */
/*  Primitivos locais                                                          */
/* -------------------------------------------------------------------------- */

function Eyebrow({ children, tone = "red" }: { children: ReactNode; tone?: "red" | "green" | "white" }) {
	const color = tone === "green" ? BRAND.green : tone === "white" ? "rgba(255,255,255,0.75)" : BRAND.red;
	return (
		<span className="text-[0.68rem] font-extrabold uppercase tracking-[0.28em]" style={{ color }}>
			{children}
		</span>
	);
}

function SectionLabel({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
	return (
		<div className="mb-3 flex items-center gap-2.5">
			<div className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ backgroundColor: hexToRgba(BRAND.red, 0.1), color: BRAND.red }}>
				<Icon className="h-[18px] w-[18px]" />
			</div>
			<h2 className="text-lg font-black uppercase leading-none tracking-tight text-neutral-900">{text}</h2>
		</div>
	);
}

/* Cabeçalho das folhas de pilar */
function PillarHeader({ eyebrow, icon: Icon, title, lead }: { eyebrow: string; icon: LucideIcon; title: string; lead: string }) {
	return (
		<div className="flex items-start gap-5">
			<div
				className="flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-2xl text-white shadow-lg"
				style={{ backgroundColor: BRAND.red, boxShadow: `0 12px 28px -10px ${hexToRgba(BRAND.red, 0.5)}` }}
			>
				<Icon className="h-8 w-8" />
			</div>
			<div className="min-w-0">
				<Eyebrow tone="green">{eyebrow}</Eyebrow>
				<h2 className="mt-1 text-[2.4rem] font-black leading-none tracking-tight">{title}</h2>
				<p className="mt-2.5 max-w-xl text-[0.98rem] leading-relaxed text-neutral-600">{lead}</p>
			</div>
		</div>
	);
}

function BenefitRow({ children }: { children: ReactNode }) {
	return (
		<li className="flex items-start gap-2.5">
			<span
				className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full"
				style={{ backgroundColor: hexToRgba(BRAND.green, 0.1), color: BRAND.green }}
			>
				<Check className="h-3 w-3" strokeWidth={3.5} />
			</span>
			<span className="text-[0.92rem] leading-snug text-neutral-700">{children}</span>
		</li>
	);
}

/* Faixa de fechamento — ancora o pé de cada pilar com o resultado prático. */
function TakeawayStrip({ children }: { children: ReactNode }) {
	return (
		<div className="mt-8 flex items-center gap-3.5 rounded-2xl px-6 py-4" style={{ backgroundColor: hexToRgba(BRAND.red, 0.05) }}>
			<span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: BRAND.red }}>
				<ArrowRight className="h-5 w-5" />
			</span>
			<p className="text-[0.98rem] leading-snug text-neutral-700">
				<strong className="font-black text-neutral-900">O resultado:</strong> {children}
			</p>
		</div>
	);
}

function SubHeading({ children }: { children: ReactNode }) {
	return <h3 className="mb-3 text-sm font-black uppercase tracking-wide text-neutral-900">{children}</h3>;
}

function MockCaption({ children }: { children: ReactNode }) {
	return <span className="text-[0.7rem] font-semibold uppercase tracking-[0.18em] text-neutral-500">{children}</span>;
}

/* Bloco de destaque tracejado (verde-limão) */
function DashedNote({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
	return (
		<div
			className="rounded-2xl border border-dashed p-5"
			style={{ borderColor: hexToRgba(BRAND.lime, 0.9), backgroundColor: hexToRgba(BRAND.lime, 0.1) }}
		>
			<div className="mb-1.5 flex items-center gap-2">
				<Icon className="h-4 w-4" style={{ color: BRAND.green }} />
				<span className="text-[0.7rem] font-black uppercase tracking-wider" style={{ color: BRAND.green }}>
					{title}
				</span>
			</div>
			<p className="text-[0.92rem] leading-relaxed text-neutral-700">{children}</p>
		</div>
	);
}

/* Moldura de dispositivo — usada nos mockups de tablet e WhatsApp */
function DeviceFrame({ children, className = "" }: { children: ReactNode; className?: string }) {
	return (
		<div
			className={`w-full rounded-[26px] p-3 shadow-2xl ${className}`}
			style={{ backgroundColor: "#0f172a", boxShadow: "0 30px 60px -25px rgba(15,23,42,0.6)" }}
		>
			{children}
		</div>
	);
}

/* Selo do Pontual (PNG circular com fundo transparente) */
function PontualSeal({ size }: { size: number }) {
	return (
		<Image
			src={LOGO_SRC}
			alt="Pontual Supermercados"
			width={size}
			height={size}
			className="flex-shrink-0 object-contain"
			style={{ width: size, height: size }}
		/>
	);
}

/* Barra de cabeçalho com a marca do Pontual, usada nos mockups */
function MockBrandBar({ subtitle, right }: { subtitle: string; right?: ReactNode }) {
	return (
		<div className="flex items-center justify-between gap-3 px-5 py-3.5 text-white" style={heroGradient}>
			<div className="flex items-center gap-2.5">
				<PontualSeal size={34} />
				<div className="flex flex-col leading-none">
					<span className="text-[0.82rem] font-extrabold">Pontual Supermercados</span>
					<span className="mt-0.5 text-[0.6rem] font-medium text-white/70">{subtitle}</span>
				</div>
			</div>
			{right}
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/*  1 · Capa                                                                   */
/* -------------------------------------------------------------------------- */

function CoverSheet() {
	return (
		<Sheet className="text-white">
			<div className="relative flex h-full flex-1 flex-col justify-between px-14 py-16" style={{ backgroundColor: BRAND.red }}>
				{/* textura de pontos */}
				<div
					className="pointer-events-none absolute inset-0 opacity-[0.1]"
					style={{ backgroundImage: "radial-gradient(circle, #fff 1.2px, transparent 1.2px)", backgroundSize: "22px 22px" }}
				/>
				{/* brilhos */}
				<div
					className="pointer-events-none absolute -right-40 -top-40 h-[560px] w-[560px] rounded-full opacity-30"
					style={{ background: `radial-gradient(circle, ${BRAND.lime} 0%, transparent 62%)` }}
				/>
				<div
					className="pointer-events-none absolute -bottom-56 -left-36 h-[520px] w-[520px] rounded-full opacity-70"
					style={{ background: `radial-gradient(circle, ${BRAND.redDeep} 0%, transparent 62%)` }}
				/>
				{/* faixa verde à direita, como o anel do selo */}
				<div className="pointer-events-none absolute right-0 top-0 h-full w-2.5" style={{ backgroundColor: BRAND.lime }} />

				{/* topo */}
				<div className="relative z-10 flex items-center justify-between">
					<div className="relative h-14 w-40">
						<BrandLogo lockup="stacked" tone="white" alt="RecompraCRM" fill className="object-contain object-left" />
					</div>
					<div className="flex flex-col items-end gap-1">
						<span className="rounded-full bg-white/10 px-4 py-1.5 text-[0.65rem] font-extrabold uppercase tracking-[0.22em] ring-1 ring-white/20">
							Proposta comercial
						</span>
						<span className="text-[0.68rem] font-semibold tracking-wide text-white/60">Dezembro de 2026 · válida por 15 dias</span>
					</div>
				</div>

				{/* centro */}
				<div className="relative z-10 max-w-2xl">
					<Eyebrow tone="white">Preparada com exclusividade para</Eyebrow>
					<div className="mt-5 flex items-center gap-5">
						<div className="rounded-full drop-shadow-xl">
							<PontualSeal size={104} />
						</div>
						<h1 className="text-[3.5rem] font-black leading-[0.9] tracking-tight">
							PONTUAL
							<br />
							<span className="text-[2.55rem]" style={{ color: BRAND.cream }}>
								SUPERMERCADOS
							</span>
						</h1>
					</div>
					<div className="mt-6">
						<span
							className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-extrabold uppercase tracking-wide"
							style={{ backgroundColor: BRAND.lime, color: BRAND.greenDeep }}
						>
							<Gift className="h-4 w-4" /> Clube próprio · cashback no CPF + WhatsApp
						</span>
					</div>
					<p className="mt-8 max-w-xl text-lg font-medium leading-relaxed text-white/85">
						37 anos pertinho do cliente de Ituiutaba. Agora, um clube próprio para transformar cada passagem pelo caixa em relacionamento —{" "}
						<strong className="font-extrabold text-white">fidelizar</strong> quem já compra, <strong className="font-extrabold text-white">reativar</strong>{" "}
						quem sumiu e <strong className="font-extrabold text-white">medir em reais</strong> o retorno de cada campanha, nas cinco lojas.
					</p>
				</div>

				{/* rodapé */}
				<div className="relative z-10 flex items-end justify-between">
					<div className="flex flex-col gap-1">
						<span className="text-[0.7rem] font-bold uppercase tracking-[0.25em] text-white/50">O que está nesta proposta</span>
						<div className="flex flex-wrap items-center gap-1.5 text-[0.82rem] font-extrabold">
							{["Cadastro", "Cashback", "Reativação", "Sorteios", "Treinamento", "Gestão"].map((item, i) => (
								<span key={item} className="flex items-center gap-1.5">
									{i > 0 ? <span className="text-white/40">·</span> : null}
									<span className="rounded-md bg-white/10 px-2.5 py-1.5">{item}</span>
								</span>
							))}
						</div>
					</div>
					<span className="text-[0.7rem] font-semibold tabular-nums text-white/40">recompracrm.com.br</span>
				</div>
			</div>
		</Sheet>
	);
}

/* -------------------------------------------------------------------------- */
/*  2 · A oportunidade                                                         */
/* -------------------------------------------------------------------------- */

const OPPORTUNITY_STATS = [
	{ value: "Semanal", label: "é o ritmo da compra de supermercado — a mais recorrente de todo o varejo", icon: RefreshCw },
	{ value: "5–7×", label: "mais caro conquistar um cliente novo do que fazer um antigo voltar", icon: TrendingDown },
	{
		value: "37,6 mil",
		label: "seguidores no Instagram — audiência que o algoritmo entrega a poucos. No WhatsApp, a mensagem chega a cada um",
		icon: Users,
	},
];

function OpportunitySheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col px-14 pt-16">
				<Eyebrow>O ponto de partida</Eyebrow>
				<h2 className="mt-4 max-w-3xl text-[2.9rem] font-black leading-[1.02] tracking-tight text-balance">
					O cliente já volta toda semana.
					<br />
					<span style={{ color: BRAND.red }}>A questão é o que o faz escolher o Pontual.</span>
				</h2>
				<p className="mt-5 max-w-2xl text-[1.05rem] leading-relaxed text-neutral-600">
					O Pontual conquistou Ituiutaba em 37 anos: cinco lojas, mais de 400 colaboradores e ações que a cidade espera, como o Dia P e o Natal Premiado.
					Mas frequência não é fidelidade — sem um saldo esperando por ele e sem uma mensagem no momento certo, a próxima compra vai para quem tiver a
					melhor oferta no dia. <strong className="font-bold text-neutral-900">O clube dá ao Pontual um motivo que é só dele.</strong>
				</p>

				<div className="mt-10 grid grid-cols-3 gap-5">
					{OPPORTUNITY_STATS.map((stat) => (
						<div key={stat.value} className="flex flex-col gap-3 rounded-2xl border border-neutral-200 bg-white p-6">
							<div
								className="flex h-11 w-11 items-center justify-center rounded-xl"
								style={{ backgroundColor: hexToRgba(BRAND.red, 0.1), color: BRAND.red }}
							>
								<stat.icon className="h-5 w-5" />
							</div>
							<span className="text-[2.1rem] font-black leading-none tracking-tight" style={{ color: BRAND.ink }}>
								{stat.value}
							</span>
							<span className="text-sm leading-snug text-neutral-500">{stat.label}</span>
						</div>
					))}
				</div>

				{/* A virada */}
				<div className="mt-11 overflow-hidden rounded-2xl" style={{ backgroundColor: BRAND.surface }}>
					<div className="grid grid-cols-[1.1fr_auto_1.1fr] items-stretch">
						<div className="flex flex-col justify-center gap-2 p-8">
							<span className="text-[0.7rem] font-extrabold uppercase tracking-[0.2em] text-neutral-500">Hoje</span>
							<p className="text-lg font-bold leading-snug text-neutral-500">
								A oferta é a mesma para todos e chega pelo encarte e pelas redes — a quem o algoritmo deixar ver.
							</p>
						</div>
						<div className="flex items-center justify-center px-2" style={{ backgroundColor: hexToRgba(BRAND.red, 0.05) }}>
							<div className="flex h-11 w-11 items-center justify-center rounded-full text-white" style={{ backgroundColor: BRAND.red }}>
								<ArrowRight className="h-5 w-5" />
							</div>
						</div>
						<div className="flex flex-col justify-center gap-2 p-8" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.16) }}>
							<span className="text-[0.7rem] font-extrabold uppercase tracking-[0.2em]" style={{ color: BRAND.green }}>
								Com o clube
							</span>
							<p className="text-lg font-extrabold leading-snug text-neutral-900">
								Cada compra vira saldo no CPF, e cada cliente recebe no WhatsApp o motivo certo para voltar — em piloto automático.
							</p>
						</div>
					</div>
				</div>

				<p className="mt-9 max-w-2xl text-[1.05rem] leading-relaxed text-neutral-600">
					As próximas páginas mostram como isso funciona na prática — telas do sistema, pilar a pilar, a implementação nas cinco lojas e o investimento.
				</p>
			</div>
			<SheetFooter index={pageIndex(2)} label="A oportunidade" />
		</Sheet>
	);
}

/* -------------------------------------------------------------------------- */
/*  3 · A solução e o escopo                                                   */
/* -------------------------------------------------------------------------- */

function SolutionSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col gap-6 px-14 py-12">
				{/* A solução */}
				<div>
					<SectionLabel icon={Sparkles} text="A solução — Clube Pontual" />
					<div className="grid grid-cols-3 gap-4">
						{SOLUTION_CARDS.map((card) => (
							<div key={card.title} className="flex flex-col gap-2.5 rounded-2xl border border-neutral-200 bg-white p-4">
								<div
									className="flex h-10 w-10 items-center justify-center rounded-xl"
									style={{ backgroundColor: hexToRgba(BRAND.red, 0.1), color: BRAND.red }}
								>
									<card.icon className="h-5 w-5" />
								</div>
								<h3 className="text-[0.8rem] font-black uppercase leading-tight tracking-tight text-neutral-900">{card.title}</h3>
								<p className="text-[0.75rem] leading-snug text-neutral-600">{card.body}</p>
							</div>
						))}
					</div>

					{/* Campos do cadastro */}
					<div className="mt-4 flex items-center gap-4 rounded-2xl border border-neutral-200 bg-white px-5 py-3.5">
						<span className="flex-shrink-0 text-[0.62rem] font-black uppercase leading-tight tracking-[0.18em] text-neutral-400">
							O que o
							<br />
							cadastro
							<br />
							captura
						</span>
						<div className="flex flex-wrap gap-1.5">
							{PROFILE_FIELDS.map((field) => (
								<span
									key={field}
									className="rounded-full px-2.5 py-1 text-[0.68rem] font-bold"
									style={{ backgroundColor: hexToRgba(BRAND.lime, 0.2), color: BRAND.green }}
								>
									{field}
								</span>
							))}
						</div>
					</div>
				</div>

				{/* Escopo */}
				<div>
					<SectionLabel icon={Check} text="Escopo — o que entregamos" />
					<div className="grid grid-cols-2 gap-x-6 gap-y-4">
						{DELIVERABLES.map((item) => (
							<div key={item.title} className="flex items-start gap-3">
								<div
									className="mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg"
									style={{ backgroundColor: hexToRgba(BRAND.lime, 0.22), color: BRAND.green }}
								>
									<item.icon className="h-4 w-4" />
								</div>
								<div className="min-w-0">
									<h4 className="text-[0.82rem] font-bold leading-tight text-neutral-900">{item.title}</h4>
									<p className="text-[0.75rem] leading-snug text-neutral-600">{item.body}</p>
								</div>
							</div>
						))}
					</div>
				</div>

				{/* Cinco lojas, um só clube */}
				<div
					className="mt-auto flex items-center gap-4 overflow-hidden rounded-2xl px-6 py-5"
					style={{ backgroundColor: hexToRgba(BRAND.red, 0.05), border: `1px solid ${hexToRgba(BRAND.red, 0.2)}` }}
				>
					<div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: BRAND.red }}>
						<Store className="h-6 w-6" />
					</div>
					<div className="min-w-0 flex-1">
						<div className="mb-1 flex items-center gap-2">
							<h4 className="text-[0.92rem] font-black uppercase tracking-tight" style={{ color: BRAND.red }}>
								Cinco lojas, um só clube
							</h4>
							<span
								className="rounded-full px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-wider"
								style={{ backgroundColor: BRAND.lime, color: BRAND.greenDeep }}
							>
								Rede inteira
							</span>
						</div>
						<p className="text-[0.85rem] leading-snug text-neutral-700">
							O cliente é da rede, não de uma loja: o saldo ganho no Platina vale no Ipiranga, e a mensagem certa chega seja qual for o bairro. Os quatro
							pilares a seguir mostram cada peça funcionando.
						</p>
						<div className="mt-2.5 flex flex-wrap gap-1.5">
							{STORES.map((store) => (
								<span key={store} className="rounded-md bg-white px-2 py-0.5 text-[0.62rem] font-bold text-neutral-600 ring-1 ring-neutral-200">
									{store}
								</span>
							))}
						</div>
					</div>
				</div>
			</div>
			<SheetFooter index={pageIndex(3)} label="A solução · Pontual Supermercados" />
		</Sheet>
	);
}

/* -------------------------------------------------------------------------- */
/*  4 · Pilar 01 — Cadastro                                                    */
/* -------------------------------------------------------------------------- */

function RegistrationSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col px-14 pt-14">
				<PillarHeader
					eyebrow="Pilar 01"
					icon={ClipboardList}
					title="Cadastro no caixa"
					lead="Na hora de pagar, o cliente informa nome, WhatsApp e CPF — e já entra no clube. Sem aplicativo para baixar, sem cartãozinho, sem travar a fila."
				/>

				<div className="mt-9 grid grid-cols-[0.95fr_1.05fr] items-start gap-10">
					{/* Coluna texto */}
					<div className="flex flex-col gap-7 pt-1">
						<div>
							<SubHeading>Como funciona no caixa</SubHeading>
							<ul className="flex flex-col gap-2.5">
								<BenefitRow>O operador pergunta o CPF — hábito que o cliente já tem da nota.</BenefitRow>
								<BenefitRow>CPF novo abre o cadastro na hora: nome, WhatsApp e aniversário.</BenefitRow>
								<BenefitRow>CPF já cadastrado mostra o saldo de cashback na tela.</BenefitRow>
								<BenefitRow>Consentimento LGPD registrado no mesmo passo, sem papel.</BenefitRow>
							</ul>
						</div>

						<DashedNote icon={QrCode} title="Cadastro também fora do caixa">
							O mesmo formulário abre por um QR Code — no encarte, na gôndola, no Dia P e nas redes sociais.{" "}
							<strong className="font-extrabold">Os 37,6 mil seguidores viram contatos identificados</strong>, prontos para receber ofertas no WhatsApp.
						</DashedNote>

						<div>
							<SubHeading>Todos os dados que o cadastro pede</SubHeading>
							<div className="flex flex-wrap gap-1.5">
								{PROFILE_FIELDS.map((field) => (
									<span
										key={field}
										className="rounded-full px-3 py-1.5 text-[0.72rem] font-bold"
										style={{ backgroundColor: hexToRgba(BRAND.lime, 0.2), color: BRAND.green }}
									>
										{field}
									</span>
								))}
							</div>
						</div>
					</div>

					{/* Coluna mockup — formulário de cadastro */}
					<div className="flex flex-col items-center gap-3">
						<RegistrationFormMock />
						<MockCaption>O formulário que o caixa e o QR Code abrem</MockCaption>
					</div>
				</div>

				<TakeawayStrip>uma base de clientes que cresce todos os dias, nas cinco lojas e fora delas — e que pertence ao Pontual.</TakeawayStrip>
			</div>
			<SheetFooter index={pageIndex(4)} label="Pilar 01 · Cadastro" />
		</Sheet>
	);
}

function MockField({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex flex-col gap-1">
			<span className="text-[0.55rem] font-black uppercase tracking-[0.15em] text-neutral-400">{label}</span>
			<div className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2">
				<span className="text-[0.78rem] font-semibold text-neutral-800">{value}</span>
			</div>
		</div>
	);
}

function RegistrationFormMock() {
	return (
		<DeviceFrame className="max-w-[400px]">
			<div className="overflow-hidden rounded-[18px] bg-white">
				{/* barra do navegador */}
				<div className="flex items-center gap-2 border-b border-neutral-200 bg-neutral-100 px-4 py-2.5">
					<span className="h-2 w-2 rounded-full bg-neutral-300" />
					<span className="h-2 w-2 rounded-full bg-neutral-300" />
					<span className="h-2 w-2 rounded-full bg-neutral-300" />
					<span className="ml-2 flex-1 truncate rounded-md bg-white px-2.5 py-1 text-[0.6rem] font-semibold text-neutral-500 ring-1 ring-neutral-200">
						clube.pontualsupermercados.com.br
					</span>
				</div>

				<MockBrandBar subtitle="Clube Pontual" />

				{/* campos */}
				<div className="flex flex-col gap-3 px-5 py-5">
					<MockField label="Nome completo" value="Ana Paula Ribeiro" />
					<div className="grid grid-cols-2 gap-3">
						<MockField label="Telefone / WhatsApp" value="(34) 99871-3302" />
						<MockField label="CPF" value="123.456.789-00" />
					</div>
					<div className="grid grid-cols-2 gap-3">
						<MockField label="Data de nascimento" value="22/07/1984" />
						<div className="flex flex-col gap-1">
							<span className="text-[0.55rem] font-black uppercase tracking-[0.15em] text-neutral-400">Você é</span>
							<div className="flex gap-1.5">
								<span className="flex-1 rounded-lg border border-neutral-200 py-2 text-center text-[0.7rem] font-semibold text-neutral-400">Homem</span>
								<span className="flex-1 rounded-lg py-2 text-center text-[0.7rem] font-bold text-white" style={{ backgroundColor: BRAND.red }}>
									Mulher
								</span>
							</div>
						</div>
					</div>

					{/* consentimento */}
					<div className="mt-1 flex items-start gap-2 rounded-lg px-3 py-2.5" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.14) }}>
						<span
							className="mt-0.5 flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-[4px] text-white"
							style={{ backgroundColor: BRAND.green }}
						>
							<Check className="h-2.5 w-2.5" strokeWidth={4} />
						</span>
						<span className="text-[0.62rem] leading-snug text-neutral-600">
							Autorizo o Pontual Supermercados a me enviar ofertas e novidades pelo WhatsApp — de acordo com a LGPD.
						</span>
					</div>

					<div
						className="mt-1 flex items-center justify-center gap-1.5 rounded-xl py-3 text-[0.8rem] font-extrabold uppercase tracking-wide text-white"
						style={{ backgroundColor: BRAND.red }}
					>
						<Gift className="h-4 w-4" /> Entrar para o clube
					</div>
					<p className="text-center text-[0.6rem] text-neutral-400">Leva menos de 1 minuto — e não precisa comprar nada.</p>
				</div>
			</div>
		</DeviceFrame>
	);
}

/* -------------------------------------------------------------------------- */
/*  5 · Pilar 02 — Fidelização com cashback                                    */
/* -------------------------------------------------------------------------- */

function CashbackSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col px-14 pt-14">
				<PillarHeader
					eyebrow="Pilar 02"
					icon={Wallet}
					title="Fidelização com cashback"
					lead="Parte de cada compra vira saldo com validade, usado pelo CPF na compra seguinte. A família ganha um motivo concreto para fazer a compra da semana no Pontual."
				/>

				<div className="mt-9 grid grid-cols-[0.95fr_1.05fr] items-start gap-10">
					{/* Coluna texto */}
					<div className="flex flex-col gap-7 pt-1">
						<div>
							<SubHeading>Como funciona no caixa</SubHeading>
							<ul className="flex flex-col gap-2.5">
								<BenefitRow>O cliente informa o CPF — o mesmo fluxo do cadastro.</BenefitRow>
								<BenefitRow>O cashback é calculado sobre a compra e creditado na hora.</BenefitRow>
								<BenefitRow>O saldo é usado em compras futuras, em qualquer loja da rede.</BenefitRow>
								<BenefitRow>Percentuais, validade e regras definidos por vocês, por período.</BenefitRow>
							</ul>
						</div>

						<DashedNote icon={Gift} title="O ativo que fica com vocês">
							O cashback é a isca. O que fica é a <strong className="font-extrabold">base de clientes do Pontual</strong>, pronta para campanhas — e
							segmentada automaticamente pela Matriz RFM.
						</DashedNote>

						<RfmMiniMatrix />
					</div>

					{/* Coluna mockup — tablet Ponto de Interação */}
					<div className="flex flex-col items-center gap-3">
						<PointOfInteractionMock />
						<MockCaption>Consulta e resgate de saldo no caixa</MockCaption>
					</div>
				</div>

				<TakeawayStrip>a compra da semana com um motivo concreto para ser no Pontual — e uma base que se segmenta sozinha a cada compra.</TakeawayStrip>
			</div>
			<SheetFooter index={pageIndex(5)} label="Pilar 02 · Fidelização" />
		</Sheet>
	);
}

function PointOfInteractionMock() {
	return (
		<DeviceFrame className="max-w-[380px]">
			<div className="overflow-hidden rounded-[18px] bg-white">
				<MockBrandBar
					subtitle="Loja Platina · Caixa 04"
					right={<span className="rounded-full bg-white/15 px-2.5 py-1 text-[0.58rem] font-bold uppercase tracking-wide">Pontuar</span>}
				/>

				{/* perfil do cliente */}
				<div className="flex flex-col gap-4 px-5 py-5">
					<div className="flex items-center gap-3">
						<div
							className="flex h-12 w-12 items-center justify-center rounded-full text-base font-black"
							style={{ backgroundColor: hexToRgba(BRAND.red, 0.1), color: BRAND.red }}
						>
							AR
						</div>
						<div className="flex flex-col leading-tight">
							<span className="text-[0.95rem] font-extrabold tracking-tight text-neutral-900">Ana Paula Ribeiro</span>
							<span className="text-[0.72rem] text-neutral-500">(34) 99871-3302 · 42 compras</span>
						</div>
						<span
							className="ml-auto rounded-full px-2.5 py-1 text-[0.58rem] font-black tracking-wide"
							style={{ backgroundColor: BRAND.lime, color: BRAND.greenDeep }}
						>
							CAMPEÃ
						</span>
					</div>

					{/* saldo de cashback */}
					<div className="rounded-2xl px-5 py-4 text-center" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.16) }}>
						<span className="text-[0.62rem] font-black uppercase tracking-[0.2em]" style={{ color: BRAND.green }}>
							Cashback disponível
						</span>
						<p className="mt-1 text-3xl font-black tabular-nums" style={{ color: BRAND.ink }}>
							R$ 18,70
						</p>
						<span className="mt-0.5 block text-[0.58rem] font-semibold text-neutral-500">Válido até 31/01</span>
					</div>

					{/* valor da venda */}
					<div className="flex items-center justify-between rounded-xl border border-neutral-200 px-4 py-3">
						<span className="text-[0.72rem] font-semibold text-neutral-500">Valor da compra</span>
						<span className="text-lg font-black tabular-nums text-neutral-900">R$ 312,80</span>
					</div>

					{/* botões */}
					<div className="grid grid-cols-2 gap-2.5">
						<div
							className="flex items-center justify-center gap-1.5 rounded-xl py-3 text-[0.78rem] font-extrabold uppercase text-white"
							style={{ backgroundColor: BRAND.red }}
						>
							<Sparkles className="h-4 w-4" /> Pontuar
						</div>
						<div
							className="flex items-center justify-center gap-1.5 rounded-xl py-3 text-[0.78rem] font-extrabold uppercase"
							style={{ backgroundColor: BRAND.lime, color: BRAND.greenDeep }}
						>
							<Gift className="h-4 w-4" /> Resgatar
						</div>
					</div>
					<p className="text-center text-[0.62rem] text-neutral-500">
						Vai gerar <strong className="font-bold text-neutral-600">R$ 6,26</strong> de cashback nesta compra
					</p>
				</div>
			</div>
		</DeviceFrame>
	);
}

const RFM_SEGMENTS = [
	{ label: "Campeões", count: "1.240", bg: "#fb923c", text: "#0a0a0a" },
	{ label: "Leais", count: "3.180", bg: "#4ade80", text: "#0a0a0a" },
	{ label: "Em risco", count: "1.460", bg: "#facc15", text: "#0a0a0a" },
	{ label: "Prestes a dormir", count: "920", bg: "#ca8a04", text: "#fff" },
	{ label: "Hibernando", count: "2.050", bg: "#c084fc", text: "#fff" },
	{ label: "Perdidos", count: "2.610", bg: "#ef4444", text: "#fff" },
];

function RfmMiniMatrix() {
	return (
		<div>
			<SubHeading>Sua base, já segmentada</SubHeading>
			<div className="grid grid-cols-3 gap-2">
				{RFM_SEGMENTS.map((seg) => (
					<div key={seg.label} className="flex flex-col gap-1 rounded-xl border border-neutral-200 px-3 py-2.5">
						<span className="text-xl font-black tabular-nums leading-none text-neutral-900">{seg.count}</span>
						<span
							className="w-fit rounded-full px-2 py-0.5 text-[0.58rem] font-black uppercase tracking-wide"
							style={{ backgroundColor: seg.bg, color: seg.text }}
						>
							{seg.label}
						</span>
					</div>
				))}
			</div>
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/*  6 · Pilar 03 — Reativação automática                                       */
/* -------------------------------------------------------------------------- */

const FUNNEL = [
	{ label: "Enviados", value: 4200, pct: 100 },
	{ label: "Entregues", value: 4030, pct: 96 },
	{ label: "Lidos", value: 2730, pct: 65 },
	{ label: "Convertidos", value: 590, pct: 14 },
];

function ReactivationSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col px-14 pt-14">
				<PillarHeader
					eyebrow="Pilar 03"
					icon={Megaphone}
					title="Reativação automática"
					lead="Quando uma família passa do ciclo habitual de compra sem aparecer, a plataforma dispara a mensagem certa no WhatsApp — com cashback de presente para trazê-la de volta."
				/>

				<div className="mt-9 grid grid-cols-[1.05fr_0.95fr] items-start gap-10">
					{/* Mockup WhatsApp */}
					<div className="flex flex-col items-center gap-3">
						<WhatsappCampaignMock />
						<MockCaption>Campanha automática · gatilho “Em risco”</MockCaption>
					</div>

					{/* Funil + gatilhos */}
					<div className="flex flex-col gap-7 pt-1">
						<div>
							<SubHeading>Funil da campanha</SubHeading>
							<div className="flex flex-col gap-2.5">
								{FUNNEL.map((step, i) => (
									<div key={step.label} className="flex flex-col gap-1">
										<div className="flex items-center justify-between text-[0.78rem]">
											<span className="font-bold text-neutral-700">{step.label}</span>
											<span className="font-black tabular-nums text-neutral-900">
												{step.value.toLocaleString("pt-BR")}
												<span className="ml-1.5 font-semibold text-neutral-500">{step.pct}%</span>
											</span>
										</div>
										<div className="h-2.5 w-full overflow-hidden rounded-full bg-neutral-100">
											<div
												className="h-full rounded-full"
												style={{
													width: `${step.pct}%`,
													backgroundColor: i === FUNNEL.length - 1 ? BRAND.green : BRAND.red,
													opacity: i === FUNNEL.length - 1 ? 1 : 1 - i * 0.15,
												}}
											/>
										</div>
									</div>
								))}
							</div>
							<div className="mt-4 flex items-center gap-2.5 rounded-xl px-4 py-3" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.16) }}>
								<span className="text-2xl font-black tabular-nums" style={{ color: BRAND.ink }}>
									R$ 48.380
								</span>
								<span className="text-[0.8rem] font-semibold leading-tight text-neutral-600">
									em vendas recuperadas
									<br />
									de uma única campanha
								</span>
							</div>
						</div>

						<div>
							<SubHeading>Dispara sozinho quando</SubHeading>
							<ul className="flex flex-col gap-2.5">
								<BenefitRow>O cliente passa do ciclo habitual de compra sem aparecer.</BenefitRow>
								<BenefitRow>Alguém migra para um segmento de risco na Matriz RFM.</BenefitRow>
								<BenefitRow>O cashback está prestes a expirar — urgência com motivo real.</BenefitRow>
								<BenefitRow>É aniversário do cliente — mensagem + presente na hora.</BenefitRow>
							</ul>
						</div>
					</div>
				</div>

				<TakeawayStrip>famílias que sumiram voltando a fazer a compra da semana no Pontual — no piloto automático, sem ocupar a equipe.</TakeawayStrip>
			</div>
			<SheetFooter index={pageIndex(6)} label="Pilar 03 · Reativação" />
		</Sheet>
	);
}

function WhatsappCampaignMock() {
	return (
		<DeviceFrame className="max-w-[360px] overflow-hidden">
			<div className="overflow-hidden rounded-[18px]" style={{ backgroundColor: "#e6ddd4" }}>
				{/* header whatsapp */}
				<div className="flex items-center gap-3 px-4 py-3 text-white" style={{ backgroundColor: "#075E54" }}>
					<PontualSeal size={36} />
					<div className="flex flex-col leading-none">
						<span className="text-[0.85rem] font-bold">Pontual Supermercados</span>
						<span className="mt-0.5 text-[0.6rem] text-white/70">conta comercial</span>
					</div>
					<FaWhatsapp className="ml-auto h-5 w-5 text-white/80" />
				</div>

				{/* mensagens */}
				<div
					className="flex flex-col gap-2.5 px-4 py-5"
					style={{ backgroundImage: "radial-gradient(rgba(0,0,0,0.03) 1px, transparent 1px)", backgroundSize: "16px 16px" }}
				>
					<div className="max-w-[85%] self-start rounded-2xl rounded-tl-sm bg-white px-3.5 py-2.5 shadow-sm">
						<p className="text-[0.82rem] leading-snug text-neutral-800">
							Oi, Ana Paula! 👋 Faz um tempinho que você não passa no <strong>Pontual</strong>.
						</p>
						<p className="mt-2 text-[0.82rem] leading-snug text-neutral-800">
							Você tem <strong>R$ 18,70 de cashback</strong> esperando — e ele vence dia 31! Aproveita na compra do fim de semana 🛒
						</p>
						<span className="mt-1.5 block text-right text-[0.58rem] text-neutral-500">09:14 ✓✓</span>
					</div>

					<div className="max-w-[85%] self-start rounded-2xl rounded-tl-sm px-3.5 py-2.5 shadow-sm" style={{ backgroundColor: "#dcf8c6" }}>
						<p className="text-[0.82rem] leading-snug text-neutral-800">Opa, nem lembrava! Sábado passo aí no do Platina 🙌</p>
						<span className="mt-1.5 block text-right text-[0.58rem] text-neutral-500">09:31 ✓✓</span>
					</div>

					{/* etiqueta convertido */}
					<div
						className="mt-1 self-center rounded-full px-3 py-1 text-[0.6rem] font-black uppercase tracking-wide text-white shadow"
						style={{ backgroundColor: BRAND.green }}
					>
						Convertido · compra de R$ 312,80
					</div>
				</div>
			</div>
		</DeviceFrame>
	);
}

/* -------------------------------------------------------------------------- */
/*  7 · Pilar 04 — Pontos, vale-compras e sorteios                             */
/* -------------------------------------------------------------------------- */

const RAFFLE_NUMBERS = [
	{ code: "12408", value: "R$ 312,80", store: "Platina" },
	{ code: "12409", value: "R$ 312,80", store: "Platina" },
	{ code: "13751", value: "R$ 146,30", store: "Ipiranga" },
];

function PointsSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col px-14 pt-14">
				<PillarHeader
					eyebrow="Pilar 04"
					icon={Ticket}
					title="Pontos, vale-compras e sorteios"
					lead="O modelo alternativo ao cashback, no mesmo motor do clube: cada real vira ponto, pontos viram vale-compras — e campanhas como o Natal Premiado geram números da sorte sozinhas."
				/>

				{/* Pontos → vale-compras */}
				<div className="mt-8">
					<div className="mb-3 flex items-center gap-2.5">
						<h3 className="text-sm font-black uppercase tracking-wide text-neutral-900">Pontos e vale-compras</h3>
						<span
							className="rounded-full px-2.5 py-0.5 text-[0.55rem] font-black uppercase tracking-wider"
							style={{ backgroundColor: hexToRgba(BRAND.lime, 0.25), color: BRAND.green }}
						>
							Mesmo motor do cashback · só muda a régua
						</span>
					</div>

					<div className="grid grid-cols-[1fr_auto_1fr_auto_0.95fr] items-center gap-4">
						<ConversionStep value="R$ 1,00" label="em compras" />
						<StepArrow />
						<ConversionStep value="1 ponto" label="creditado na hora" accent />
						<StepArrow />
						<VoucherMock />
					</div>

					<div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2">
						<ul className="flex flex-col gap-2.5">
							<BenefitRow>A cada R$ 1,00 em compras, 1 ponto creditado pelo CPF no caixa.</BenefitRow>
							<BenefitRow>1.000 pontos viram um vale-compras de R$ 10,00, resgatado no WhatsApp.</BenefitRow>
						</ul>
						<ul className="flex flex-col gap-2.5">
							<BenefitRow>O voucher tem código único e vale desconto direto no caixa.</BenefitRow>
							<BenefitRow>Conversão, validade e limites de resgate configurados por vocês.</BenefitRow>
						</ul>
					</div>
				</div>

				{/* Sorteios */}
				<div className="mt-8">
					<SubHeading>Campanhas que geram números para sorteios</SubHeading>
					<div className="grid grid-cols-[1.05fr_0.95fr] items-start gap-8">
						<div className="rounded-2xl border border-neutral-200 bg-white p-5">
							<div className="mb-3 flex items-center gap-2">
								<Trophy className="h-4 w-4" style={{ color: BRAND.red }} />
								<span className="text-[0.72rem] font-black uppercase tracking-wide text-neutral-900">Natal Premiado Pontual</span>
							</div>
							<p className="mb-3 text-[0.72rem] font-semibold" style={{ color: BRAND.green }}>
								A cada R$ 150 em compras · 1 número da sorte
							</p>
							<div className="flex flex-col gap-2">
								{RAFFLE_NUMBERS.map((n) => (
									<div key={n.code} className="flex items-center gap-3 rounded-xl px-3 py-2" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.12) }}>
										<span className="rounded-lg px-2.5 py-1 text-[0.9rem] font-black tabular-nums text-white" style={{ backgroundColor: BRAND.red }}>
											{n.code}
										</span>
										<div className="flex min-w-0 flex-col leading-tight">
											<span className="text-[0.75rem] font-extrabold text-neutral-900">Ana Paula Ribeiro</span>
											<span className="text-[0.65rem] text-neutral-500">
												Compra de {n.value} · Loja {n.store}
											</span>
										</div>
									</div>
								))}
							</div>
						</div>

						<ul className="flex flex-col gap-2.5 pt-1">
							<BenefitRow>A campanha define a regra — ex.: a cada R$ 150 no período, um número.</BenefitRow>
							<BenefitRow>O número é gerado na compra e enviado por WhatsApp na hora.</BenefitRow>
							<BenefitRow>Cada número é único e fica no cadastro — auditável no dia do sorteio.</BenefitRow>
							<BenefitRow>Sem cupom de papel e sem urna: o painel lista todos os números por campanha e por cliente.</BenefitRow>
						</ul>
					</div>
				</div>

				<TakeawayStrip>
					o Dia P e o Natal Premiado rodando sobre o mesmo cadastro — cada participante vira um contato que o Pontual pode chamar de volta.
				</TakeawayStrip>
			</div>
			<SheetFooter index={pageIndex(7)} label="Pilar 04 · Pontos e sorteios" />
		</Sheet>
	);
}

function ConversionStep({ value, label, accent }: { value: string; label: string; accent?: boolean }) {
	return (
		<div
			className="flex flex-col items-center gap-1 rounded-2xl border px-4 py-5 text-center"
			style={
				accent
					? { borderColor: hexToRgba(BRAND.lime, 0.8), backgroundColor: hexToRgba(BRAND.lime, 0.12) }
					: { borderColor: BRAND.border, backgroundColor: "#fff" }
			}
		>
			<span className="text-xl font-black tracking-tight" style={{ color: accent ? BRAND.green : BRAND.ink }}>
				{value}
			</span>
			<span className="text-[0.68rem] font-semibold text-neutral-500">{label}</span>
		</div>
	);
}

function StepArrow() {
	return (
		<span className="flex h-7 w-7 items-center justify-center rounded-full text-white" style={{ backgroundColor: BRAND.red }}>
			<ArrowRight className="h-3.5 w-3.5" />
		</span>
	);
}

function VoucherMock() {
	return (
		<div className="overflow-hidden rounded-2xl shadow-lg" style={{ boxShadow: `0 16px 34px -18px ${hexToRgba(BRAND.red, 0.6)}` }}>
			<div className="flex items-center gap-2 px-3.5 py-2 text-white" style={heroGradient}>
				<Ticket className="h-3.5 w-3.5" />
				<span className="text-[0.62rem] font-extrabold uppercase tracking-wide">Vale-compras · Pontual</span>
			</div>
			<div className="flex flex-col items-center gap-0.5 bg-white px-3.5 py-3 text-center">
				<span className="text-[0.55rem] font-black uppercase tracking-[0.15em] text-neutral-400">Desconto na próxima compra</span>
				<span className="text-2xl font-black tabular-nums" style={{ color: BRAND.red }}>
					R$ 10,00
				</span>
				<span className="text-[0.58rem] text-neutral-500">1.000 pontos · válido por 30 dias</span>
				<span
					className="mt-1 rounded-md px-2.5 py-1 text-[0.65rem] font-black tracking-[0.15em]"
					style={{ backgroundColor: hexToRgba(BRAND.lime, 0.22), color: BRAND.green }}
				>
					PT-7K2M
				</span>
			</div>
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/*  8 · Implementação e treinamento                                            */
/* -------------------------------------------------------------------------- */

const IMPLEMENTATION_STEPS: { title: string; body: string }[] = [
	{
		title: "Diagnóstico e desenho do clube",
		body: "Regras de cashback ou pontos, validade, metas de cadastro por loja e calendário das primeiras campanhas.",
	},
	{
		title: "Vendas das 5 lojas conectadas",
		body: "Integração com o PDV e importação do histórico de vendas — a Matriz RFM já nasce preenchida.",
	},
	{
		title: "Canal oficial do WhatsApp",
		body: "Número na API Oficial da Meta, perfil comercial configurado e mensagens aprovadas antes do primeiro envio.",
	},
	{
		title: "Treinamento presencial",
		body: "Nas lojas, com operadores de caixa, fiscais e gerentes — abordagem, cadastro e resgate sem travar a fila.",
	},
	{
		title: "Lançamento acompanhado",
		body: "Lançamento loja a loja, com acompanhamento próximo dos cadastros e das primeiras campanhas.",
	},
];

const TRAINING_TOPICS = [
	"Como convidar o cliente no caixa em uma frase",
	"Cadastro, pontuação e resgate pelo CPF",
	"O que responder quando o cliente pergunta do clube",
	"Metas de cadastro e acompanhamento por loja",
];

function ImplementationSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col px-14 pt-14">
				<PillarHeader
					eyebrow="Implementação e treinamento"
					icon={BadgeCheck}
					title="Entregue funcionando"
					lead="Clube de fidelidade não para de pé com sistema e manual. Ele para de pé quando o operador de caixa sabe convidar — por isso a implementação inclui treinamento presencial da equipe das cinco lojas."
				/>

				<div className="mt-8 grid grid-cols-[0.9fr_1.1fr] items-start gap-9">
					{/* Foto do treinamento */}
					<figure className="flex flex-col gap-3">
						<div className="relative overflow-hidden rounded-3xl shadow-xl" style={{ boxShadow: `0 24px 50px -24px ${hexToRgba(BRAND.ink, 0.55)}` }}>
							<Image
								src={TRAINING_PHOTO_SRC}
								alt="Convenção de Vendas Fran Farma 2026, realizada pelo RecompraCRM"
								width={960}
								height={1280}
								className="h-[470px] w-full object-cover object-[50%_35%]"
							/>
							<div className="absolute inset-x-0 bottom-0 flex items-center gap-2 bg-gradient-to-t from-black/75 to-transparent px-4 pb-3.5 pt-10">
								<span
									className="rounded-full px-2.5 py-1 text-[0.55rem] font-black uppercase tracking-wider"
									style={{ backgroundColor: BRAND.lime, color: BRAND.greenDeep }}
								>
									Treinamento real
								</span>
								<span className="text-[0.66rem] font-bold text-white">Convenção de Vendas Fran Farma 2026</span>
							</div>
						</div>
						<figcaption className="text-[0.72rem] leading-snug text-neutral-500">
							Convenção de Vendas da Fran Farma, rede de farmácias da região, em Santa Vitória (MG) — conduzida pelo RecompraCRM para lançar o clube com a
							equipe toda alinhada.
						</figcaption>
					</figure>

					{/* Etapas */}
					<div className="flex flex-col gap-5">
						<div>
							<SubHeading>Como colocamos o clube no ar</SubHeading>
							<ol className="flex flex-col gap-3">
								{IMPLEMENTATION_STEPS.map((step, i) => (
									<li key={step.title} className="flex items-start gap-3">
										<span
											className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[0.7rem] font-black text-white"
											style={{ backgroundColor: BRAND.red }}
										>
											{i + 1}
										</span>
										<div className="min-w-0">
											<h4 className="text-[0.84rem] font-black leading-tight text-neutral-900">{step.title}</h4>
											<p className="mt-0.5 text-[0.76rem] leading-snug text-neutral-600">{step.body}</p>
										</div>
									</li>
								))}
							</ol>
						</div>

						<div
							className="rounded-2xl border border-dashed p-4"
							style={{ borderColor: hexToRgba(BRAND.lime, 0.9), backgroundColor: hexToRgba(BRAND.lime, 0.1) }}
						>
							<div className="mb-2 flex items-center gap-2">
								<GraduationCap className="h-4 w-4" style={{ color: BRAND.green }} />
								<span className="text-[0.7rem] font-black uppercase tracking-wider" style={{ color: BRAND.green }}>
									O que a equipe sai sabendo
								</span>
							</div>
							<ul className="grid grid-cols-1 gap-1.5">
								{TRAINING_TOPICS.map((topic) => (
									<li key={topic} className="flex items-start gap-2 text-[0.78rem] leading-snug text-neutral-700">
										<Check className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" style={{ color: BRAND.green }} strokeWidth={3} />
										{topic}
									</li>
								))}
							</ul>
						</div>
					</div>
				</div>

				<TakeawayStrip>
					o clube no ar nas cinco lojas, com a frente de caixa convidando cada cliente — não um sistema esperando alguém usar.
				</TakeawayStrip>
			</div>
			<SheetFooter index={pageIndex(8)} label="Implementação e treinamento" />
		</Sheet>
	);
}

/* -------------------------------------------------------------------------- */
/*  9 · Add-on — Gestão de crescimento                                         */
/* -------------------------------------------------------------------------- */

const MONTHLY_ROUTINE = [
	{
		icon: CalendarCheck,
		title: "Calendário do mês",
		body: "Dia P, Segunda Extraordinária, datas comemorativas e o aniversário da rede viram campanhas segmentadas.",
	},
	{
		icon: Megaphone,
		title: "Criação e disparo",
		body: "Escrevemos as mensagens, definimos o público na Matriz RFM e disparamos — vocês só aprovam.",
	},
	{
		icon: BarChart3,
		title: "Leitura de resultados",
		body: "Enviados, lidos, convertidos e faturamento atribuído a cada campanha, em relatório mensal.",
	},
	{
		icon: RefreshCw,
		title: "Ajuste do ciclo",
		body: "O que converteu vira régua; o que não converteu é trocado. Cada mês começa melhor que o anterior.",
	},
];

function GrowthManagerSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col px-14 pt-14">
				<div className="flex items-start justify-between gap-6">
					<PillarHeader
						eyebrow="Add-on opcional"
						icon={HeartHandshake}
						title="Gestão de crescimento"
						lead="A parte que costuma travar todo clube é a operação. Com o add-on, ela não fica com a equipe do Pontual: a gente cria, dispara e otimiza as campanhas pela rede."
					/>
					<div
						className="mt-1 flex flex-shrink-0 flex-col items-end rounded-2xl px-4 py-3 text-right"
						style={{ backgroundColor: hexToRgba(BRAND.lime, 0.16), border: `1px solid ${hexToRgba(BRAND.lime, 0.8)}` }}
					>
						<span className="text-[0.55rem] font-black uppercase tracking-[0.18em]" style={{ color: BRAND.green }}>
							Por unidade
						</span>
						<span className="text-xl font-black tabular-nums leading-tight" style={{ color: BRAND.ink }}>
							{formatBRL(GROWTH_ADDON_PRICE_PER_UNIT)}
						</span>
						<span className="text-[0.6rem] font-semibold text-neutral-500">/mês</span>
					</div>
				</div>

				{/* Rotina mensal */}
				<div className="mt-8">
					<SubHeading>A rotina mensal, feita por nós</SubHeading>
					<div className="grid grid-cols-4 gap-3.5">
						{MONTHLY_ROUTINE.map((step, i) => (
							<div key={step.title} className="flex flex-col gap-2 rounded-2xl border border-neutral-200 bg-white p-4">
								<div className="flex items-center gap-2">
									<span
										className="flex h-6 w-6 items-center justify-center rounded-full text-[0.65rem] font-black text-white"
										style={{ backgroundColor: BRAND.red }}
									>
										{i + 1}
									</span>
									<step.icon className="h-4 w-4" style={{ color: BRAND.green }} />
								</div>
								<h4 className="text-[0.78rem] font-black uppercase leading-tight tracking-tight text-neutral-900">{step.title}</h4>
								<p className="text-[0.7rem] leading-snug text-neutral-600">{step.body}</p>
							</div>
						))}
					</div>
				</div>

				{/* Painel */}
				<div className="mt-8">
					<SubHeading>O painel que vocês acompanham</SubHeading>
					<div className="rounded-3xl border border-neutral-200 bg-neutral-50/60 p-6">
						{/* barra topo do painel */}
						<div className="mb-4 flex items-center justify-between">
							<div className="flex items-center gap-2">
								<span className="flex h-7 w-7 items-center justify-center rounded-lg text-white" style={{ backgroundColor: BRAND.red }}>
									<LayoutDashboard className="h-4 w-4" />
								</span>
								<span className="text-sm font-black tracking-tight text-neutral-900">Painel do clube</span>
								<span className="text-xs text-neutral-500">· Pontual Supermercados · 5 lojas</span>
							</div>
							<div className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-[0.68rem] font-bold text-neutral-500 ring-1 ring-neutral-200">
								Março de 2027
							</div>
						</div>

						<div className="grid grid-cols-4 gap-3">
							<StatMock title="Base do clube" icon={Users} value="11.460" sub="+1.820 no mês" />
							<StatMock title="Cashback emitido" icon={Gift} value="R$ 38.900" sub="R$ 24.300 resgatados" progress={62} />
							<StatMock title="Taxa de retorno" icon={RefreshCw} value="71%" sub="clientes que voltaram em 30 dias" />
							<StatMock title="Receita atribuída" icon={BarChart3} value="R$ 186.400" sub="a campanhas do mês" highlight />
						</div>

						<div className="mt-3 grid grid-cols-3 gap-3">
							<CampaignRowMock name="Cashback expirando" trigger="Saldo vence em 7 dias" sent="1.940" revenue="R$ 52.110" />
							<CampaignRowMock name="Família sumida" trigger="Passou do ciclo habitual" sent="4.200" revenue="R$ 48.380" />
							<CampaignRowMock name="Aniversário" trigger="No dia, com presente" sent="610" revenue="R$ 21.870" />
						</div>
						<p className="mt-3 text-[0.62rem] leading-snug text-neutral-400">Números ilustrativos, para mostrar o formato do painel.</p>
					</div>
				</div>

				<TakeawayStrip>um clube que roda de verdade todo mês — porque tem dono, e o dono é a gente.</TakeawayStrip>
			</div>
			<SheetFooter index={pageIndex(9)} label="Add-on · Gestão de crescimento" />
		</Sheet>
	);
}

function StatMock({
	title,
	icon: Icon,
	value,
	sub,
	progress,
	highlight,
}: {
	title: string;
	icon: LucideIcon;
	value: string;
	sub: string;
	progress?: number;
	highlight?: boolean;
}) {
	return (
		<div
			className="flex flex-col gap-2 rounded-xl border bg-white p-3.5"
			style={highlight ? { borderColor: hexToRgba(BRAND.lime, 0.8), backgroundColor: hexToRgba(BRAND.lime, 0.09) } : { borderColor: BRAND.border }}
		>
			<div className="flex items-center gap-1.5 text-neutral-500">
				<Icon className="h-3.5 w-3.5" />
				<span className="text-[0.58rem] font-black uppercase tracking-wide">{title}</span>
			</div>
			<span className="text-xl font-black tabular-nums leading-none text-neutral-900">{value}</span>
			{typeof progress === "number" ? (
				<div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
					<div className="h-full rounded-full" style={{ width: `${progress}%`, backgroundColor: BRAND.red }} />
				</div>
			) : null}
			<span className="text-[0.62rem] leading-tight text-neutral-500">{sub}</span>
		</div>
	);
}

function CampaignRowMock({ name, trigger, sent, revenue }: { name: string; trigger: string; sent: string; revenue: string }) {
	return (
		<div className="flex flex-col gap-2 rounded-xl border border-neutral-200 bg-white px-3.5 py-3">
			<div className="flex items-center gap-1.5">
				<AlarmClock className="h-3 w-3 flex-shrink-0 text-neutral-400" />
				<span className="truncate text-[0.75rem] font-extrabold tracking-tight text-neutral-900">{name}</span>
				<span
					className="ml-auto flex-shrink-0 rounded-full px-1.5 py-0.5 text-[0.5rem] font-black uppercase tracking-wide"
					style={{ backgroundColor: hexToRgba(BRAND.lime, 0.25), color: BRAND.green }}
				>
					Auto
				</span>
			</div>
			<span className="text-[0.62rem] leading-tight text-neutral-500">{trigger}</span>
			<div className="flex items-end justify-between border-t border-neutral-100 pt-2">
				<div className="flex flex-col leading-none">
					<span className="text-[0.5rem] font-black uppercase tracking-wide text-neutral-400">Enviados</span>
					<span className="mt-0.5 text-[0.8rem] font-black tabular-nums text-neutral-700">{sent}</span>
				</div>
				<div className="flex flex-col items-end leading-none">
					<span className="text-[0.5rem] font-black uppercase tracking-wide text-neutral-400">Receita</span>
					<span className="mt-0.5 text-[0.8rem] font-black tabular-nums" style={{ color: BRAND.green }}>
						{revenue}
					</span>
				</div>
			</div>
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/*  10 · Investimento e fechamento                                             */
/* -------------------------------------------------------------------------- */

function InvestmentSheet() {
	const platformMonthly = PLATFORM_PRICE_PER_UNIT * UNITS;
	const addonMonthly = GROWTH_ADDON_PRICE_PER_UNIT * UNITS;

	return (
		<Sheet>
			<div className="flex flex-1 flex-col gap-5 px-14 py-11">
				<SectionLabel icon={BarChart3} text="Investimento" />

				{/* Três componentes */}
				<div className="grid grid-cols-3 items-stretch gap-4">
					<InvestmentCard
						name="Implementação"
						tag="Pagamento único"
						tagline="O clube montado, integrado e com a equipe treinada."
						price={formatBRL(IMPLEMENTATION_FEE, { cents: false })}
						period="único"
						features={["Desenho do clube com vocês", "Integração das 5 lojas", "WhatsApp API Oficial", "Treinamento presencial"]}
					/>
					<InvestmentCard
						name="Plataforma"
						tag="Mensal · por unidade"
						tagline="O clube rodando, evoluindo e suportado."
						price={formatBRL(PLATFORM_PRICE_PER_UNIT)}
						period="/mês"
						highlight
						features={["Cadastro, cashback e pontos", "Campanhas automáticas", "Matriz RFM e painel", "Suporte por WhatsApp"]}
					/>
					<InvestmentCard
						name="Gestão de crescimento"
						tag="Add-on · por unidade"
						tagline="A gente opera as campanhas pela rede."
						price={formatBRL(GROWTH_ADDON_PRICE_PER_UNIT)}
						period="/mês"
						optional
						features={["Calendário mensal de campanhas", "Criação e disparo por nós", "Relatório mensal de resultado", "Ajuste contínuo do ciclo"]}
					/>
				</div>

				{/* Resumo para as 5 lojas */}
				<div className="overflow-hidden rounded-2xl border border-neutral-200">
					<div className="flex items-center justify-between px-5 py-3" style={{ backgroundColor: BRAND.surface }}>
						<span className="text-[0.7rem] font-black uppercase tracking-[0.18em] text-neutral-600">Para as {UNITS} lojas de Ituiutaba</span>
						<span className="text-[0.66rem] font-semibold text-neutral-500">{STORES.join(" · ")}</span>
					</div>
					<SummaryRow label="Implementação e treinamento" detail="uma vez, para toda a rede" value={formatBRL(IMPLEMENTATION_FEE, { cents: false })} />
					<SummaryRow label="Plataforma" detail={`${UNITS} × ${formatBRL(PLATFORM_PRICE_PER_UNIT)}`} value={`${formatBRL(platformMonthly)}/mês`} />
					<SummaryRow
						label="Gestão de crescimento (add-on)"
						detail={`${UNITS} × ${formatBRL(GROWTH_ADDON_PRICE_PER_UNIT)}`}
						value={`${formatBRL(addonMonthly)}/mês`}
					/>
					<div className="flex items-center justify-between px-5 py-3.5" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.14) }}>
						<span className="text-[0.82rem] font-black text-neutral-900">Mensalidade com gestão de crescimento</span>
						<span className="text-lg font-black tabular-nums" style={{ color: BRAND.red }}>
							{formatBRL(platformMonthly + addonMonthly)}/mês
						</span>
					</div>
				</div>

				{/* Notas de transparência */}
				<div className="grid grid-cols-2 gap-3">
					<div
						className="flex items-start gap-3 rounded-xl px-4 py-3"
						style={{ backgroundColor: hexToRgba(BRAND.green, 0.05), border: `1px dashed ${hexToRgba(BRAND.green, 0.35)}` }}
					>
						<ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0" style={{ color: BRAND.green }} />
						<p className="text-[0.72rem] leading-snug text-neutral-700">
							<strong>Sem surpresa.</strong> Implementação cobrada uma única vez. Mensalidade por unidade ativa, sem fidelidade — a loja de Uberlândia entra
							pelo mesmo valor quando vocês quiserem.
						</p>
					</div>
					<div
						className="flex items-start gap-3 rounded-xl px-4 py-3"
						style={{ backgroundColor: hexToRgba(BRAND.green, 0.05), border: `1px dashed ${hexToRgba(BRAND.green, 0.35)}` }}
					>
						<FaWhatsapp className="mt-0.5 h-4 w-4 flex-shrink-0" style={{ color: BRAND.green }} />
						<p className="text-[0.72rem] leading-snug text-neutral-700">
							<strong>Envio do WhatsApp à parte.</strong> A Meta cobra por mensagem entregue, direto na conta do Pontual — sem nenhuma margem nossa e sem
							limite de envios.
						</p>
					</div>
				</div>

				{/* Closing CTA */}
				<div className="relative mt-auto overflow-hidden rounded-3xl px-8 py-6 text-white" style={heroGradient}>
					<div
						className="absolute inset-0 opacity-[0.12]"
						style={{ backgroundImage: "radial-gradient(circle, #fff 1px, transparent 1px)", backgroundSize: "16px 16px" }}
					/>
					<div className="absolute right-0 top-0 h-full w-2" style={{ backgroundColor: BRAND.lime }} />
					<div className="relative z-10 flex flex-col gap-3.5">
						<div className="flex items-center gap-2">
							<Star className="h-5 w-5" fill="currentColor" />
							<h2 className="text-xl font-black uppercase leading-tight tracking-tight">Vamos colocar o clube do Pontual no ar</h2>
						</div>
						<p className="max-w-xl text-[0.82rem] leading-relaxed opacity-90">
							O Pontual já tem o que ninguém compra pronto: a confiança de Ituiutaba, toda semana, nas cinco lojas. Falta o clube que transforma essa
							frequência em fidelidade. Chame a gente no WhatsApp e marcamos o diagnóstico.
						</p>
						<div className="mt-1 flex flex-wrap gap-3">
							{SUPPORT_CONTACTS.map((contact) => (
								<a
									key={contact.name}
									href={`https://wa.me/${contact.whatsapp}?text=${encodeURIComponent(WHATSAPP_MESSAGE)}`}
									target="_blank"
									rel="noopener noreferrer"
									className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[0.78rem] font-bold text-neutral-900 shadow-sm transition-transform hover:scale-[1.02] print:pointer-events-none"
								>
									<FaWhatsapp className="h-4 w-4 text-green-600" />
									<span>{contact.name}</span>
									<span className="font-medium tabular-nums text-neutral-500">{contact.phone}</span>
								</a>
							))}
						</div>
					</div>
				</div>
			</div>
			<SheetFooter index={pageIndex(10)} label="Investimento" />
		</Sheet>
	);
}

function SummaryRow({ label, detail, value }: { label: string; detail: string; value: string }) {
	return (
		<div className="flex items-center justify-between border-t border-neutral-100 px-5 py-2.5">
			<div className="flex items-baseline gap-2">
				<span className="text-[0.8rem] font-bold text-neutral-800">{label}</span>
				<span className="text-[0.68rem] text-neutral-500">{detail}</span>
			</div>
			<span className="text-[0.86rem] font-black tabular-nums text-neutral-900">{value}</span>
		</div>
	);
}

function InvestmentCard({
	name,
	tag,
	tagline,
	price,
	period,
	features,
	highlight,
	optional,
}: {
	name: string;
	tag: string;
	tagline: string;
	price: string;
	period: string;
	features: string[];
	highlight?: boolean;
	optional?: boolean;
}) {
	return (
		<div
			className="relative flex flex-col gap-3.5 rounded-2xl bg-white p-5"
			style={{
				border: highlight ? `2px solid ${BRAND.red}` : optional ? `1.5px dashed ${hexToRgba(BRAND.green, 0.5)}` : "1px solid #e5e5e5",
				boxShadow: highlight ? `0 10px 30px -12px ${hexToRgba(BRAND.red, 0.45)}` : undefined,
			}}
		>
			<span
				className="absolute -top-3 right-4 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[0.55rem] font-black uppercase tracking-wider"
				style={
					highlight
						? { backgroundColor: BRAND.red, color: "#fff" }
						: optional
							? { backgroundColor: BRAND.lime, color: BRAND.greenDeep }
							: { backgroundColor: BRAND.ink, color: "#fff" }
				}
			>
				{tag}
			</span>

			{/* altura fixa: o título pode quebrar em duas linhas sem desalinhar os preços entre os cards */}
			<div className="min-h-[4.4rem]">
				<h3 className="text-[0.92rem] font-black uppercase leading-tight tracking-tight text-neutral-900">{name}</h3>
				<p className="mt-0.5 text-[0.7rem] leading-snug text-neutral-500">{tagline}</p>
			</div>

			<div className="flex items-end gap-1">
				<span className="text-[1.6rem] font-black leading-none tracking-tight" style={{ color: optional ? BRAND.green : BRAND.red }}>
					{price}
				</span>
				<span className="text-[0.7rem] font-semibold text-neutral-400">{period}</span>
			</div>

			<div className="h-px w-full bg-neutral-100" />

			<ul className="flex flex-col gap-1.5">
				{features.map((feature) => (
					<li key={feature} className="flex items-start gap-2">
						<Check className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" style={{ color: BRAND.green }} />
						<span className="text-[0.72rem] leading-snug text-neutral-700">{feature}</span>
					</li>
				))}
			</ul>
		</div>
	);
}
