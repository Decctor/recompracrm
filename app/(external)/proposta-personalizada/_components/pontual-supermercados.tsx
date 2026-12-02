// Proposta comercial de uso único — Pontual Supermercados (5 lojas em Ituiutaba).
// Recorte de Pareto: só o envio de WhatsApp (reativação e fidelização) sobre o clube de
// ofertas que o Pontual já tem, com a inteligência de campanhas (RFM), implementação com
// treinamento presencial, o add-on de gestão de crescimento e o Display como bônus.
// Máximo de 5 folhas. Renderizada dentro do shell de impressão em ../page.tsx (A4).
// Não faz parte do produto.

import { BrandLogo } from "@/components/Brand/BrandLogo";
import { ARTHUR_WHATSAPP_NUMBER, LUCAS_WHATSAPP_NUMBER } from "@/config/internal-coms";
import {
	ArrowRight,
	BarChart3,
	BrainCircuit,
	CalendarClock,
	Check,
	Gift,
	GraduationCap,
	Megaphone,
	MonitorPlay,
	Newspaper,
	Plug,
	Printer,
	Repeat,
	ShieldCheck,
	Smartphone,
	Sparkles,
	Star,
	Tag,
	Target,
	Users,
} from "lucide-react";
import Image from "next/image";
import type { ComponentType, CSSProperties, ReactNode } from "react";
import { FaWhatsapp } from "react-icons/fa6";
import { Sheet, SheetFooter } from "./_shared";

// Ícones de lucide-react e react-icons (WhatsApp) no mesmo lugar.
type TIcon = ComponentType<{ className?: string; style?: CSSProperties }>;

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

