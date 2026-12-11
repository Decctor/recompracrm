"use client";

import { Button } from "@/components/ui/button";
import { Callout } from "@/components/ui/callout";
import { Section } from "@/components/ui/section";
import ErrorComponent from "@/components/Layouts/ErrorComponent";
import { WhatsappConnectResultNotice } from "@/components/WhatsappConnections/WhatsappConnectResultNotice";
import { getErrorMessage } from "@/lib/errors";
import { formatToPhone } from "@/lib/formatting";
import { disconnectInternalGateway } from "@/lib/mutations/internal-gateway";
import { requestWhatsappAssist } from "@/lib/mutations/onboarding";
import { reactivateWhatsappPhone } from "@/lib/mutations/whatsapp-connections";
import { appRoutes } from "@/lib/navigation/routes";
import { useWhatsappChannelOverview, useWhatsappChannelStatus, useWhatsappConnections } from "@/lib/queries/whatsapp-connections";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, Plus, QrCode } from "lucide-react";
import { parseAsString, useQueryState } from "nuqs";
import { type ReactNode, useMemo, useState } from "react";
import { toast } from "sonner";
import { MetaSignupWalkthrough } from "./_components/meta-signup-walkthrough";
import type { TWhatsappNumberView, TWhatsappPagePermissions } from "./_components/types";
import { HelpButton, WhatsappEmptyState } from "./_components/whatsapp-empty-state";
import {
	WHATSAPP_CHANNEL_QUERY_KEYS,
	WhatsappAccessSection,
	WhatsappProfileSection,
	WhatsappSyncSection,
	WhatsappTemplatesSection,
} from "./_components/whatsapp-number-sections";
import { WhatsappNumberStats, WhatsappNumberSummary } from "./_components/whatsapp-number-summary";
import { DeactivatedRow, WhatsappNumbersTable } from "./_components/whatsapp-numbers-table";
import { WhatsappStoreLink } from "./_components/whatsapp-store-link";

/*
 * O canal do WhatsApp numa página só, sem abas: sem número, o caminho até a Meta; com número, quem
 * ele é, se está pronto, como está indo, e o que dá para mudar. Com mais de um número, uma lista
 * escolhe qual o resto da página detalha (`?phoneId=` na URL, para dar para mandar o link).
 */

type WhatsappPageProps = {
	permissions: TWhatsappPagePermissions;
	storeName: string;
	userFirstName: string;
};

const CONNECT_HREF = `/api/integrations/whatsapp/auth?${new URLSearchParams({ redirectTo: appRoutes.channels.whatsapp() }).toString()}`;

