"use client";
import type { TPaymentChargeOrderArtifacts } from "@/schemas/payment-charges";
import { boletoBarcodePath } from "@/lib/payment-charges/i25";
import { formatToMoney } from "@/lib/formatting";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import Image from "next/image";
import { toast } from "sonner";

export default function HybridBoleto({
	boleto,
	valor,
}: {
	boleto: {
		beneficiario: string;
		beneficiarioDocumento: string;
		pagador: string;
		pagadorDocumento: string;
		pagadorEndereco: string;
		vencimento: string | Date | null;
		nossoNumero: string | null;
		instrucoes: string | null;
		artefatos: TPaymentChargeOrderArtifacts | null;
	};
	valor: number;
}) {
	const [qr, setQr] = useState<{ pix: string; url: string }>();
	const pix = boleto.artefatos?.pixCopiaECola;
	useEffect(() => {
		let current = true;
		if (pix)
			void import("qrcode")
				.then((module) => module.toDataURL(pix, { width: 220, margin: 2 }))
				.then((value) => {
					if (current) setQr({ pix, url: value });
				})
				.catch(() => {
					if (current) toast.error("Não foi possível gerar o QR Pix.");
				});
		return () => {
			current = false;
		};
	}, [pix]);
	const bars = boletoBarcodePath(boleto.artefatos?.codigoBarras ?? "");
	const copy = (value: string) =>
		void navigator.clipboard
			.writeText(value)
			.then(() => toast.success("Código copiado."))
			.catch(() => toast.error("Não foi possível copiar. Selecione o código."));
	return (
		<section className="boleto flex min-w-0 flex-col gap-4" aria-label="Boleto Bradesco">
			<style>{`@media print { @page { margin: 15mm; } body { background: white !important; color: black !important; } main { padding: 0 !important; min-height: 0 !important; } main > div { max-width: 100% !important; box-shadow: none !important; border: 0 !important; } .boleto button, .boleto .print-hide { display: none !important; } .boleto { break-inside: avoid; } }`}</style>
			<header className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-2">
				<h2 className="text-lg font-semibold">Bradesco · 237</h2>
				<span className="text-sm">Boleto com Pix</span>
			</header>
			<dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
				<div>
					<dt className="text-muted-foreground">Beneficiário</dt>
					<dd>{boleto.beneficiario}</dd>
					<dd className="text-xs">CNPJ {boleto.beneficiarioDocumento}</dd>
				</div>
				<div>
					<dt className="text-muted-foreground">Pagador</dt>
					<dd>{boleto.pagador}</dd>
					<dd className="break-words text-xs">
						{boleto.pagadorDocumento}
						<br />
						{boleto.pagadorEndereco}
					</dd>
				</div>
				<div>
					<dt className="text-muted-foreground">Vencimento</dt>
					<dd>{boleto.vencimento ? new Date(boleto.vencimento).toLocaleDateString("pt-BR", { timeZone: "UTC" }) : "—"}</dd>
				</div>
				<div>
					<dt className="text-muted-foreground">Valor do documento</dt>
					<dd className="font-semibold">{formatToMoney(valor)}</dd>
				</div>
				<div>
					<dt className="text-muted-foreground">Nosso número</dt>
					<dd>{boleto.nossoNumero ?? "Aguardando registro"}</dd>
				</div>
			</dl>
			{boleto.instrucoes ? <p className="whitespace-pre-line text-sm">{boleto.instrucoes}</p> : null}
			{boleto.artefatos?.linhaDigitavel ? (
				<>
					<p className="break-all font-mono text-sm">{boleto.artefatos.linhaDigitavel}</p>
					<Button variant="outline" onClick={() => copy(boleto.artefatos!.linhaDigitavel!)}>
						Copiar linha digitável
					</Button>
				</>
			) : (
				<p role="status">Registrando boleto. Esta página será atualizada automaticamente.</p>
			)}
			{bars ? (
				<svg className="w-full" viewBox={`0 0 ${bars.width} 50`} height="60" role="img" aria-label="Código de barras do boleto">
					<path d={bars.path} fill="black" />
				</svg>
			) : null}
			{pix ? (
				<>
					<p className="text-sm">Ou pague com Pix. Use apenas uma das formas de pagamento.</p>
					{qr?.pix === pix ? <Image unoptimized className="mx-auto" src={qr.url} width={220} height={220} alt="QR Pix para pagar o boleto" /> : null}
					<p className="print-hide break-all text-xs">{pix}</p>
					<Button variant="outline" onClick={() => copy(pix)}>
						Copiar código Pix
					</Button>
				</>
			) : null}
			<Button variant="outline" disabled={!bars} onClick={() => window.print()}>
				Imprimir / salvar PDF
			</Button>
		</section>
	);
}