const dotTexture = {
	backgroundImage: "radial-gradient(circle, #fff 1px, transparent 1px)",
	backgroundSize: "16px 16px",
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
const DISPLAY_MONTHLY_PRICE = 500;
const TOTAL_PAGES = 5;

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

/* -------------------------------------------------------------------------- */
/*  Proposta — Pontual Supermercados                                           */
/* -------------------------------------------------------------------------- */

export function PontualSupermercadosProposal() {
	return (
		<>
			<OverviewSheet />
			<IntelligenceSheet />
			<MessagesSheet />
			<InvestmentSheet />
			<DisplaySheet />
		</>
	);
}

/* -------------------------------------------------------------------------- */
/*  Primitivos locais                                                          */
/* -------------------------------------------------------------------------- */

function Eyebrow({ children, tone = "red" }: { children: ReactNode; tone?: "red" | "green" | "white" }) {
	const color = tone === "green" ? BRAND.green : tone === "white" ? "rgba(255,255,255,0.75)" : BRAND.red;
	return (
		<span className="text-[0.66rem] font-extrabold uppercase tracking-[0.26em]" style={{ color }}>
			{children}
		</span>
	);
}

function SectionLabel({ icon: Icon, text }: { icon: TIcon; text: string }) {
	return (
		<div className="mb-3 flex items-center gap-2.5">
			<div className="flex h-8 w-8 items-center justify-center rounded-xl" style={{ backgroundColor: hexToRgba(BRAND.red, 0.1), color: BRAND.red }}>
				<Icon className="h-4 w-4" />
			</div>
			<h2 className="text-base font-black uppercase leading-none tracking-tight text-neutral-900">{text}</h2>
		</div>
	);
}

/* Cabeçalho das folhas internas */
function PageHeader({ eyebrow, title, lead }: { eyebrow: string; title: ReactNode; lead: string }) {
	return (
		<div>
			<Eyebrow>{eyebrow}</Eyebrow>
			<h2 className="mt-2 max-w-3xl text-[2.1rem] font-black leading-[1.03] tracking-tight text-balance">{title}</h2>
			<p className="mt-2.5 max-w-2xl text-[0.92rem] leading-relaxed text-neutral-600">{lead}</p>
		</div>
	);
}

function CheckItem({ children }: { children: ReactNode }) {
	return (
		<li className="flex items-start gap-2">
			<Check className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" style={{ color: BRAND.green }} strokeWidth={3} />
			<span className="text-[0.74rem] leading-snug text-neutral-700">{children}</span>
		</li>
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

/* -------------------------------------------------------------------------- */
/*  1 · Visão geral — o clube já existe, falta o canal                         */
/* -------------------------------------------------------------------------- */

const FLOW_STEPS: { icon: TIcon; title: string; body: string }[] = [
	{ icon: Plug, title: "Vendas das 5 lojas", body: "Integramos o PDV: cada compra com CPF alimenta o histórico do cliente." },
	{ icon: BrainCircuit, title: "Inteligência RFM", body: "A base se segmenta sozinha e cada cliente cai na campanha certa." },
	{ icon: FaWhatsapp, title: "WhatsApp oficial", body: "A mensagem certa, no momento certo, pela API Oficial da Meta." },
	{ icon: Gift, title: "Ativação no clube", body: "O cliente ativa as ofertas do Clube Pontual e volta para a loja." },
];

function OverviewSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col gap-6 px-12 py-10">
				{/* Hero */}
				<div className="relative overflow-hidden rounded-3xl px-8 py-7 text-white" style={heroGradient}>
					<div className="absolute inset-0 opacity-[0.12]" style={dotTexture} />
					<div className="absolute right-0 top-0 h-full w-2" style={{ backgroundColor: BRAND.lime }} />
					<div className="relative z-10 flex items-start justify-between gap-4">
						<div className="relative h-9 w-28">
							<BrandLogo lockup="horizontal" tone="white" alt="RecompraCRM" fill className="object-contain object-left" />
						</div>
						<div className="flex flex-col items-end gap-1">
							<span className="rounded-full bg-white/10 px-3 py-1 text-[0.58rem] font-extrabold uppercase tracking-[0.2em] ring-1 ring-white/20">
								Proposta comercial
							</span>
							<span className="text-[0.62rem] font-semibold text-white/60">Dezembro de 2026 · válida por 15 dias</span>
						</div>
					</div>
					<div className="relative z-10 mt-6 flex items-center gap-5">
						<div className="drop-shadow-xl">
							<PontualSeal size={84} />
						</div>
						<div className="min-w-0">
							<p className="text-[0.62rem] font-bold uppercase tracking-[0.28em] text-white/75">Preparada para o Pontual Supermercados</p>
							<h1 className="mt-1 text-[1.95rem] font-black uppercase leading-[0.98] tracking-tight">
								O seu clube de ofertas,
								<br />
								<span style={{ color: BRAND.cream }}>falando com cada cliente</span>
							</h1>
							<p
								className="mt-2.5 inline-flex items-center gap-2 rounded-full px-3 py-1 text-[0.68rem] font-extrabold uppercase tracking-wide"
								style={{ backgroundColor: BRAND.lime, color: BRAND.greenDeep }}
							>
								<FaWhatsapp className="h-3.5 w-3.5" />
								Campanhas de reativação e fidelização no WhatsApp
							</p>
						</div>
					</div>
				</div>

				{/* Cenário */}
				<div>
					<Eyebrow>O ponto de partida</Eyebrow>
					<h2 className="mt-2 text-[1.85rem] font-black leading-[1.05] tracking-tight">
						O clube já existe. <span style={{ color: BRAND.red }}>Falta o canal.</span>
					</h2>
					<p className="mt-2.5 text-[0.9rem] leading-relaxed text-neutral-600">
						Em 37 anos o Pontual construiu o que ninguém compra pronto: cinco lojas, a confiança de Ituiutaba e um Clube de Ofertas com desconto no CPF. O
						que limita o resultado é o alcance — o app só fala com quem o abre, e os 37,6 mil seguidores do Instagram recebem o que o algoritmo deixa ver.{" "}
						<strong className="font-bold text-neutral-900">A gente não troca o clube: dá a ele o canal que faltava.</strong>
					</p>
				</div>

				{/* Pareto */}
				<div className="grid grid-cols-[auto_1fr] items-center gap-5 rounded-2xl px-6 py-5" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.14) }}>
					<div className="flex flex-col items-center leading-none" style={{ color: BRAND.green }}>
						<span className="text-[2.4rem] font-black tracking-tight">80/20</span>
						<span className="mt-1 text-[0.55rem] font-black uppercase tracking-[0.2em]">Pareto</span>
					</div>
					<p className="text-[0.84rem] leading-snug text-neutral-700">
						<strong className="font-black text-neutral-900">Focamos no que mais retorna.</strong> Em vez de um projeto grande, atacamos um único ponto:
						mandar, a cada cliente, a mensagem que o traz de volta — <strong>reativando quem sumiu</strong> e <strong>fidelizando quem já compra</strong>,
						sempre levando para as ofertas do clube que vocês já operam.
					</p>
				</div>

				{/* Como funciona */}
				<div>
					<SectionLabel icon={Repeat} text="Como funciona" />
					<div className="grid grid-cols-4 gap-3">
						{FLOW_STEPS.map((step, i) => (
							<div key={step.title} className="relative flex flex-col gap-2 rounded-2xl border border-neutral-200 bg-white p-4">
								<div className="flex items-center justify-between">
									<span
										className="flex h-7 w-7 items-center justify-center rounded-full text-[0.7rem] font-black text-white"
										style={{ backgroundColor: BRAND.red }}
									>
										{i + 1}
									</span>
									<step.icon className="h-4 w-4" style={{ color: BRAND.green }} />
								</div>
								<h4 className="text-[0.76rem] font-black uppercase leading-tight tracking-tight text-neutral-900">{step.title}</h4>
								<p className="text-[0.68rem] leading-snug text-neutral-600">{step.body}</p>
							</div>
						))}
					</div>
				</div>

				{/* Hoje × com a proposta */}
				<div className="mt-auto overflow-hidden rounded-2xl" style={{ backgroundColor: BRAND.surface }}>
					<div className="grid grid-cols-[1fr_auto_1fr] items-stretch">
						<div className="flex flex-col justify-center gap-1.5 px-6 py-5">
							<span className="text-[0.62rem] font-extrabold uppercase tracking-[0.2em] text-neutral-500">Hoje</span>
							<p className="text-[0.92rem] font-bold leading-snug text-neutral-500">
								As ofertas do clube existem, mas esperam o cliente abrir o app ou passar no caixa.
							</p>
						</div>
						<div className="flex items-center justify-center px-2" style={{ backgroundColor: hexToRgba(BRAND.red, 0.05) }}>
							<div className="flex h-9 w-9 items-center justify-center rounded-full text-white" style={{ backgroundColor: BRAND.red }}>
								<ArrowRight className="h-4 w-4" />
							</div>
						</div>
						<div className="flex flex-col justify-center gap-1.5 px-6 py-5" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.16) }}>
							<span className="text-[0.62rem] font-extrabold uppercase tracking-[0.2em]" style={{ color: BRAND.green }}>
								Com o RecompraCRM
							</span>
							<p className="text-[0.92rem] font-extrabold leading-snug text-neutral-900">
								As ofertas vão até o cliente, no WhatsApp — e cada real que voltar é medido por campanha.
							</p>
						</div>
					</div>
				</div>
			</div>
			<SheetFooter index={pageIndex(1)} label="Proposta · Pontual Supermercados" />
		</Sheet>
	);
}

