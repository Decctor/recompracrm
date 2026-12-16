import { BrandLogo } from "@/components/Brand/BrandLogo";
import { SUBSCRIPTION_SUPPORT_WHATSAPP_URL } from "@/components/Subscription/support";
import { Button } from "@/components/ui/button";
import { formatToMoney } from "@/lib/formatting";
import type { TSubscriptionCheckoutLinkSituation } from "@/lib/subscriptions/checkout-link-situation";
import { describeSubscriptionCheckoutLinkSelection, resolveSubscriptionCheckoutLinkByToken } from "@/lib/subscriptions/checkout-links";
import { Check, CheckCircle2, Clock, LockKeyhole } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { FaWhatsapp } from "react-icons/fa6";
import { SubscriptionCheckoutLinkButton } from "../_components/SubscriptionCheckoutLinkButton";

// ============================================================================
// Link de assinatura (lib/subscriptions/checkout-links.ts). Acesso pelo token bruto na URL, resolvido
// por hash. A página só mostra o plano e decide pela situação da assinatura; o checkout do Stripe nasce
// no clique (SubscriptionCheckoutLinkButton). Dinâmica de propósito: o estado muda com o webhook.
// ============================================================================

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
	title: "Assinatura RecompraCRM",
	robots: { index: false, follow: false },
	referrer: "no-referrer",
};

function Shell({ children }: { children: React.ReactNode }) {
	return (
		<main className="min-h-dvh bg-muted/30 px-4 py-8 sm:py-14">
			<div className="mx-auto flex w-full max-w-md flex-col gap-6">
				<div className="flex items-center justify-center gap-2">
					{/* icon-badge funciona nos dois temas; o lockup com texto colorido some no escuro. */}
					<BrandLogo lockup="icon-badge" tone="color" className="h-8 w-8 object-contain" priority />
					<span className="text-sm font-bold tracking-tight">RecompraCRM</span>
				</div>
				<div className="text-numeric flex w-full flex-col gap-6 rounded-3xl border bg-background p-5 shadow-sm sm:p-8">{children}</div>
			</div>
		</main>
	);
}

