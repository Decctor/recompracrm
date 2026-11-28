"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import Image from "next/image";

export default function PaymentChargeShare({ url }: { url: string }) {
	const [qr, setQr] = useState<string>();
	useEffect(() => {
		let current = true;
		void import("qrcode")
			.then((module) => module.toDataURL(url, { width: 220, margin: 2 }))
			.then((data) => {
				if (current) {
					setQr(data);
				}
			})
			.catch(() => {
				if (current) toast.error("Não foi possível gerar o QR code.");
			});
		return () => {
			current = false;
		};
	}, [url]);
	return (
		<div className="flex min-w-0 flex-col gap-3">
			<p className="break-all rounded-md bg-muted p-2 text-sm">{url}</p>
			<div className="flex flex-wrap gap-2">
				<Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(url).then(() => toast.success("Link copiado."))}>
					Copiar link
				</Button>
				<a
					className="inline-flex items-center rounded-md border px-3 py-2 text-sm font-medium"
					target="_blank"
					rel="noreferrer"
					href={`https://wa.me/?text=${encodeURIComponent(`Olá! Você pode pagar sua compra por este link: ${url}`)}`}
				>
					Compartilhar no WhatsApp
				</a>
			</div>
			{qr ? <Image unoptimized className="mx-auto size-48 rounded-lg" src={qr} width={192} height={192} alt="QR code do link de pagamento" /> : null}
		</div>
	);
}