/* -------------------------------------------------------------------------- */
/*  2 · Inteligência de campanhas (RFM)                                        */
/* -------------------------------------------------------------------------- */

const RFM_AXES: { letter: string; name: string; body: string }[] = [
	{ letter: "R", name: "Recência", body: "Há quanto tempo o cliente comprou pela última vez." },
	{ letter: "F", name: "Frequência", body: "Quantas vezes ele compra no período." },
	{ letter: "V", name: "Valor", body: "Quanto ele deixa no caixa ao longo do tempo." },
];

const RFM_PLAYBOOK = [
	{
		label: "Campeões",
		count: "1.240",
		bg: "#fb923c",
		text: "#0a0a0a",
		goal: "Reconhecer",
		campaign: "Ofertas do clube em primeira mão, antes de todo mundo",
	},
	{
		label: "Leais",
		count: "3.180",
		bg: "#4ade80",
		text: "#0a0a0a",
		goal: "Manter o ritmo",
		campaign: "Ofertas da semana e véspera da Segunda Extraordinária",
	},
	{
		label: "Em risco",
		count: "1.460",
		bg: "#facc15",
		text: "#0a0a0a",
		goal: "Reter",
		campaign: "Lembrete das ofertas ativas no CPF, no ciclo de cada um",
	},
	{
		label: "Prestes a dormir",
		count: "920",
		bg: "#ca8a04",
		text: "#fff",
		goal: "Reativar",
		campaign: "Convite para o Dia P, o dia mais barato do mês",
	},
	{ label: "Hibernando", count: "2.050", bg: "#c084fc", text: "#fff", goal: "Reativar", campaign: "Oferta forte de volta, com prazo curto" },
	{ label: "Perdidos", count: "2.610", bg: "#ef4444", text: "#fff", goal: "Resgatar", campaign: "“Sentimos sua falta” + o que mudou nas lojas" },
];

const INTELLIGENCE_EXTRAS: { icon: TIcon; title: string; body: string }[] = [
	{
		icon: Target,
		title: "Ciclo de compra de cada cliente",
		body: "Quem compra toda semana e quem vai ao mercado uma vez por mês não são tratados igual: o alerta de “sumiu” respeita o ritmo de cada um.",
	},
	{
		icon: CalendarClock,
		title: "Hora e frequência certas",
		body: "Envio no horário em que cada perfil mais lê e limite de mensagens por cliente — para o WhatsApp do Pontual nunca virar spam.",
	},
	{
		icon: BarChart3,
		title: "Retorno medido em reais",
		body: "A compra feita depois da mensagem é atribuída à campanha, com leitura incremental para separar o efeito real do acaso.",
	},
];

const FUNNEL_SUMMARY = [
	["Enviados", "4.200"],
	["Entregues", "96%"],
	["Lidos", "65%"],
	["Voltaram", "14%"],
] as const;

function IntelligenceSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col gap-6 px-12 py-10">
				<PageHeader
					eyebrow="Inteligência de campanhas"
					title={
						<>
							Quem recebe o quê, e quando: <span style={{ color: BRAND.red }}>quem decide são os dados.</span>
						</>
					}
					lead="Toda campanha parte da análise RFM da base do Pontual. Cada cliente é classificado pelo próprio comportamento de compra — e cada segmento tem um objetivo e uma mensagem diferentes."
				/>

				{/* R · F · V */}
				<div className="grid grid-cols-3 gap-3">
					{RFM_AXES.map((axis) => (
						<div key={axis.letter} className="flex items-start gap-3 rounded-2xl border border-neutral-200 bg-white p-4">
							<span
								className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl text-lg font-black text-white"
								style={{ backgroundColor: BRAND.red }}
							>
								{axis.letter}
							</span>
							<div className="min-w-0">
								<h4 className="text-[0.8rem] font-black uppercase tracking-tight text-neutral-900">{axis.name}</h4>
								<p className="mt-0.5 text-[0.72rem] leading-snug text-neutral-600">{axis.body}</p>
							</div>
						</div>
					))}
				</div>

				{/* Playbook por segmento */}
				<div>
					<SectionLabel icon={BrainCircuit} text="A base segmentada e o que cada grupo recebe" />
					<div className="overflow-hidden rounded-2xl border border-neutral-200">
						<div
							className="grid grid-cols-[1.25fr_0.9fr_2.2fr] gap-3 px-5 py-2.5 text-[0.56rem] font-black uppercase tracking-[0.18em] text-neutral-500"
							style={{ backgroundColor: BRAND.surface }}
						>
							<span>Segmento · clientes</span>
							<span>Objetivo</span>
							<span>Campanha no WhatsApp</span>
						</div>
						{RFM_PLAYBOOK.map((row) => (
							<div key={row.label} className="grid grid-cols-[1.25fr_0.9fr_2.2fr] items-center gap-3 border-t border-neutral-100 px-5 py-2.5">
								<div className="flex items-center gap-2">
									<span
										className="rounded-full px-2 py-0.5 text-[0.58rem] font-black uppercase tracking-wide"
										style={{ backgroundColor: row.bg, color: row.text }}
									>
										{row.label}
									</span>
									<span className="text-[0.78rem] font-black tabular-nums text-neutral-900">{row.count}</span>
								</div>
								<span className="text-[0.74rem] font-bold" style={{ color: BRAND.green }}>
									{row.goal}
								</span>
								<span className="text-[0.74rem] leading-snug text-neutral-700">{row.campaign}</span>
							</div>
						))}
					</div>
					<p className="mt-2 text-[0.64rem] text-neutral-400">
						Quantidades ilustrativas — a matriz real sai do histórico de vendas das 5 lojas na implementação.
					</p>
				</div>

				{/* Além do RFM */}
				<div className="grid grid-cols-3 gap-3">
					{INTELLIGENCE_EXTRAS.map((item) => (
						<div key={item.title} className="flex flex-col gap-2 rounded-2xl p-4" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.12) }}>
							<item.icon className="h-5 w-5" style={{ color: BRAND.green }} />
							<h4 className="text-[0.78rem] font-black leading-tight text-neutral-900">{item.title}</h4>
							<p className="text-[0.7rem] leading-snug text-neutral-600">{item.body}</p>
						</div>
					))}
				</div>

				{/* Funil */}
				<div className="mt-auto flex items-center gap-5 rounded-2xl px-6 py-4 text-white" style={heroGradient}>
					<div className="flex flex-col leading-none">
						<span className="text-[0.56rem] font-black uppercase tracking-[0.2em] text-white/70">Exemplo · campanha “Em risco”</span>
						<span className="mt-1.5 text-[1.6rem] font-black tabular-nums">R$ 48.380</span>
						<span className="mt-1 text-[0.64rem] font-semibold text-white/75">em vendas atribuídas</span>
					</div>
					<div className="grid flex-1 grid-cols-4 gap-2">
						{FUNNEL_SUMMARY.map(([label, value]) => (
							<div key={label} className="rounded-xl bg-white/10 px-3 py-2 ring-1 ring-white/15">
								<span className="block text-[0.54rem] font-black uppercase tracking-wide text-white/70">{label}</span>
								<span className="text-[1rem] font-black tabular-nums">{value}</span>
							</div>
						))}
					</div>
				</div>
			</div>
			<SheetFooter index={pageIndex(2)} label="Inteligência de campanhas" />
		</Sheet>
	);
}

