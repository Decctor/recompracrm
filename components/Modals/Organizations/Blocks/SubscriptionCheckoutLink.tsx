"use client";

import type { TGetOrganizationSubscriptionAccessOutput } from "@/app/api/admin/organizations/subscription-access/route";
import CheckboxInput from "@/components/Inputs/CheckboxInput";
import SelectInput from "@/components/Inputs/SelectInput";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { Button } from "@/components/ui/button";
import { AppSubscriptionPlans, SUBSCRIPTION_ADDONS, SUBSCRIPTION_ADDON_KEYS, SUBSCRIPTION_BASE_PLAN_KEYS } from "@/config";
import { getErrorMessage } from "@/lib/errors";
import { formatToMoney } from "@/lib/formatting";
import { createSubscriptionCheckoutLink, deleteSubscriptionCheckoutLink } from "@/lib/mutations/admin";
import { getSubscriptionCycleTotal, isAddonAvailableInCycle } from "@/lib/subscriptions/entitlements";
import { hasChargeableStripeSubscription } from "@/lib/subscriptions/stripe-status";
import type { TSubscriptionAddonEnum, TSubscriptionBasePlanEnum, TSubscriptionCycleEnum } from "@/schemas/enums";
import { useMutation } from "@tanstack/react-query";
import dayjs from "dayjs";
import { Copy, Link2, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type TSubscriptionAccessData = TGetOrganizationSubscriptionAccessOutput["data"];

type AdminOrganizationSubscriptionCheckoutLinkBlockProps = {
	organizationId: string;
	savedOrganization: TSubscriptionAccessData["organizacao"];
	link: TSubscriptionAccessData["linkAssinatura"];
	/** Recarrega o acesso depois de emitir ou cancelar o link. */
	onLinkChanged: () => void;
};

const CYCLE_LABELS: Record<TSubscriptionCycleEnum, string> = { MENSAL: "Mensal", ANUAL: "Anual" };

const BASE_PLAN_OPTIONS = SUBSCRIPTION_BASE_PLAN_KEYS.map((key, index) => ({
	id: index,
	value: key,
	label: `${AppSubscriptionPlans[key].name} · ${formatToMoney(AppSubscriptionPlans[key].pricing.monthly.price)}/mês`,
}));
const CYCLE_OPTIONS = (Object.keys(CYCLE_LABELS) as TSubscriptionCycleEnum[]).map((cycle, index) => ({
	id: index,
	value: cycle,
	label: CYCLE_LABELS[cycle],
}));

const formatDate = (date: Date | string | null) => (date ? dayjs(date).format("DD/MM/YYYY") : "—");

async function copyToClipboard(url: string) {
	try {
		await navigator.clipboard.writeText(url);
		toast.success("Link copiado.");
	} catch {
		toast.error("Não foi possível copiar. Selecione o link e copie à mão.");
	}
}

/**
 * Link de assinatura da organização (lib/subscriptions/checkout-links.ts): a URL nossa, que não
 * expira, para mandar à loja no lugar do link do Stripe. Emitir e cancelar valem na hora, como os
 * pagamentos; o botão do modal não salva nada aqui.
 */
export default function AdminOrganizationSubscriptionCheckoutLinkBlock({
	organizationId,
	savedOrganization,
	link,
	onLinkChanged,
}: AdminOrganizationSubscriptionCheckoutLinkBlockProps) {
	const [formOpen, setFormOpen] = useState(false);
	const [confirmingCancel, setConfirmingCancel] = useState(false);
	const [selection, setSelection] = useState<{
		planoBase: TSubscriptionBasePlanEnum;
		ciclo: TSubscriptionCycleEnum;
		adicionais: TSubscriptionAddonEnum[];
	}>({
		planoBase: "CRM",
		ciclo: "MENSAL",
		adicionais: [],
	});

	const { mutate: issueLink, isPending: isIssuing } = useMutation({
		mutationKey: ["create-subscription-checkout-link", organizationId],
		mutationFn: createSubscriptionCheckoutLink,
		onSuccess: (result) => {
			toast.success(result.message);
			setFormOpen(false);
			void copyToClipboard(result.data.url);
			onLinkChanged();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	const { mutate: cancelLink, isPending: isCancelling } = useMutation({
		mutationKey: ["delete-subscription-checkout-link", organizationId],
		mutationFn: deleteSubscriptionCheckoutLink,
		onSuccess: (result) => {
			toast.success(result.message);
			setConfirmingCancel(false);
			onLinkChanged();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	const belongsToDeal = !!savedOrganization.dealId;
	const billedManually = savedOrganization.assinaturaCobranca === "MANUAL";
	const alreadySubscribed = hasChargeableStripeSubscription(savedOrganization.stripeSubscriptionStatus);
	const total = getSubscriptionCycleTotal({ basePlan: selection.planoBase, addons: selection.adicionais, cycle: selection.ciclo });

	function changeCycle(ciclo: TSubscriptionCycleEnum) {
		// Consultoria não existe no anual: sai da seleção em vez de travar a emissão.
		setSelection((current) => ({ ...current, ciclo, adicionais: current.adicionais.filter((addon) => isAddonAvailableInCycle(addon, ciclo)) }));
	}

	function toggleAddon(addon: TSubscriptionAddonEnum, checked: boolean) {
		setSelection((current) => ({
			...current,
			adicionais: checked ? [...current.adicionais.filter((item) => item !== addon), addon] : current.adicionais.filter((item) => item !== addon),
		}));
	}

	return (
		<ResponsiveMenuSection title="LINK DE ASSINATURA" icon={<Link2 className="h-4 w-4 min-h-4 min-w-4" />}>
			<p className="text-xs text-muted-foreground">
				Um link nosso, que não expira, para a loja assinar sem entrar no app. Cada clique gera o checkout do Stripe na hora; se a loja já assina, a página
				diz isso em vez de cobrar de novo.
			</p>

			{belongsToDeal ? (
				<p className="rounded-lg border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground">
					Esta organização pertence a um deal: a cobrança é a do deal.
				</p>
			) : billedManually ? (
				<p className="rounded-lg border border-dashed border-border px-3 py-2.5 text-xs text-muted-foreground">
					Em cobrança manual não há checkout do Stripe. Volte a cobrança para o Stripe e salve antes de emitir um link.
				</p>
			) : (
				<>
					{alreadySubscribed ? (
						<p className="text-xs font-medium text-amber-600 dark:text-amber-400">
							A loja já tem uma assinatura no Stripe ({savedOrganization.stripeSubscriptionStatus}). O link vai mostrar isso a ela, sem checkout.
						</p>
					) : null}

					{link ? (
						<div className="flex flex-col gap-2 rounded-lg border border-border px-3 py-2.5">
							<div className="flex min-w-0 flex-col gap-0.5">
								<span className="text-sm font-semibold tabular-nums">
									{AppSubscriptionPlans[link.planoBase].name}
									{link.adicionais.length > 0 ? ` + ${link.adicionais.map((addon) => SUBSCRIPTION_ADDONS[addon].name).join(" + ")}` : ""} ·{" "}
									{formatToMoney(link.valorTotal)}/{link.ciclo === "ANUAL" ? "ano" : "mês"}
								</span>
								<span className="text-xs text-muted-foreground tabular-nums">
									Emitido em {formatDate(link.dataInsercao)}
									{link.autor?.nome ? ` por ${link.autor.nome}` : ""} · último checkout {formatDate(link.dataUltimoCheckout)}
									{link.dataExpiracao ? ` · vale até ${formatDate(link.dataExpiracao)}` : ""}
								</span>
								<span className="truncate font-mono text-xs text-foreground/70" title={link.url}>
									{link.url}
								</span>
							</div>
							<div className="flex flex-wrap items-center justify-end gap-1">
								{confirmingCancel ? (
									<>
										<Button type="button" variant="destructive" size="sm" disabled={isCancelling} onClick={() => cancelLink({ organizationId })}>
											CONFIRMAR CANCELAMENTO
										</Button>
										<Button type="button" variant="ghost" size="sm" disabled={isCancelling} onClick={() => setConfirmingCancel(false)}>
											MANTER
										</Button>
									</>
								) : (
									<>
										<Button type="button" variant="ghost" size="sm" onClick={() => setConfirmingCancel(true)}>
											CANCELAR LINK
										</Button>
										<Button type="button" variant="outline" size="sm" onClick={() => void copyToClipboard(link.url)}>
											<Copy className="h-3.5 w-3.5" />
											COPIAR LINK
										</Button>
									</>
								)}
							</div>
						</div>
					) : null}

					{formOpen ? (
						<div className="flex flex-col gap-3 rounded-lg border border-border p-3">
							<SelectInput
								label="PLANO-BASE"
								value={selection.planoBase}
								options={BASE_PLAN_OPTIONS}
								resetOptionLabel="Selecione o plano"
								handleChange={(value) => setSelection((current) => ({ ...current, planoBase: value as TSubscriptionBasePlanEnum }))}
								onReset={() => setSelection((current) => ({ ...current, planoBase: "CRM" }))}
							/>
							<SelectInput
								label="CICLO"
								value={selection.ciclo}
								options={CYCLE_OPTIONS}
								resetOptionLabel="Selecione o ciclo"
								handleChange={(value) => changeCycle(value as TSubscriptionCycleEnum)}
								onReset={() => changeCycle("MENSAL")}
							/>
							{SUBSCRIPTION_ADDON_KEYS.map((addon) => {
								const available = isAddonAvailableInCycle(addon, selection.ciclo);
								return (
									<CheckboxInput
										key={addon}
										checked={selection.adicionais.includes(addon)}
										labelTrue={SUBSCRIPTION_ADDONS[addon].name}
										labelFalse={SUBSCRIPTION_ADDONS[addon].name}
										description={available ? undefined : "Disponível apenas no ciclo mensal."}
										editable={available}
										justify="justify-start"
										handleChange={(checked) => toggleAddon(addon, checked)}
									/>
								);
							})}
							<div className="flex flex-wrap items-center justify-between gap-2">
								<span className="text-sm font-semibold tabular-nums">
									{formatToMoney(total)}/{selection.ciclo === "ANUAL" ? "ano" : "mês"}
								</span>
								<div className="flex items-center gap-1">
									<Button type="button" variant="ghost" size="sm" disabled={isIssuing} onClick={() => setFormOpen(false)}>
										FECHAR
									</Button>
									<Button
										type="button"
										size="sm"
										disabled={isIssuing}
										onClick={() => issueLink({ organizationId, link: { ...selection, dataExpiracao: null } })}
									>
										{link ? "EMITIR E SUBSTITUIR" : "EMITIR LINK"}
									</Button>
								</div>
							</div>
							{link ? (
								<p className="text-xs text-muted-foreground">Emitir outro cancela o link atual: quem já o recebeu passa a ver "link indisponível".</p>
							) : null}
						</div>
					) : (
						<div className="flex justify-end">
							<Button type="button" variant="outline" size="sm" onClick={() => setFormOpen(true)}>
								<Plus className="h-3.5 w-3.5" />
								{link ? "EMITIR OUTRO LINK" : "EMITIR LINK"}
							</Button>
						</div>
					)}
				</>
			)}
		</ResponsiveMenuSection>
	);
}
