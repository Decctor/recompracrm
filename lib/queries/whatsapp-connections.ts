import type { TGetWhatsappConnectionTestOutput } from "@/app/api/whatsapp-connections/connection-test/route";
import type { TGetWhatsappChannelStatusOutput } from "@/app/api/whatsapp-connections/channel-status/route";
import type { TGetWhatsappConnectionsOutput } from "@/app/api/whatsapp-connections/route";
import type { TGetWhatsappBusinessProfileOutput } from "@/app/api/whatsapp-connections/business-profile/route";
import type { TGetWhatsappChannelOverviewOutput } from "@/app/api/whatsapp-connections/overview/route";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";

async function fetchWhatsappConnection() {
	try {
		const { data } = await axios.get<TGetWhatsappConnectionsOutput>("/api/whatsapp-connections");
		return data.data;
	} catch (error) {
		console.error("Error fetching whatsapp connection", error);
		throw error;
	}
}

export function useWhatsappConnections() {
	return {
		...useQuery({
			queryKey: ["whatsapp-connection"],
			queryFn: fetchWhatsappConnection,
		}),
		queryKey: ["whatsapp-connection"],
	};
}

async function fetchWhatsappConnectionTest(telefoneId: string) {
	const params = new URLSearchParams({ telefoneId });
	const { data } = await axios.get<TGetWhatsappConnectionTestOutput>(`/api/whatsapp-connections/connection-test?${params.toString()}`);
	return data.data.teste;
}

/**
 * Estado da mensagem de teste de um número. Enquanto o modelo de teste está em revisão na Meta ou
 * a mensagem foi enviada e espera a entrega, consulta de novo a cada 20 s.
 */
export function useWhatsappConnectionTest({ telefoneId, enabled = true }: { telefoneId: string | null; enabled?: boolean }) {
	const queryKey = ["whatsapp-connection-test", telefoneId];
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchWhatsappConnectionTest(telefoneId as string),
			enabled: enabled && !!telefoneId,
			refetchInterval: (query) => {
				const status = query.state.data?.status;
				return status === "AGUARDANDO_MODELO" || status === "ENVIADO" ? 20_000 : false;
			},
		}),
		queryKey,
	};
}

async function fetchWhatsappChannelStatus() {
	const { data } = await axios.get<TGetWhatsappChannelStatusOutput>("/api/whatsapp-connections/channel-status");
	return data.data;
}

/** Os cinco passos do canal de cada número oficial, mais o destino sugerido para o teste. */
export function useWhatsappChannelStatus({ enabled = true }: { enabled?: boolean } = {}) {
	const queryKey = ["whatsapp-channel-status"];
	return {
		...useQuery({ queryKey, queryFn: fetchWhatsappChannelStatus, enabled }),
		queryKey,
	};
}

async function fetchWhatsappChannelOverview() {
	const { data } = await axios.get<TGetWhatsappChannelOverviewOutput>("/api/whatsapp-connections/overview");
	return data.data;
}

/** Uso de cada número (envios de 30 dias, conversas, janela de sincronização) para a página do canal. */
export function useWhatsappChannelOverview({ enabled = true }: { enabled?: boolean } = {}) {
	const queryKey = ["whatsapp-channel-overview"];
	return {
		...useQuery({ queryKey, queryFn: fetchWhatsappChannelOverview, enabled }),
		queryKey,
	};
}

async function fetchWhatsappBusinessProfile(phoneId: string) {
	const params = new URLSearchParams({ phoneId });
	const { data } = await axios.get<TGetWhatsappBusinessProfileOutput>(`/api/whatsapp-connections/business-profile?${params.toString()}`);
	return data.data;
}

/**
 * Perfil comercial do número, coexistência e estado do nome de exibição, lidos na Meta a cada
 * consulta (não há cópia local do perfil).
 */
export function useWhatsappBusinessProfile({ phoneId, enabled = true }: { phoneId: string | null; enabled?: boolean }) {
	const queryKey = ["whatsapp-business-profile", phoneId];
	return {
		...useQuery({
			queryKey,
			queryFn: () => fetchWhatsappBusinessProfile(phoneId as string),
			enabled: enabled && !!phoneId,
			staleTime: 60_000,
			retry: 1,
		}),
		queryKey,
	};
}