/* -------------------------------------------------------------------------- */
/*  3 · As mensagens                                                           */
/* -------------------------------------------------------------------------- */

type TMessageExample = {
	segment: string;
	segmentBg: string;
	segmentText: string;
	trigger: string;
	body: ReactNode;
	button: string;
};

const REACTIVATION_MESSAGES: TMessageExample[] = [
	{
		segment: "Em risco",
		segmentBg: "#facc15",
		segmentText: "#0a0a0a",
		trigger: "Passou do ciclo habitual de compra",
		body: (
			<>
				Oi, <strong>Ana Paula</strong>! 👋 Sentimos sua falta aqui no Pontual. As ofertas do seu <strong>Clube Pontual</strong> desta semana já estão
				liberadas — tem contrafilé, café e sabão em pó com preço de clube. É só ativar no app e informar o CPF no caixa. 🛒
			</>
		),
		button: "Ativar minhas ofertas",
	},
	{
		segment: "Hibernando",
		segmentBg: "#c084fc",
		segmentText: "#fff",
		trigger: "Mais de 60 dias sem comprar",
		body: (
			<>
				Oi, <strong>Carlos</strong>! Faz tempo que você não aparece 😢 Neste sábado é <strong>Dia P</strong>, o dia mais barato do mês, em todas as lojas.
				Ative as ofertas do clube antes de vir — o desconto entra direto no seu CPF.
			</>
		),
		button: "Ver ofertas do Dia P",
	},
	{
		segment: "Perdidos",
		segmentBg: "#ef4444",
		segmentText: "#fff",
		trigger: "Mais de 120 dias sem comprar",
		body: (
			<>
				Oi, <strong>Márcia</strong>! Aqui é do Pontual 🙂 Muita coisa nova desde a sua última visita. Que tal voltar pra conferir? Suas ofertas do{" "}
				<strong>Clube Pontual</strong> valem em qualquer uma das 5 lojas.
			</>
		),
		button: "Ver minhas ofertas",
	},
];

const LOYALTY_MESSAGES: TMessageExample[] = [
	{
		segment: "Campeões",
		segmentBg: "#fb923c",
		segmentText: "#0a0a0a",
		trigger: "Toda segunda, antes de todo mundo",
		body: (
			<>
				<strong>Ana Paula</strong>, você está entre os clientes mais fiéis do Pontual 💚 Por isso recebe primeiro: as ofertas do clube da semana já estão
				no app. Algumas acabam rápido!
			</>
		),
		button: "Ativar agora",
	},
	{
		segment: "Leais",
		segmentBg: "#4ade80",
		segmentText: "#0a0a0a",
		trigger: "Véspera da Segunda Extraordinária",
		body: (
			<>
				Amanhã é <strong>Segunda Extraordinária</strong> no Pontual! 🔥 Hortifrúti e açougue com preço de clube o dia todo. Ative as ofertas hoje e é só
				informar o CPF no caixa.
			</>
		),
		button: "Ver ofertas de amanhã",
	},
	{
		segment: "Aniversário",
		segmentBg: BRAND.red,
		segmentText: "#fff",
		trigger: "No dia do aniversário",
		body: (
			<>
				Feliz aniversário, <strong>Roberto</strong>! 🎉 O Pontual separou um presente no seu <strong>Clube Pontual</strong>: ative a oferta de aniversário
				e aproveite em qualquer loja até domingo.
			</>
		),
		button: "Ativar meu presente",
	},
];

function MessagesSheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col gap-5 px-12 py-10">
				<PageHeader
					eyebrow="As mensagens"
					title={
						<>
							Cada mensagem tem um motivo — <span style={{ color: BRAND.red }}>e leva o cliente às ofertas do clube.</span>
						</>
					}
					lead="Exemplos das campanhas que rodam sozinhas, todos os dias. As ofertas vêm do Clube Pontual que vocês já operam; a mensagem faz o cliente ativá-las e voltar à loja."
				/>

				<MessageGroupTitle icon={Megaphone} title="Reativação" subtitle="Trazer de volta quem sumiu" />
				<div className="grid grid-cols-3 gap-3">
					{REACTIVATION_MESSAGES.map((message) => (
						<MessageCard key={message.segment} message={message} />
					))}
				</div>

				<MessageGroupTitle icon={Star} title="Fidelização" subtitle="Manter quem já compra comprando mais" />
				<div className="grid grid-cols-3 gap-3">
					{LOYALTY_MESSAGES.map((message) => (
						<MessageCard key={message.segment} message={message} />
					))}
				</div>

				<div
					className="mt-auto flex items-start gap-3 rounded-xl px-5 py-3.5"
					style={{ backgroundColor: hexToRgba(BRAND.green, 0.05), border: `1px dashed ${hexToRgba(BRAND.green, 0.35)}` }}
				>
					<ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0" style={{ color: BRAND.green }} />
					<p className="text-[0.74rem] leading-snug text-neutral-700">
						<strong>Pelo número oficial do Pontual.</strong> Mensagens aprovadas pela Meta (API Oficial), no tom da marca, com o nome de cada cliente e
						opt-out em toda mensagem — sem risco de bloqueio do número.
					</p>
				</div>
			</div>
			<SheetFooter index={pageIndex(3)} label="As mensagens" />
		</Sheet>
	);
}

function MessageGroupTitle({ icon: Icon, title, subtitle }: { icon: TIcon; title: string; subtitle: string }) {
	return (
		<div className="-mb-1 flex items-center gap-2.5">
			<span className="flex h-7 w-7 items-center justify-center rounded-lg text-white" style={{ backgroundColor: BRAND.red }}>
				<Icon className="h-3.5 w-3.5" />
			</span>
			<h3 className="text-[0.9rem] font-black uppercase tracking-tight text-neutral-900">{title}</h3>
			<span className="text-[0.74rem] text-neutral-500">· {subtitle}</span>
		</div>
	);
}