function SupportLink() {
	return (
		<Button asChild variant="outline" className="w-full">
			<a href={SUBSCRIPTION_SUPPORT_WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
				<FaWhatsapp className="h-4 w-4 text-green-600" />
				FALAR COM A EQUIPE
			</a>
		</Button>
	);
}

function SignInLink() {
	return (
		<Button asChild className="w-full">
			<Link href="/auth/signin">ENTRAR NO RECOMPRACRM</Link>
		</Button>
	);
}

function StatusMessage({ icon, title, children }: { icon?: React.ReactNode; title: string; children: React.ReactNode }) {
	return (
		<div className="flex flex-col gap-2" role="status">
			<p className="flex items-center gap-2 text-base font-semibold">
				{icon}
				{title}
			</p>
			<div className="text-sm text-muted-foreground">{children}</div>
		</div>
	);
}

type TClosedSituation = Exclude<TSubscriptionCheckoutLinkSituation, "ASSINAR">;

function ClosedSituation({ situacao }: { situacao: TClosedSituation }) {
	switch (situacao) {
		case "ASSINATURA_ATIVA":
			return (
				<>
					<StatusMessage icon={<CheckCircle2 className="size-5 text-green-600" />} title="Sua assinatura está ativa">
						Não há nada a pagar por aqui. Para trocar de plano ou de forma de pagamento, entre no app e use o botão do plano na barra lateral.
					</StatusMessage>
					<SignInLink />
				</>
			);
		case "PAGAMENTO_PENDENTE":
			return (
				<>
					<StatusMessage icon={<Clock className="size-5 text-amber-600" />} title="Há um pagamento pendente">
						Sua assinatura já existe, mas a última cobrança não foi paga. Entre no app e regularize pelo botão do plano na barra lateral, sem criar uma
						assinatura nova.
					</StatusMessage>
					<SignInLink />
					<SupportLink />
				</>
			);
		case "PAGAMENTO_EM_PROCESSAMENTO":
			return (
				<>
					<StatusMessage icon={<Clock className="size-5 text-amber-600" />} title="Pagamento aguardando compensação">
						O pagamento da sua assinatura já foi emitido. Assim que ele compensar, a assinatura é ativada sozinha. O boleto também foi enviado por e-mail.
					</StatusMessage>
					<SupportLink />
				</>
			);
		case "COBRANCA_MANUAL":
			return (
				<>
					<StatusMessage title="Cobrança pela nossa equipe">
						A assinatura desta loja é cobrada diretamente pela equipe RecompraCRM. Fale com a gente para pagar ou alterar o plano.
					</StatusMessage>
					<SupportLink />
				</>
			);
		case "EXPIRADO":
			return (
				<>
					<StatusMessage title="Este link expirou">Fale com a equipe RecompraCRM para receber um novo.</StatusMessage>
					<SupportLink />
				</>
			);
		case "INDISPONIVEL":
			return (
				<>
					<StatusMessage title="Link indisponível">Este link não está mais disponível. Fale com a equipe RecompraCRM.</StatusMessage>
					<SupportLink />
				</>
			);
	}
}

export default async function SubscriptionCheckoutLinkPage({
	params,
	searchParams,
}: {
	params: Promise<{ token: string }>;
	searchParams: Promise<{ checkout?: string }>;
}) {
	const [{ token }, { checkout }] = await Promise.all([params, searchParams]);
	const resolved = await resolveSubscriptionCheckoutLinkByToken({ token });

	if (!resolved || resolved.organization.dealId) {
		return (
			<Shell>
				<ClosedSituation situacao="INDISPONIVEL" />
			</Shell>
		);
	}

	const { link, organization, situacao } = resolved;
	const resumo = describeSubscriptionCheckoutLinkSelection(link);
	const periodo = resumo.ciclo === "ANUAL" ? "ano" : "mês";
	// Volta do Stripe antes do webhook: o pagamento existe, a organização ainda não sabe.
	const returnedFromCheckout = checkout === "sucesso" && situacao === "ASSINAR";

	return (
		<Shell>
			<header className="flex items-center gap-3">
				{organization.logoUrl ? (
					<Image unoptimized width={48} height={48} className="h-12 w-12 shrink-0 rounded-lg object-contain" src={organization.logoUrl} alt="" />
				) : null}
				<div className="min-w-0">
					<p className="text-sm text-muted-foreground">Assinatura do RecompraCRM para</p>
					<h1 className="break-words text-xl font-semibold">{organization.nome}</h1>
				</div>
			</header>

			{situacao === "ASSINAR" ? (
				<>
					<div className="flex flex-col gap-1 border-y py-5">
						<p className="text-sm font-medium text-muted-foreground">
							Plano {resumo.plano.nome} · {resumo.ciclo === "ANUAL" ? "anual" : "mensal"}
						</p>
						<p className="text-3xl font-extrabold">
							{formatToMoney(resumo.valorTotal)}
							<span className="text-base font-medium text-muted-foreground">/{periodo}</span>
						</p>
						{resumo.adicionais.length > 0 ? (
							<ul className="mt-2 flex flex-col gap-1 text-sm">
								<li className="flex justify-between gap-3">
									<span>Plano {resumo.plano.nome}</span>
									<span className="shrink-0">{formatToMoney(resumo.valorPlano)}</span>
								</li>
								{resumo.adicionais.map((addon) => (
									<li key={addon.chave} className="flex justify-between gap-3">
										<span>{addon.nome}</span>
										<span className="shrink-0">{addon.valor !== null ? formatToMoney(addon.valor) : "—"}</span>
									</li>
								))}
							</ul>
						) : null}
					</div>

					{resumo.recursos.length > 0 ? (
						<ul className="flex flex-col gap-2 text-sm">
							{resumo.recursos.map((recurso) => (
								<li key={recurso} className="flex gap-2">
									<Check className="mt-0.5 size-4 shrink-0 text-green-600" />
									<span>{recurso}</span>
								</li>
							))}
						</ul>
					) : null}

					{returnedFromCheckout ? (
						<StatusMessage icon={<CheckCircle2 className="size-5 text-green-600" />} title="Pagamento recebido">
							Estamos ativando a sua assinatura; isso leva alguns instantes. Pode fechar esta página.
						</StatusMessage>
					) : (
						<div className="flex flex-col gap-3">
							<SubscriptionCheckoutLinkButton token={token} />
							<p className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
								<LockKeyhole className="size-3" /> Você continuará no checkout seguro da Stripe.
							</p>
						</div>
					)}
				</>
			) : (
				<ClosedSituation situacao={situacao} />
			)}

			{link.dataExpiracao && situacao === "ASSINAR" && !returnedFromCheckout ? (
				<p className="text-center text-xs text-muted-foreground">
					Link válido até {new Date(link.dataExpiracao).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.
				</p>
			) : null}
		</Shell>
	);
}
