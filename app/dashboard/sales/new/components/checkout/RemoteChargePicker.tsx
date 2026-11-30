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
import { Check, Store } from "lucide-react";

export const LOCAL_CHARGE_OPTION = "LOCAL";

type TRemoteChargeIntegration = TGetPagarmeIntegrationsOutput["data"][number];

export type TRemoteChargeOption = {
	/** `<integracaoId>:<PIX|CARTAO_CREDITO|BOLETO|ESCOLHE>`, o mesmo valor que o checkout grava. */
	value: string;
	/** Rótulo curto do botão: o método já aparece no seletor de método ao lado. */
	label: "LINK" | "BOLETO";
	descricao: string;
	disabledReason?: string | null;
};

/**
 * Como esta conta cobra o método escolhido no pagamento, ou null se não cobra. O método vem
 * primeiro: Pix só oferece contas que geram link Pix, boleto só as que emitem boleto, e "a definir"
 * só as que deixam o cliente escolher no link.
 */
export function resolveRemoteChargeOption(
	integration: TRemoteChargeIntegration,
	metodo: string,
	boletoBlockedReason?: string | null,
): TRemoteChargeOption | null {
	const config = integration.configuracao;
	if (config?.tipo === "BRADESCO_COBRANCA") {
		return metodo === "BOLETO"
			? { value: `${integration.id}:ESCOLHE`, label: "BOLETO", descricao: "Emitir boleto com Pix", disabledReason: boletoBlockedReason }
			: null;
	}
	if (config?.tipo !== "PAGARME" && config?.tipo !== "STRIPE_CONNECT" && config?.tipo !== "ASAAS") return null;
	const methods = config.cobranca.metodos;
	if (metodo === "PIX" && methods.includes("PIX")) return { value: `${integration.id}:PIX`, label: "LINK", descricao: "Enviar link de Pix" };
	if (metodo === "CARTAO_CREDITO" && methods.includes("CARTAO_CREDITO"))
		return { value: `${integration.id}:CARTAO_CREDITO`, label: "LINK", descricao: "Enviar link de cartão" };
	// Pagar.me não emite boleto por link; Stripe e Asaas emitem.
	if (metodo === "BOLETO" && config.tipo !== "PAGARME" && methods.includes("BOLETO"))
		return { value: `${integration.id}:BOLETO`, label: "LINK", descricao: "Enviar link de boleto" };
	// O Asaas cobra um método por cobrança; nos outros o cliente escolhe entre Pix e cartão no link.
	if (metodo === "A_DEFINIR" && config.tipo !== "ASAAS" && methods.filter((method) => method !== "BOLETO").length > 1)
		return { value: `${integration.id}:ESCOLHE`, label: "LINK", descricao: "Enviar link, cliente escolhe Pix ou cartão" };
	return null;
}

type RemoteChargePickerProps = {
	integrations: TRemoteChargeIntegration[];
	metodo: string;
	value: string;
	onChange: (value: string) => void;
	boletoBlockedReason?: string | null;
};

/**
 * Onde o pagamento é cobrado: no balcão ou por uma conta de pagamento compatível com o método.
 * Segue o seletor de método: botão ghost com o símbolo do provedor. Sem conta compatível, não aparece.
 */
export default function RemoteChargePicker({ integrations, metodo, value, onChange, boletoBlockedReason }: RemoteChargePickerProps) {
	const choices = integrations.flatMap((integration) => {
		const option = resolveRemoteChargeOption(integration, metodo, boletoBlockedReason);
		return option ? [{ integration, option, brand: getPaymentProviderBrand(integration.configuracao?.tipo) }] : [];
	});
	const selected = choices.find((choice) => choice.option.value === value) ?? null;
	if (choices.length === 0) return null;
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
						title={selected?.integration.apelido ?? undefined}
					>
						{selected ? (
							<PaymentProviderAvatar tipo={selected.integration.configuracao?.tipo} className="size-4 rounded" />
						) : (
							<Store className="size-3.5 shrink-0" />
						)}
						<span className="max-w-[13rem] truncate uppercase">
							{selected ? `${selected.option.label} · ${selected.brand?.nome ?? selected.integration.apelido}` : "RECEBER NA LOJA"}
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
								<Store className="size-4 shrink-0" />
								RECEBER NA LOJA
							</div>
							{value === LOCAL_CHARGE_OPTION ? <Check className="size-4" /> : null}
						</div>
					</DropdownMenuItem>
					{choices.map(({ integration, option, brand }) => (
						<DropdownMenuItem key={option.value} disabled={!!option.disabledReason} onClick={() => onChange(option.value)}>
							<div className="flex w-full items-center justify-between gap-2">
								<div className="flex min-w-0 items-center gap-2">
									<PaymentProviderAvatar tipo={integration.configuracao?.tipo} />
									<div className="flex min-w-0 flex-col">
										{/* O apelido é dado do usuário: preserva a capitalização que a organização escreveu. */}
										<span className="truncate">{integration.apelido ?? brand?.nome}</span>
										<span className="text-micro text-muted-foreground">{option.disabledReason ?? option.descricao}</span>
									</div>
								</div>
								{option.value === value ? <Check className="size-4 shrink-0" /> : null}
							</div>
						</DropdownMenuItem>
					))}
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