function MessageCard({ message }: { message: TMessageExample }) {
	return (
		<div className="flex flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white">
			{/* gatilho */}
			<div className="flex flex-col gap-1 px-3.5 py-2.5">
				<span
					className="w-fit rounded-full px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-wide"
					style={{ backgroundColor: message.segmentBg, color: message.segmentText }}
				>
					{message.segment}
				</span>
				<span className="text-[0.62rem] font-semibold leading-tight text-neutral-500">Gatilho: {message.trigger}</span>
			</div>

			{/* conversa */}
			<div className="flex flex-1 flex-col px-3 pb-3 pt-2.5" style={{ backgroundColor: "#efe7dd" }}>
				<div className="mb-2 flex items-center gap-1.5">
					<PontualSeal size={16} />
					<span className="text-[0.58rem] font-bold text-neutral-600">Pontual Supermercados</span>
					<FaWhatsapp className="ml-auto h-3 w-3" style={{ color: "#25D366" }} />
				</div>
				<div className="flex flex-1 flex-col overflow-hidden rounded-xl rounded-tl-sm bg-white shadow-sm">
					<p className="flex-1 px-3 py-2.5 text-[0.68rem] leading-snug text-neutral-800">{message.body}</p>
					<div className="border-t border-neutral-100 py-1.5 text-center text-[0.64rem] font-bold" style={{ color: "#0B8FD8" }}>
						{message.button}
					</div>
				</div>
			</div>
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/*  4 · Implementação, treinamento e investimento                              */
/* -------------------------------------------------------------------------- */

const IMPLEMENTATION_STEPS = [
	"Integração das vendas das 5 lojas e importação do histórico",
	"Número na API Oficial da Meta e mensagens aprovadas",
	"Régua de reativação e fidelização desenhada com vocês",
	"Treinamento presencial das equipes, para pedir o CPF em toda venda",
];

function InvestmentSheet() {
	const platformMonthly = PLATFORM_PRICE_PER_UNIT * UNITS;
	const addonMonthly = GROWTH_ADDON_PRICE_PER_UNIT * UNITS;

	return (
		<Sheet>
			<div className="flex flex-1 flex-col gap-5 px-12 py-10">
				{/* Implementação e treinamento */}
				<div>
					<SectionLabel icon={GraduationCap} text="Implementação e treinamento" />
					<div className="grid grid-cols-[0.8fr_1.2fr] items-stretch gap-5">
						<figure className="relative overflow-hidden rounded-2xl shadow-lg">
							<Image
								src={TRAINING_PHOTO_SRC}
								alt="Convenção de Vendas Fran Farma 2026, realizada pelo RecompraCRM"
								width={960}
								height={1280}
								className="h-[250px] w-full object-cover object-[50%_32%]"
							/>
							<figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-3.5 pb-3 pt-8 text-white">
								<span
									className="rounded-full px-2 py-0.5 text-[0.52rem] font-black uppercase tracking-wider"
									style={{ backgroundColor: BRAND.lime, color: BRAND.greenDeep }}
								>
									Treinamento real
								</span>
								<span className="mt-1 block text-[0.62rem] font-bold leading-snug">
									Convenção de Vendas Fran Farma 2026 · Santa Vitória (MG) · realização RecompraCRM
								</span>
							</figcaption>
						</figure>
						<div className="flex flex-col gap-3">
							<p className="text-[0.82rem] leading-relaxed text-neutral-700">
								A mensagem só alcança quem deixou o CPF e o WhatsApp no caixa. Por isso a implementação vai além do sistema: levamos o treinamento até a
								equipe, como fizemos na convenção de vendas da Fran Farma.
							</p>
							<ol className="flex flex-col gap-2">
								{IMPLEMENTATION_STEPS.map((step, i) => (
									<li key={step} className="flex items-start gap-2.5">
										<span
											className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[0.6rem] font-black text-white"
											style={{ backgroundColor: BRAND.red }}
										>
											{i + 1}
										</span>
										<span className="text-[0.76rem] leading-snug text-neutral-700">{step}</span>
									</li>
								))}
							</ol>
						</div>
					</div>
				</div>

				{/* Investimento */}
				<div>
					<SectionLabel icon={BarChart3} text="Investimento" />
					<div className="grid grid-cols-3 items-stretch gap-3.5">
						<InvestmentCard
							name="Implementação e treinamento"
							tag="Pagamento único"
							price={formatBRL(IMPLEMENTATION_FEE, { cents: false })}
							period="único"
							features={["Integração das 5 lojas", "WhatsApp API Oficial", "Régua de campanhas", "Treinamento presencial"]}
						/>
						<InvestmentCard
							name="Plataforma"
							tag="Mensal · por unidade"
							price={formatBRL(PLATFORM_PRICE_PER_UNIT)}
							period="/mês"
							highlight
							features={["Inteligência RFM da base", "Reativação e fidelização automáticas", "Retorno em reais por campanha", "Suporte por WhatsApp"]}
						/>
						<InvestmentCard
							name="Gestão de crescimento"
							tag="Add-on · por unidade"
							price={formatBRL(GROWTH_ADDON_PRICE_PER_UNIT)}
							period="/mês"
							optional
							features={["Calendário mensal de campanhas", "Criação e disparo por nós", "Relatório mensal de resultado", "Ajuste contínuo da régua"]}
						/>
					</div>
				</div>

				{/* Resumo para as 5 lojas */}
				<div className="overflow-hidden rounded-2xl border border-neutral-200">
					<div className="flex items-center justify-between px-5 py-2.5" style={{ backgroundColor: BRAND.surface }}>
						<span className="text-[0.66rem] font-black uppercase tracking-[0.18em] text-neutral-600">Para as {UNITS} lojas de Ituiutaba</span>
						<span className="text-[0.62rem] font-semibold text-neutral-500">{STORES.join(" · ")}</span>
					</div>
					<SummaryRow label="Implementação e treinamento" detail="uma vez, para toda a rede" value={formatBRL(IMPLEMENTATION_FEE, { cents: false })} />
					<SummaryRow label="Plataforma" detail={`${UNITS} × ${formatBRL(PLATFORM_PRICE_PER_UNIT)}`} value={`${formatBRL(platformMonthly)}/mês`} />
					<SummaryRow
						label="Gestão de crescimento (add-on)"
						detail={`${UNITS} × ${formatBRL(GROWTH_ADDON_PRICE_PER_UNIT)}`}
						value={`${formatBRL(addonMonthly)}/mês`}
					/>
					<div className="flex items-center justify-between px-5 py-3" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.14) }}>
						<span className="text-[0.8rem] font-black text-neutral-900">Mensalidade com gestão de crescimento</span>
						<span className="text-base font-black tabular-nums" style={{ color: BRAND.red }}>
							{formatBRL(platformMonthly + addonMonthly)}/mês
						</span>
					</div>
				</div>

				{/* Notas */}
				<div className="mt-auto grid grid-cols-2 gap-3">
					<NoteBox icon={ShieldCheck}>
						<strong>Sem surpresa.</strong> Implementação cobrada uma única vez. Mensalidade por unidade ativa, sem fidelidade — a loja de Uberlândia entra
						pelo mesmo valor quando vocês quiserem.
					</NoteBox>
					<NoteBox icon={FaWhatsapp}>
						<strong>Envio do WhatsApp à parte.</strong> A Meta cobra por mensagem entregue, direto na conta do Pontual — sem margem nossa e sem limite de
						envios.
					</NoteBox>
				</div>
			</div>
			<SheetFooter index={pageIndex(4)} label="Implementação e investimento" />
		</Sheet>
	);
}

function NoteBox({ icon: Icon, children }: { icon: TIcon; children: ReactNode }) {
	return (
		<div
			className="flex items-start gap-3 rounded-xl px-4 py-3"
			style={{ backgroundColor: hexToRgba(BRAND.green, 0.05), border: `1px dashed ${hexToRgba(BRAND.green, 0.35)}` }}
		>
			<Icon className="mt-0.5 h-4 w-4 flex-shrink-0" style={{ color: BRAND.green }} />
			<p className="text-[0.7rem] leading-snug text-neutral-700">{children}</p>
		</div>
	);
}

function SummaryRow({ label, detail, value }: { label: string; detail: string; value: string }) {
	return (
		<div className="flex items-center justify-between border-t border-neutral-100 px-5 py-2">
			<div className="flex items-baseline gap-2">
				<span className="text-[0.78rem] font-bold text-neutral-800">{label}</span>
				<span className="text-[0.66rem] text-neutral-500">{detail}</span>
			</div>
			<span className="text-[0.84rem] font-black tabular-nums text-neutral-900">{value}</span>
		</div>
	);
}

