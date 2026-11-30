"use client";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { Button } from "@/components/ui/button";
import { Copy, Webhook } from "lucide-react";
import { toast } from "sonner";

export const PAYMENT_ENVIRONMENT_OPTIONS = [
	{ id: "SANDBOX", value: "SANDBOX", label: "SANDBOX (TESTES)" },
	{ id: "PRODUCAO", value: "PRODUCAO", label: "PRODUÇÃO" },
];

export const PAYMENT_METHOD_LABELS = { PIX: "PIX", CARTAO_CREDITO: "CARTÃO DE CRÉDITO", BOLETO: "BOLETO" } as const;

function CopyableValue({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex flex-col gap-1">
			<p className="text-sm font-medium tracking-tight text-foreground/80">{label}</p>
			<div className="flex items-start gap-2 rounded-lg bg-muted p-3">
				<p className="min-w-0 flex-1 break-all text-sm">{value}</p>
				<Button
					type="button"
					variant="ghost"
					size="icon"
					className="h-8 w-8 shrink-0"
					aria-label={`Copiar ${label.toLowerCase()}`}
					onClick={() => void navigator.clipboard.writeText(value).then(() => toast.success("Copiado."))}
				>
					<Copy className="h-4 w-4" />
				</Button>
			</div>
		</div>
	);
}

/** Passo final da conexão de um provedor: o que cadastrar no painel dele. Exibido uma única vez. */
export function WebhookSetupInstructions({
	provider,
	url,
	eventos,
	token,
}: {
	provider: string;
	url: string;
	eventos?: string[];
	token?: { label: string; value: string };
}) {
	return (
		<ResponsiveMenuSection title="WEBHOOK" icon={<Webhook className="w-4 h-4" />}>
			<p className="text-sm text-muted-foreground">
				Cadastre no painel {provider === "Asaas" ? "do" : "da"} {provider}. Estes dados só aparecem agora.
			</p>
			<CopyableValue label="URL do webhook" value={url} />
			{token ? <CopyableValue label={token.label} value={token.value} /> : null}
			{eventos?.length ? (
				<div className="flex flex-col gap-1">
					<p className="text-sm font-medium tracking-tight text-foreground/80">Eventos para habilitar</p>
					<ul className="flex flex-wrap gap-1.5">
						{eventos.map((event) => (
							<li key={event} className="text-micro rounded-full bg-muted px-2 py-1">
								{event}
							</li>
						))}
					</ul>
				</div>
			) : null}
		</ResponsiveMenuSection>
	);
}
