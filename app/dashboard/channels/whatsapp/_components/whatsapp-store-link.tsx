"use client";

import { WhatsappIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatToPhone } from "@/lib/formatting";
import { copyToClipboard } from "@/lib/utils";
import { Copy, Download, QrCode } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

/*
 * O link wa.me do número e o QR dele, sob demanda: para a vitrine, o cartão de visita, a bio do
 * Instagram. Gerado no navegador a partir do número — não depende de nada na Meta.
 */

const QR_OPTIONS = { errorCorrectionLevel: "M" as const, margin: 1, width: 320 };

export function WhatsappStoreLink({ phoneNumber, storeName }: { phoneNumber: string; storeName: string }) {
	const [open, setOpen] = useState(false);
	const digits = phoneNumber.replace(/\D/g, "");
	const link = `https://wa.me/${digits.startsWith("55") ? digits : `55${digits}`}`;

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger
				render={
					<Button variant="outline" size="sm" className="gap-1.5">
						<QrCode className="size-4" />
						Link e QR da loja
					</Button>
				}
			/>
			<PopoverContent align="end" className="w-72 gap-3 p-4">
				{open ? <StoreLinkContent link={link} phoneNumber={phoneNumber} storeName={storeName} /> : null}
			</PopoverContent>
		</Popover>
	);
}

function StoreLinkContent({ link, phoneNumber, storeName }: { link: string; phoneNumber: string; storeName: string }) {
	const [dataUrl, setDataUrl] = useState<string | null>(null);
	useEffect(() => {
		let cancelled = false;
		QRCode.toDataURL(link, QR_OPTIONS).then((url) => {
			if (!cancelled) setDataUrl(url);
		});
		return () => {
			cancelled = true;
		};
	}, [link]);

	return (
		<div className="flex flex-col gap-3">
			<div className="flex flex-col gap-0.5">
				<span className="flex items-center gap-1.5 text-xs font-bold tracking-tight uppercase">
					<WhatsappIcon className="size-3.5 text-[#1a9e4a]" />
					Fale com {storeName}
				</span>
				<span className="text-micro text-muted-foreground">{formatToPhone(phoneNumber)} · abre a conversa direto no WhatsApp</span>
			</div>
			<div className="flex aspect-square w-40 items-center justify-center self-center overflow-hidden rounded-xl border border-border bg-white p-2">
				{dataUrl ? (
					<img src={dataUrl} alt={`QR code do WhatsApp de ${storeName}`} className="size-full object-contain" />
				) : (
					<span className="text-micro text-muted-foreground">Gerando QR…</span>
				)}
			</div>
			<p className="truncate rounded-lg bg-muted px-2.5 py-1.5 text-center text-xs font-medium">{link.replace("https://", "")}</p>
			<div className="flex items-center justify-center gap-1.5">
				<Button variant="outline" size="sm" className="gap-1.5" onClick={() => copyToClipboard(link)}>
					<Copy className="size-3.5" />
					Copiar link
				</Button>
				{dataUrl ? (
					<Button variant="outline" size="sm" className="gap-1.5" asChild>
						<a href={dataUrl} download="whatsapp-qr.png">
							<Download className="size-3.5" />
							PNG
						</a>
					</Button>
				) : null}
			</div>
		</div>
	);
}
