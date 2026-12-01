"use client";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { POI_QR_CODE_TO_DATA_URL_OPTIONS } from "@/lib/organizations/poi-qr-codes";
import { copyToClipboard } from "@/lib/utils";
import { BookOpen, Copy, Download, ExternalLink, FileText, type LucideIcon, Monitor, Printer, QrCode, Smartphone, Users } from "lucide-react";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

type TPoiAccessLink = {
	key: "kiosk" | "mobile" | "club";
	name: string;
	hint: string;
	qrTitle: string;
	icon: LucideIcon;
	path: string;
};

// QRs são determinísticos (URL + opções fixas): gerados no navegador com window.location.origin,
// sempre coerentes com o ambiente atual, e só quando alguém abre o QR.
function getPoiAccessLinks(orgId: string): TPoiAccessLink[] {
	return [
		{ key: "kiosk", name: "Kiosk", hint: "Tablet no caixa", qrTitle: "QR · modo kiosk", icon: Monitor, path: `/point-of-interaction/${orgId}?mode=kiosk` },
		{
			key: "mobile",
			name: "Mobile",
			hint: "Celular do atendente",
			qrTitle: "QR · modo mobile",
			icon: Smartphone,
			path: `/point-of-interaction/${orgId}?mode=mobile`,
		},
		{
			key: "club",
			name: "Clube",
			hint: "Cadastro e consulta",
			qrTitle: "QR · clube de benefícios",
			icon: Users,
			path: `/point-of-interaction/${orgId}?mode=mobile&flow=profile`,
		},
	];
}

function getAbsoluteUrl(path: string) {
	const baseUrl = typeof window !== "undefined" ? window.location.origin : (process.env.NEXT_PUBLIC_APP_URL ?? "");
	return `${baseUrl}${path}`;
}

function PoiAccessQrContent({ link }: { link: TPoiAccessLink }) {
	const [dataUrl, setDataUrl] = useState<string | null>(null);
	useEffect(() => {
		let cancelled = false;
		QRCode.toDataURL(getAbsoluteUrl(link.path), POI_QR_CODE_TO_DATA_URL_OPTIONS).then((url) => {
			if (!cancelled) setDataUrl(url);
		});
		return () => {
			cancelled = true;
		};
	}, [link.path]);

	return (
		<div className="flex flex-col gap-2.5">
			<p className="text-xs font-bold tracking-tight uppercase">{link.qrTitle}</p>
			<div className="bg-primary/10 flex aspect-square w-36 self-center items-center justify-center overflow-hidden rounded-md">
				{dataUrl ? (
					<img src={dataUrl} alt={`QR Code — ${link.qrTitle}`} className="h-full w-full object-contain" />
				) : (
					<p className="text-center text-[0.6rem] font-medium uppercase text-foreground/70">Gerando QR...</p>
				)}
			</div>
			<p className="truncate text-center text-[0.65rem] text-muted-foreground">{getAbsoluteUrl(link.path)}</p>
			<div className="flex items-center justify-center gap-1.5">
				{dataUrl ? (
					<Button variant="outline" size="sm" asChild>
						<a href={dataUrl} download={`qr-${link.key}.png`}>
							<Download className="h-3.5 w-3.5" />
							PNG
						</a>
					</Button>
				) : (
					<Button variant="outline" size="sm" disabled>
						<Download className="h-3.5 w-3.5" />
						PNG
					</Button>
				)}
				{link.key === "club" ? (
					<Button variant="outline" size="sm" asChild>
						<Link href="/dashboard/sales/point-of-interaction/poster" target="_blank">
							<Printer className="h-3.5 w-3.5" />
							PÔSTER
						</Link>
					</Button>
				) : null}
			</div>
		</div>
	);
}

function PoiAccessPill({ link }: { link: TPoiAccessLink }) {
	const [open, setOpen] = useState(false);
	const Icon = link.icon;
	return (
		<div className="flex items-center gap-0.5 rounded-xl bg-muted py-0.5 pr-0.5 pl-3">
			<Icon className="h-4 w-4 min-w-4 text-primary" aria-hidden="true" />
			<span className="mx-2 flex flex-col leading-tight">
				<span className="text-xs font-bold">{link.name}</span>
				<span className="text-[0.65rem] text-muted-foreground">{link.hint}</span>
			</span>
			<Popover open={open} onOpenChange={setOpen}>
				<PopoverTrigger
					render={
						<Button type="button" size="icon-sm" variant={open ? "default" : "ghost"} aria-label={`QR code — ${link.name}`}>
							<QrCode className="h-4 w-4" />
						</Button>
					}
				/>
				<PopoverContent align="start" className="w-64 p-3">
					{open ? <PoiAccessQrContent link={link} /> : null}
				</PopoverContent>
			</Popover>
			<Button type="button" size="icon-sm" variant="ghost" aria-label={`Copiar link — ${link.name}`} onClick={() => copyToClipboard(getAbsoluteUrl(link.path))}>
				<Copy className="h-4 w-4" />
			</Button>
			<Button size="icon-sm" variant="ghost" aria-label={`Abrir ${link.name} em nova aba`} asChild>
				<Link href={link.path} target="_blank">
					<ExternalLink className="h-4 w-4" />
				</Link>
			</Button>
		</div>
	);
}

/**
 * Acessos do ponto de interação numa barra só: os três links (kiosk, mobile e clube), cada um com o
 * QR sob demanda, e os materiais de display e treinamento. Substitui o bloco de "Utilitários", em que
 * os QRs ficavam sempre abertos e ocupavam meia tela.
 */
export function PoiHubAccessBar({ orgId }: { orgId: string }) {
	const links = getPoiAccessLinks(orgId);
	return (
		<section
			aria-label="Acessos do ponto de interação"
			className="flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-card py-2 pr-2 pl-4 shadow-xs"
		>
			<span className="w-24 shrink-0 text-xs font-bold tracking-tight text-muted-foreground uppercase">Acessos</span>
			{links.map((link) => (
				<PoiAccessPill key={link.key} link={link} />
			))}
			<span className="hidden flex-1 lg:block" />
			<span className="text-xs font-bold tracking-tight text-muted-foreground uppercase">Materiais</span>
			<div className="flex flex-wrap items-center gap-0.5">
				<Button variant="ghost" size="sm" className="text-primary" asChild>
					<Link href={`/point-of-interaction-display/${orgId}`} target="_blank">
						<Monitor className="h-3.5 w-3.5" />
						DISPLAY
					</Link>
				</Button>
				<Button variant="ghost" size="sm" className="text-primary" asChild>
					<Link href="/dashboard/sales/point-of-interaction/poster" target="_blank">
						<Printer className="h-3.5 w-3.5" />
						PÔSTER DO CLUBE
					</Link>
				</Button>
				<Button variant="ghost" size="sm" className="text-primary" asChild>
					<Link href={`/point-of-interaction-playbook/${orgId}`} target="_blank">
						<BookOpen className="h-3.5 w-3.5" />
						PLAYBOOK
					</Link>
				</Button>
				<Button variant="ghost" size="sm" className="text-primary" asChild>
					<Link href={`/point-of-interaction-playbook/${orgId}/summary`} target="_blank">
						<FileText className="h-3.5 w-3.5" />
						RESUMO
					</Link>
				</Button>
			</div>
		</section>
	);
}
