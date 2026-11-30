"use client";

import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import { getErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { PAYMENT_PROVIDER_BRANDS, type TPaymentProviderType } from "@/lib/payment-charges/provider-brands";
import { CheckCircle2, CircleDashed, LinkIcon } from "lucide-react";
import Image from "next/image";
import type { ReactNode } from "react";

export type TPaymentProviderAccountRow = {
	id: string;
	/** Apelido da conexão: dado do usuário, exibido como a organização escreveu. */
	apelido: string | null;
	ambiente: "PRODUCAO" | "TESTES";
	aviso?: string | null;
	acoes?: ReactNode;
};

type PaymentProviderCardProps = {
	tipo: TPaymentProviderType;
	contas: TPaymentProviderAccountRow[] | undefined;
	isLoading?: boolean;
	error?: unknown;
	canManage: boolean;
	onConnect: () => void;
	children?: ReactNode;
};

/**
 * Card de um provedor de pagamento na página de integrações. Mesmo esqueleto do card de fonte de
 * dados (logo, estado, descrição, CTA) mais a lista das contas conectadas, que cada provedor pode ter
 * várias (ex.: uma de testes e uma de produção).
 */
export function PaymentProviderCard({ tipo, contas, isLoading, error, canManage, onConnect, children }: PaymentProviderCardProps) {
	const brand = PAYMENT_PROVIDER_BRANDS[tipo];
	const connected = (contas?.length ?? 0) > 0;
	return (
		<div className="bg-card border-border flex w-full max-w-[450px] flex-col gap-3 rounded-xl border px-3 py-4 shadow-2xs">
			<div className="flex w-full items-start justify-between gap-2">
				<div className="flex h-12 w-32 items-center">
					<Image
						src={brand.logo.src}
						alt={brand.nome}
						width={brand.logo.width}
						height={brand.logo.height}
						unoptimized
						className={cn("h-7 w-auto max-w-full", brand.logo.srcDark && "dark:hidden")}
					/>
					{brand.logo.srcDark ? (
						<Image
							src={brand.logo.srcDark}
							alt={brand.nome}
							width={brand.logo.width}
							height={brand.logo.height}
							unoptimized
							className="hidden h-7 w-auto max-w-full dark:block"
						/>
					) : null}
				</div>
				{connected ? (
					<Chip.Root variant="success" size="md">
						<Chip.Icon>
							<CheckCircle2 className="h-4 w-4 min-h-4 min-w-4" />
						</Chip.Icon>
						<Chip.Label>{contas!.length > 1 ? `${contas!.length} CONTAS` : "CONECTADO"}</Chip.Label>
					</Chip.Root>
				) : (
					<Chip.Root variant="muted" size="md">
						<Chip.Icon>
							<CircleDashed className="h-4 w-4 min-h-4 min-w-4" />
						</Chip.Icon>
						<Chip.Label>NÃO CONECTADO</Chip.Label>
					</Chip.Root>
				)}
			</div>
			<div className="flex w-full flex-col gap-1.5">
				<h3 className="w-full text-start text-lg font-semibold">{brand.nome}</h3>
				<p className="text-sm leading-relaxed text-muted-foreground">{brand.descricao}</p>
			</div>
			{isLoading ? <Skeleton className="h-12 w-full rounded-lg" /> : null}
			{error ? (
				<p role="alert" className="text-sm text-destructive">
					{getErrorMessage(error)}
				</p>
			) : null}
			{connected ? (
				<ul className="flex flex-col divide-y rounded-lg border">
					{contas!.map((conta) => (
						<li key={conta.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
							<div className="flex min-w-0 flex-col gap-0.5">
								<div className="flex min-w-0 items-center gap-2">
									<span className="truncate text-sm font-medium">{conta.apelido ?? `Conta ${brand.nome}`}</span>
									<Chip.Root variant={conta.ambiente === "PRODUCAO" ? "info" : "warning"} size="xs">
										<Chip.Label>{conta.ambiente === "PRODUCAO" ? "PRODUÇÃO" : "TESTES"}</Chip.Label>
									</Chip.Root>
								</div>
								{conta.aviso ? (
									<p role="alert" className="text-micro text-destructive">
										{conta.aviso}
									</p>
								) : null}
							</div>
							{canManage && conta.acoes ? <div className="flex flex-wrap items-center gap-1">{conta.acoes}</div> : null}
						</li>
					))}
				</ul>
			) : null}
			<Button
				variant="default"
				size="fit"
				disabled={!canManage}
				className="flex items-center gap-1.5 self-end rounded-xl px-3 py-2 font-bold"
				onClick={onConnect}
			>
				<LinkIcon className="h-4 w-4" />
				{connected ? "CONECTAR OUTRA CONTA" : "CONECTAR"}
			</Button>
			{children}
		</div>
	);
}
