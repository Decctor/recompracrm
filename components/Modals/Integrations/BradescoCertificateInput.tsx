"use client";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useId } from "react";
import { toast } from "sonner";

/** Arquivo A1 (.pfx/.p12) lido no navegador e entregue em base64; nunca é enviado sozinho. */
export function BradescoCertificateInput({ onChange }: { onChange: (base64: string) => void }) {
	const id = useId();
	return (
		<Field className="gap-1">
			<FieldLabel htmlFor={id} className="text-sm font-medium tracking-tight text-foreground/80">
				CERTIFICADO A1 (.PFX)
			</FieldLabel>
			<Input
				id={id}
				type="file"
				accept=".pfx,.p12"
				onChange={(event) => {
					const file = event.target.files?.[0];
					if (!file) return;
					if (file.size > 2_000_000) {
						toast.error("Certificado deve ter até 2 MB.");
						return;
					}
					const reader = new FileReader();
					reader.onload = () => onChange(String(reader.result).split(",")[1] ?? "");
					reader.readAsDataURL(file);
				}}
			/>
			<FieldDescription className="text-xs">Arquivo de até 2 MB, com mais de 60 dias de validade.</FieldDescription>
		</Field>
	);
}