function InvestmentCard({
	name,
	tag,
	price,
	period,
	features,
	highlight,
	optional,
}: {
	name: string;
	tag: string;
	price: string;
	period: string;
	features: string[];
	highlight?: boolean;
	optional?: boolean;
}) {
	return (
		<div
			className="relative flex flex-col gap-3 rounded-2xl bg-white px-4 pb-4 pt-5"
			style={{
				border: highlight ? `2px solid ${BRAND.red}` : optional ? `1.5px dashed ${hexToRgba(BRAND.green, 0.5)}` : "1px solid #e5e5e5",
				boxShadow: highlight ? `0 10px 30px -12px ${hexToRgba(BRAND.red, 0.45)}` : undefined,
			}}
		>
			<span
				className="absolute -top-2.5 right-3.5 rounded-full px-2.5 py-0.5 text-[0.52rem] font-black uppercase tracking-wider"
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
			<h3 className="min-h-[2.1rem] text-[0.82rem] font-black uppercase leading-tight tracking-tight text-neutral-900">{name}</h3>

			<div className="flex items-end gap-1">
				<span className="text-[1.45rem] font-black leading-none tracking-tight" style={{ color: optional ? BRAND.green : BRAND.red }}>
					{price}
				</span>
				<span className="text-[0.66rem] font-semibold text-neutral-400">{period}</span>
			</div>

			<div className="h-px w-full bg-neutral-100" />

			<ul className="flex flex-col gap-1.5">
				{features.map((feature) => (
					<CheckItem key={feature}>{feature}</CheckItem>
				))}
			</ul>
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/*  5 · Display — bônus                                                        */
/* -------------------------------------------------------------------------- */

const DISPLAY_FORMATS: { icon: TIcon; title: string; body: string }[] = [
	{ icon: Newspaper, title: "Encarte A4", body: "O tabloide de ofertas pronto para a gráfica, em PDF." },
	{ icon: Tag, title: "Cartaz e stopper de gôndola", body: "Preço e oferta na gôndola, no padrão visual do Pontual." },
	{ icon: Smartphone, title: "Stories, feed e WhatsApp", body: "As mesmas ofertas para as redes e para as campanhas." },
	{ icon: MonitorPlay, title: "TV, totem e vídeo", body: "Telas da loja e vídeos de ofertas para stories e reels." },
];

const DISPLAY_REASONS: { icon: TIcon; title: string; body: string }[] = [
	{ icon: Sparkles, title: "Sem fila no designer", body: "A peça sai na hora, sem briefing e sem esperar a agência." },
	{ icon: Printer, title: "Padrão em todas as lojas", body: "Os cinco bairros com a mesma identidade, na gôndola e na tela." },
	{ icon: FaWhatsapp, title: "A mesma oferta no WhatsApp", body: "A arte que vai para a loja vai também na campanha do clube." },
];

function DisplaySheet() {
	return (
		<Sheet>
			<div className="flex flex-1 flex-col gap-5 px-12 py-10">
				<PageHeader
					eyebrow="Proposta complementar · Display"
					title={
						<>
							As ofertas da semana viram arte <span style={{ color: BRAND.red }}>em minutos.</span>
						</>
					}
					lead="O Display é o nosso app de merchandising e trade marketing: a partir da lista de ofertas, ele gera as peças do Pontual — da gôndola ao Instagram — com a marca, as fotos dos produtos e os preços já no lugar."
				/>

				{/* Formatos + mock de peças */}
				<div className="grid grid-cols-2 items-stretch gap-5">
					<div className="grid grid-cols-2 gap-3">
						{DISPLAY_FORMATS.map((format) => (
							<div key={format.title} className="flex flex-col gap-2 rounded-2xl border border-neutral-200 bg-white p-3.5">
								<span
									className="flex h-8 w-8 items-center justify-center rounded-lg"
									style={{ backgroundColor: hexToRgba(BRAND.red, 0.1), color: BRAND.red }}
								>
									<format.icon className="h-4 w-4" />
								</span>
								<h4 className="text-[0.74rem] font-black leading-tight text-neutral-900">{format.title}</h4>
								<p className="text-[0.66rem] leading-snug text-neutral-600">{format.body}</p>
							</div>
						))}
					</div>
					<DisplayPiecesMock />
				</div>

				{/* Por que junto */}
				<div className="grid grid-cols-3 gap-3">
					{DISPLAY_REASONS.map((item) => (
						<div key={item.title} className="flex items-start gap-2.5 rounded-2xl p-3.5" style={{ backgroundColor: hexToRgba(BRAND.lime, 0.12) }}>
							<item.icon className="mt-0.5 h-4 w-4 flex-shrink-0" style={{ color: BRAND.green }} />
							<div>
								<h4 className="text-[0.74rem] font-black leading-tight text-neutral-900">{item.title}</h4>
								<p className="mt-0.5 text-[0.66rem] leading-snug text-neutral-600">{item.body}</p>
							</div>
						</div>
					))}
				</div>

				{/* Preço + bônus */}
				<div className="grid grid-cols-[0.85fr_1.15fr] items-stretch gap-4">
					<div className="flex flex-col justify-center gap-1 rounded-2xl border border-neutral-200 bg-white px-5 py-4">
						<span className="text-[0.58rem] font-black uppercase tracking-[0.2em] text-neutral-500">Display · rede Pontual</span>
						<div className="flex items-end gap-1">
							<span className="text-[1.9rem] font-black leading-none tracking-tight" style={{ color: BRAND.ink }}>
								{formatBRL(DISPLAY_MONTHLY_PRICE)}
							</span>
							<span className="mb-0.5 text-[0.7rem] font-semibold text-neutral-400">/mês</span>
						</div>
						<span className="text-[0.68rem] leading-snug text-neutral-500">Contratado separadamente.</span>
					</div>
					<div
						className="relative flex items-center gap-4 overflow-hidden rounded-2xl px-5 py-4"
						style={{ backgroundColor: hexToRgba(BRAND.lime, 0.2), border: `2px solid ${BRAND.lime}` }}
					>
						<span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl text-white" style={{ backgroundColor: BRAND.green }}>
							<Gift className="h-6 w-6" />
						</span>
						<div>
							<span className="text-[0.58rem] font-black uppercase tracking-[0.2em]" style={{ color: BRAND.green }}>
								Bônus
							</span>
							<p className="text-[0.86rem] font-black leading-snug text-neutral-900">
								Fechando o RecompraCRM nas {UNITS} lojas, o Display vai junto — sem custo.
							</p>
							<p className="mt-0.5 text-[0.68rem] leading-snug text-neutral-600">Enquanto as campanhas de WhatsApp rodarem em toda a rede.</p>
						</div>
					</div>
				</div>

				{/* Fechamento */}
				<div className="relative mt-auto overflow-hidden rounded-3xl px-7 py-5 text-white" style={heroGradient}>
					<div className="absolute inset-0 opacity-[0.12]" style={dotTexture} />
					<div className="absolute right-0 top-0 h-full w-2" style={{ backgroundColor: BRAND.lime }} />
					<div className="relative z-10 flex flex-col gap-3">
						<div className="flex items-center gap-2">
							<Users className="h-5 w-5" />
							<h2 className="text-lg font-black uppercase leading-tight tracking-tight">Vamos colocar o clube do Pontual no WhatsApp</h2>
						</div>
						<p className="max-w-xl text-[0.78rem] leading-relaxed opacity-90">
							O clube e as ofertas vocês já têm. Chame a gente no WhatsApp: marcamos o diagnóstico da base e, na implementação, já saímos com as primeiras
							campanhas de reativação no ar.
						</p>
						<div className="flex flex-wrap gap-3">
							{SUPPORT_CONTACTS.map((contact) => (
								<a
									key={contact.name}
									href={`https://wa.me/${contact.whatsapp}?text=${encodeURIComponent(WHATSAPP_MESSAGE)}`}
									target="_blank"
									rel="noopener noreferrer"
									className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-[0.76rem] font-bold text-neutral-900 shadow-sm transition-transform hover:scale-[1.02] print:pointer-events-none"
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
			<SheetFooter index={pageIndex(5)} label="Display · bônus" />
		</Sheet>
	);
}

/* Mock de peças geradas: um encarte e um story lado a lado */
const MOCK_OFFERS = [
	{ name: "Contrafilé", unit: "kg", price: "39,90" },
	{ name: "Café 500 g", unit: "un", price: "17,98" },
	{ name: "Arroz 5 kg", unit: "un", price: "24,90" },
	{ name: "Sabão em pó 1,6 kg", unit: "un", price: "19,49" },
];

function DisplayPiecesMock() {
	return (
		<div className="relative flex items-center justify-center gap-3 rounded-2xl p-4" style={{ backgroundColor: BRAND.surface }}>
			{/* encarte */}
			<div className="w-[58%] overflow-hidden rounded-lg bg-white shadow-xl ring-1 ring-black/5">
				<div className="flex items-center gap-1.5 px-2.5 py-2 text-white" style={heroGradient}>
					<PontualSeal size={18} />
					<span className="text-[0.56rem] font-black uppercase tracking-wide">Ofertas da semana</span>
				</div>
				<div className="grid grid-cols-2 gap-1.5 p-2">
					{MOCK_OFFERS.map((offer) => (
						<div key={offer.name} className="flex flex-col gap-0.5 rounded-md p-1.5" style={{ backgroundColor: hexToRgba(BRAND.cream, 0.7) }}>
							<div className="h-6 rounded" style={{ backgroundColor: hexToRgba(BRAND.green, 0.12) }} />
							<span className="text-[0.46rem] font-bold leading-tight text-neutral-800">{offer.name}</span>
							<span className="text-[0.7rem] font-black leading-none" style={{ color: BRAND.red }}>
								R$ {offer.price}
								<span className="text-[0.4rem] font-bold text-neutral-500"> /{offer.unit}</span>
							</span>
						</div>
					))}
				</div>
				<div className="px-2 py-1 text-center text-[0.42rem] font-bold text-white" style={{ backgroundColor: BRAND.green }}>
					Válido nas 5 lojas · Ofertas do Clube Pontual no CPF
				</div>
			</div>
			{/* story */}
			<div className="flex w-[30%] flex-col overflow-hidden rounded-xl shadow-xl ring-4 ring-neutral-900" style={heroGradient}>
				<div className="flex items-center justify-center pt-3">
					<PontualSeal size={22} />
				</div>
				<span className="mt-2 text-center text-[0.5rem] font-black uppercase tracking-wide text-white">Dia P</span>
				<div className="mx-2 mt-2 rounded-md bg-white p-1.5 text-center">
					<div className="mx-auto h-8 w-full rounded" style={{ backgroundColor: hexToRgba(BRAND.green, 0.12) }} />
					<span className="mt-1 block text-[0.44rem] font-bold text-neutral-800">Contrafilé</span>
					<span className="block text-[0.72rem] font-black" style={{ color: BRAND.red }}>
						R$ 39,90
					</span>
				</div>
				<span
					className="mx-2 mb-3 mt-2 rounded-full py-0.5 text-center text-[0.42rem] font-black uppercase"
					style={{ backgroundColor: BRAND.lime, color: BRAND.greenDeep }}
				>
					Só neste sábado
				</span>
			</div>
		</div>
	);
}
