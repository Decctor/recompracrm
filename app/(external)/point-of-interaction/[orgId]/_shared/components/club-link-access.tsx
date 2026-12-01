"use client";

import { Button } from "@/components/ui/button";
import { buildPublicLinkUrl } from "@/lib/links/registry";
import { POI_QR_CODE_TO_DATA_URL_OPTIONS } from "@/lib/organizations/poi-qr-codes";
import { usePoiClubLink } from "@/lib/queries/poi-club-link";
import { cn, copyToClipboard } from "@/lib/utils";
import { BookmarkPlus, Smartphone } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

type ClubLinkAccessProps = {
	orgId: string;
	clientId: string;
	mode: "kiosk" | "mobile";
	/** Código já resolvido no servidor (perfil): evita a busca. */
	initialCode?: string | null;
	className?: string;
};

/**
 * O caminho de volta do cliente ao próprio extrato. No totem, um QR para levar o link no celular:
 * é o momento em que ele acabou de ganhar pontos e mais quer acompanhar. No celular, "salvar meu
 * acesso" (compartilhar ou copiar), porque o link já é a página em que ele está.
 *
 * Falha em silêncio: sem o link, a tela de sucesso continua completa.
 */
export function ClubLinkAccess({ orgId, clientId, mode, initialCode, className }: ClubLinkAccessProps) {
	const { data } = usePoiClubLink({ orgId, clientId: initialCode ? null : clientId });
	const code = initialCode ?? data?.codigo ?? null;
	const [linkUrl, setLinkUrl] = useState<string | null>(null);
	const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

	// A URL nasce na origem de quem exibe: o QR do ambiente de teste não aponta para produção.
	useEffect(() => {
		if (!code) return;
		setLinkUrl(buildPublicLinkUrl({ codigo: code, origin: window.location.origin }));
	}, [code]);

	useEffect(() => {
		if (mode !== "kiosk" || !linkUrl) return;
		let cancelled = false;
		QRCode.toDataURL(linkUrl, POI_QR_CODE_TO_DATA_URL_OPTIONS)
			.then((dataUrl) => {
				if (!cancelled) setQrDataUrl(dataUrl);
			})
			.catch(() => undefined);
		return () => {
			cancelled = true;
		};
	}, [linkUrl, mode]);

	if (mode === "kiosk") {
		return (
			<div className={cn("w-full max-w-xl flex items-center gap-4 rounded-2xl border border-border bg-card p-3 text-left", className)}>
				<div className="size-28 short:size-20 shrink-0 rounded-xl bg-white p-1.5 ring-1 ring-border">
					{qrDataUrl ? (
						// biome-ignore lint/performance/noImgElement: data URL gerada no cliente; next/image não otimiza.
						<img src={qrDataUrl} alt="QR Code do seu acesso ao clube" className="size-full" />
					) : (
						<div className="size-full animate-pulse rounded-lg bg-muted motion-reduce:animate-none" aria-hidden="true" />
					)}
				</div>
				<div className="flex min-w-0 flex-col gap-1">
					<p className="flex items-center gap-1.5 text-base short:text-sm font-bold text-foreground">
						<Smartphone className="size-4 shrink-0 text-brand" aria-hidden="true" />
						Acompanhe seu saldo no celular
					</p>
					<p className="text-sm short:text-xs leading-snug text-muted-foreground">
						Aponte a câmera para o código e salve o link. Ele é só seu e mostra seu saldo, suas recompensas e o histórico.
					</p>
				</div>
			</div>
		);
	}

	async function handleSave() {
		if (!linkUrl) return;
		if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
			try {
				await navigator.share({ title: "Meu acesso ao clube", url: linkUrl });
				return;
			} catch (error) {
				// Fechar a folha de compartilhamento não é erro; qualquer outra falha cai na cópia.
				if (error instanceof DOMException && error.name === "AbortError") return;
			}
		}
		await copyToClipboard(linkUrl);
	}

	return (
		<div className={cn("w-full flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 text-left", className)}>
			<div className="flex flex-col gap-1">
				<p className="text-base font-bold text-foreground">Guarde seu acesso ao clube</p>
				<p className="text-sm leading-snug text-muted-foreground">
					Salve este link para ver seu saldo quando quiser. Dica: no menu do navegador, use "Adicionar à tela inicial".
				</p>
			</div>
			<Button
				type="button"
				onClick={handleSave}
				disabled={!linkUrl}
				className="h-12 w-full rounded-xl text-base font-bold bg-brand text-brand-foreground hover:bg-brand hover:opacity-90"
			>
				<BookmarkPlus className="size-5" aria-hidden="true" />
				Salvar meu acesso
			</Button>
		</div>
	);
}
