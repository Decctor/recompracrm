"use client";

import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { getErrorMessage } from "@/lib/errors";
import { getShopAvailability } from "@/lib/shop/availability";
import { copyToClipboard } from "@/lib/utils";
import { useShopSettings } from "@/lib/queries/shop";
import { AlertTriangle, CircleOff, Clock3, Copy, ExternalLink, QrCode, Store } from "lucide-react";
import ShopSettingsEmptyState from "./components/ShopSettingsEmptyState";
import ShopSettingsPanel from "./components/ShopSettingsPanel";

export default function ShopPage({ slug, canConfigure }: { slug: string | null; canConfigure: boolean }) {
	const { data: settings, isLoading, isError, error } = useShopSettings();

	if (isLoading) return <LoadingComponent />;
	if (isError) return <ErrorComponent msg={getErrorMessage(error)} />;
	// Org sem loja ainda: em vez de um erro sem saída, oferecemos a criação da configuração inicial.
	if (!settings) return <ShopSettingsEmptyState />;

	const availability = getShopAvailability({ ativo: settings.ativo, configuracoes: settings.configuracoes });
	// Org sem slug não deveria existir após o backfill; ainda assim não montamos link quebrado.
	const shopUrl = slug ? `/shop/${slug}` : null;

	return (
		<div className="flex w-full flex-col gap-4">
			<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<div className="flex flex-wrap items-center gap-2">
					<AvailabilityBadge status={availability.status} motivo={availability.motivo} />
					{availability.proximaAbertura ? (
						<span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
							<Clock3 className="size-3.5" />
							Próxima abertura: {formatOpening(availability.proximaAbertura)}
						</span>
					) : null}
				</div>
				<div className="flex flex-wrap gap-2">
					<Button
						variant="ghost"
						size="sm"
						className="gap-2"
						onClick={() => shopUrl && copyToClipboard(`${window.location.origin}${shopUrl}`)}
						disabled={!shopUrl}
					>
						<Copy className="size-4" />
						COPIAR LINK
					</Button>
					<Button
						variant="outline"
						size="sm"
						className="gap-2"
						onClick={() => shopUrl && window.open(shopUrl, "_blank")}
						disabled={!settings.ativo || !shopUrl}
					>
						<ExternalLink className="size-4" />
						VER LOJA
					</Button>
					<Button size="sm" className="gap-2" onClick={() => shopUrl && copyToClipboard(`${window.location.origin}${shopUrl}`)} disabled={!shopUrl}>
						<QrCode className="size-4" />
						COMPARTILHAR
					</Button>
				</div>
			</div>

			{canConfigure ? (
				<ShopSettingsPanel settings={settings} />
			) : (
				<p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
					Você não possui permissão para configurar a loja digital.
				</p>
			)}
		</div>
	);
}

function AvailabilityBadge({ status, motivo }: { status: "ABERTA" | "FECHADA" | "INDISPONIVEL"; motivo: string }) {
	const isIncomplete = status === "FECHADA" && motivo === "SEM_HORARIO";
	const label =
		status === "ABERTA"
			? "Aberta agora"
			: status === "INDISPONIVEL"
				? "Inativa"
				: isIncomplete
					? "Configuração incompleta"
					: "Fechada agora";
	const variant = status === "ABERTA" ? "success" : isIncomplete ? "warning" : "muted";
	const icon =
		status === "ABERTA" ? <Store /> : status === "INDISPONIVEL" ? <CircleOff /> : isIncomplete ? <AlertTriangle /> : <Clock3 />;

	return (
		<Chip.Root variant={variant} size="md" shape="xl">
			<Chip.Icon>{icon}</Chip.Icon>
			<Chip.Label caps weight="bold">
				{label}
			</Chip.Label>
		</Chip.Root>
	);
}

function formatOpening(date: Date) {
	return new Intl.DateTimeFormat("pt-BR", {
		weekday: "short",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: "America/Sao_Paulo",
	}).format(date);
}
