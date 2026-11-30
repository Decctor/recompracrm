"use client";

import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PaymentProviderAvatar } from "@/components/PaymentCharges/PaymentProviderAvatar";
import { getPaymentProviderBrand } from "@/lib/payment-charges/provider-brands";
import type { TGetPagarmeIntegrationsOutput } from "@/app/api/integrations/pagarme/route";
import { Barcode, Check, CreditCard, Link2, QrCode, Store } from "lucide-react";
import type { ReactNode } from "react";

export const LOCAL_CHARGE_OPTION = "LOCAL";

type TRemoteChargeIntegration = TGetPagarmeIntegrationsOutput["data"][number];

type TRemoteChargeOption = {
	/** `<integracaoId>:<PIX|CARTAO_CREDITO|BOLETO|ESCOLHE>`, o mesmo valor que o checkout grava. */
	value: string;
	label: string;
	icon: ReactNode;
	disabledReason?: string | null;
};

type RemoteChargePickerProps = {
	integrations: TRemoteChargeIntegration[];
	value: string;
	onChange: (value: string) => void;
	boletoBlockedReason?: string | null;
};

const ICON_CLASS = "size-3.5 shrink-0";

function resolveOptions(integration: TRemoteChargeIntegration, boletoBlockedReason?: string | null): TRemoteChargeOption[] {
	const config = integration.configuracao;
	if (config?.tipo === "BRADESCO_COBRANCA") {
		return [
			{
				value: `${integration.id}:ESCOLHE`,
				label: "EMITIR BOLETO COM PIX",
				icon: <Barcode className={ICON_CLASS} />,
				disabledReason: boletoBlockedReason,
			},
		];
	}
	if (config?.tipo !== "PAGARME" && config?.tipo !== "STRIPE_CONNECT" && config?.tipo !== "ASAAS") return [];
	const methods = config.cobranca.metodos;
	const options: TRemoteChargeOption[] = [];
	if (methods.includes("PIX")) options.push({ value: `${integration.id}:PIX`, label: "LINK PIX", icon: <QrCode className={ICON_CLASS} /> });
	if (methods.includes("CARTAO_CREDITO"))
		options.push({ value: `${integration.id}:CARTAO_CREDITO`, label: "LINK CARTÃO", icon: <CreditCard className={ICON_CLASS} /> });
	// Pagar.me não emite boleto por link; Stripe e Asaas emitem.
	if (config.tipo !== "PAGARME" && methods.includes("BOLETO"))
		options.push({ value: `${integration.id}:BOLETO`, label: "LINK BOLETO", icon: <Barcode className={ICON_CLASS} /> });
	// O Asaas cobra um método por cobrança; nos outros o cliente escolhe entre Pix e cartão no link.
	if (config.tipo !== "ASAAS" && methods.filter((method) => method !== "BOLETO").length > 1)
		options.push({ value: `${integration.id}:ESCOLHE`, label: "LINK · CLIENTE ESCOLHE", icon: <Link2 className={ICON_CLASS} /> });
	return options;
}

/**
 * Onde o pagamento é cobrado: no balcão ou por uma integração de pagamento (link ou boleto).
 * Segue o seletor de método: botão ghost com o símbolo do provedor, menu agrupado por conta.
 */
export default function RemoteChargePicker({ integrations, value, onChange, boletoBlockedReason }: RemoteChargePickerProps) {
	const groups = integrations
		.map((integration) => ({ integration, options: resolveOptions(integration, boletoBlockedReason) }))
		.filter((group) => group.options.length > 0);
	const selectedGroup = groups.find((group) => group.options.some((option) => option.value === value)) ?? null;
	const selectedOption = selectedGroup?.options.find((option) => option.value === value) ?? null;
	const selectedBrand = getPaymentProviderBrand(selectedGroup?.integration.configuracao?.tipo);
	if (groups.length === 0) return null;
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button
						type="button"
						variant="ghost"
						size="sm"
						className="h-8 min-w-0 gap-1.5 text-[0.7rem]"
						aria-label="Como cobrar este pagamento"
						title={selectedGroup?.integration.apelido ?? undefined}
					>
						{selectedGroup ? (
							<PaymentProviderAvatar tipo={selectedGroup.integration.configuracao?.tipo} className="size-4 rounded" />
						) : (
							<Store className="size-3.5 shrink-0" />
						)}
						<span className="max-w-[13rem] truncate uppercase">
							{selectedOption ? `${selectedOption.label} · ${selectedBrand?.nome ?? selectedGroup?.integration.apelido}` : "RECEBER NA LOJA"}
						</span>
					</Button>
				}
			/>
			<DropdownMenuContent align="end" className="min-w-64">
				<DropdownMenuGroup>
					<DropdownMenuLabel>COMO COBRAR</DropdownMenuLabel>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuGroup>
					<DropdownMenuItem onClick={() => onChange(LOCAL_CHARGE_OPTION)}>
						<div className="flex w-full items-center justify-between gap-2">
							<div className="flex items-center gap-2">
								<Store className={ICON_CLASS} />
								RECEBER NA LOJA
							</div>
							{value === LOCAL_CHARGE_OPTION ? <Check className="size-4" /> : null}
						</div>
					</DropdownMenuItem>
				</DropdownMenuGroup>
				{groups.map(({ integration, options }) => (
					<DropdownMenuGroup key={integration.id}>
						<DropdownMenuSeparator />
						{/* O apelido é dado do usuário: preserva a capitalização que a organização escreveu. */}
						<DropdownMenuLabel className="flex min-w-0 items-center gap-2">
							<PaymentProviderAvatar tipo={integration.configuracao?.tipo} />
							<span className="truncate">{integration.apelido ?? getPaymentProviderBrand(integration.configuracao?.tipo)?.nome}</span>
						</DropdownMenuLabel>
						{options.map((option) => (
							<DropdownMenuItem key={option.value} disabled={!!option.disabledReason} onClick={() => onChange(option.value)}>
								<div className="flex w-full items-center justify-between gap-2">
									<div className="flex min-w-0 flex-col">
										<span className="flex items-center gap-2">
											{option.icon}
											{option.label}
										</span>
										{option.disabledReason ? <span className="text-micro pl-5.5 text-muted-foreground">{option.disabledReason}</span> : null}
									</div>
									{option.value === value ? <Check className="size-4 shrink-0" /> : null}
								</div>
							</DropdownMenuItem>
						))}
					</DropdownMenuGroup>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