export default function WhatsappPage({ permissions, storeName, userFirstName }: WhatsappPageProps) {
	const queryClient = useQueryClient();
	const connections = useWhatsappConnections();
	const channel = useWhatsappChannelStatus();
	const overview = useWhatsappChannelOverview();
	const [selectedParam, setSelectedParam] = useQueryState("phoneId", parseAsString);
	const [walkthrough, setWalkthrough] = useState<{ open: boolean; step: number }>({ open: false, step: 0 });

	function invalidateChannel() {
		for (const queryKey of WHATSAPP_CHANNEL_QUERY_KEYS) queryClient.invalidateQueries({ queryKey: [...queryKey] });
	}

	const help = useMutation({
		mutationKey: ["request-whatsapp-assist"],
		mutationFn: requestWhatsappAssist,
		onSuccess: (data) => {
			if (!data.data.enviado) toast.error(data.message);
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	const helpState = help.isPending ? "pending" : help.data?.data.enviado ? "sent" : "idle";

	const reactivate = useMutation({
		mutationKey: ["reactivate-whatsapp-phone"],
		mutationFn: (phoneId: string) => reactivateWhatsappPhone({ phoneId }),
		onSuccess: (data) => toast.success(data.message),
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: invalidateChannel,
	});

	const gatewayDisconnect = useMutation({
		mutationKey: ["disconnect-internal-gateway"],
		mutationFn: disconnectInternalGateway,
		onSuccess: (data) => toast.success(data.message),
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: invalidateChannel,
	});

	const { numbers, deactivated, legacyGateway } = useMemo(() => {
		const all = connections.data ?? [];
		const meta = all.filter((connection) => connection.tipoConexao === "META_CLOUD_API");
		const numbers: TWhatsappNumberView[] = meta.flatMap((connection) =>
			connection.telefones.map((phone) => ({
				phone,
				connection,
				numerosNaConexao: connection.telefones.length,
				status: channel.data?.telefones.find((entry) => entry.id === phone.id) ?? null,
				overview: overview.data?.telefones.find((entry) => entry.id === phone.id) ?? null,
			})),
		);
		return {
			numbers,
			deactivated: meta.flatMap((connection) => connection.telefonesDesativados),
			legacyGateway: all.filter((connection) => connection.tipoConexao === "INTERNAL_GATEWAY"),
		};
	}, [connections.data, channel.data, overview.data]);

	const selected = numbers.find((number) => number.phone.id === selectedParam) ?? numbers[0] ?? null;

	if (connections.isLoading) return <WhatsappPageSkeleton />;
	if (connections.isError) return <ErrorComponent msg={getErrorMessage(connections.error)} />;

	const openWalkthrough = (step = 0) => setWalkthrough({ open: true, step });

	return (
		<div className="flex w-full flex-col gap-3">
			<WhatsappConnectResultNotice onConnected={invalidateChannel} />

			{legacyGateway.length > 0 ? (
				<Callout.Root tone="warning">
					<Callout.Title>
						<QrCode className="size-4" />
						A conexão por QR Code foi descontinuada
					</Callout.Title>
					<Callout.Description>
						O RecompraCRM agora conecta o WhatsApp só pela API oficial da Meta, que não derruba o número e não arrisca bloqueio.{" "}
						{legacyGateway
							.flatMap((connection) => connection.telefones)
							.map((phone) => formatToPhone(phone.numero))
							.join(", ")}{" "}
						{legacyGateway.flatMap((connection) => connection.telefones).length === 1 ? "ainda está conectado" : "ainda estão conectados"} por QR Code.
						Conecte o mesmo número pela Meta e desligue a conexão antiga.
					</Callout.Description>
					{permissions.canManage ? (
						<Callout.Actions>
							{legacyGateway.map((connection) => (
								<Button
									key={connection.id}
									variant="outline"
									size="sm"
									disabled={gatewayDisconnect.isPending}
									onClick={() => gatewayDisconnect.mutate(connection.id)}
								>
									Desligar conexão por QR{legacyGateway.length > 1 ? ` · ${connection.telefones[0]?.nome ?? ""}` : ""}
								</Button>
							))}
						</Callout.Actions>
					) : null}
				</Callout.Root>
			) : null}

			{selected ? (
				<>
					<div className="flex flex-wrap items-center justify-end gap-2">
						<WhatsappStoreLink phoneNumber={selected.phone.numero} storeName={selected.phone.nome} />
						{permissions.canEdit ? (
							<Button asChild variant="outline" size="sm" className="gap-1.5">
								<a href={CONNECT_HREF}>
									<Plus className="size-4" />
									Conectar outro número
								</a>
							</Button>
						) : null}
					</div>

					{numbers.length > 1 ? (
						<WhatsappNumbersTable
							numbers={numbers}
							selectedId={selected.phone.id}
							onSelect={(phoneId) => setSelectedParam(phoneId)}
							deactivated={deactivated}
							canManage={permissions.canManage}
							onReactivate={(phoneId) => reactivate.mutate(phoneId)}
							reactivatingId={reactivate.isPending ? (reactivate.variables ?? null) : null}
						/>
					) : null}

					<WhatsappNumberSummary
						number={selected}
						isOnlyNumber={numbers.length === 1}
						destinoSugerido={channel.data?.destinoSugerido ?? null}
						connectHref={CONNECT_HREF}
					/>
					<WhatsappNumberStats number={selected} windowDays={overview.data?.janelaEnviosDias ?? 30} />

					<div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
						<div className="flex min-w-0 flex-col gap-3">
							<WhatsappProfileSection key={selected.phone.id} number={selected} canEdit={permissions.canEdit} />
							<WhatsappTemplatesSection number={selected} />
						</div>
						<div className="flex min-w-0 flex-col gap-3">
							<WhatsappSyncSection number={selected} contatosWhatsapp={overview.data?.contatosWhatsapp ?? 0} permissions={permissions} />
							<WhatsappAccessSection key={selected.phone.id} number={selected} permissions={permissions} />
						</div>
					</div>

					{numbers.length === 1 && deactivated.length > 0 ? (
						<DeactivatedSection>
							<DeactivatedRow
								phones={deactivated}
								canManage={permissions.canManage}
								onReactivate={(phoneId) => reactivate.mutate(phoneId)}
								reactivatingId={reactivate.isPending ? (reactivate.variables ?? null) : null}
							/>
						</DeactivatedSection>
					) : null}

					<p className="flex flex-wrap items-center justify-center gap-x-1 pt-2 text-xs text-muted-foreground">
						Travou em algo com a Meta?
						<HelpButton state={helpState} onRequest={() => help.mutate()} size="sm" />
					</p>
				</>
			) : (
				<>
					<WhatsappEmptyState
						connectHref={CONNECT_HREF}
						canConnect={permissions.canEdit}
						storeName={storeName}
						onOpenWalkthrough={openWalkthrough}
						onRequestHelp={() => help.mutate()}
						helpState={helpState}
					/>
					{deactivated.length > 0 ? (
						<DeactivatedSection>
							<DeactivatedRow
								phones={deactivated}
								canManage={permissions.canManage}
								onReactivate={(phoneId) => reactivate.mutate(phoneId)}
								reactivatingId={reactivate.isPending ? (reactivate.variables ?? null) : null}
							/>
						</DeactivatedSection>
					) : null}
				</>
			)}

			<MetaSignupWalkthrough
				open={walkthrough.open}
				onOpenChange={(open) => setWalkthrough((current) => ({ ...current, open }))}
				stepIndex={walkthrough.step}
				onStepChange={(step) => setWalkthrough((current) => ({ ...current, step }))}
				storeName={storeName}
				userFirstName={userFirstName}
				onRequestHelp={helpState === "sent" ? undefined : () => help.mutate()}
			/>
		</div>
	);
}

function DeactivatedSection({ children }: { children: ReactNode }) {
	return (
		<Section.Root>
			<Section.Header>
				<Section.Icon className="text-muted-foreground">
					<Archive />
				</Section.Icon>
				<Section.Title className="text-muted-foreground">Números desativados</Section.Title>
			</Section.Header>
			<Section.Bleed>{children}</Section.Bleed>
		</Section.Root>
	);
}

function WhatsappPageSkeleton() {
	return (
		<div aria-busy className="flex w-full flex-col gap-3">
			<div className="h-48 animate-pulse rounded-xl bg-muted" />
			<div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
				{[0, 1, 2, 3].map((index) => (
					<div key={index} className="h-24 animate-pulse rounded-xl bg-muted" />
				))}
			</div>
			<div className="h-64 animate-pulse rounded-xl bg-muted" />
		</div>
	);
}
