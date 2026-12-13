import type { TGetRealtimeTokenOutput } from "@/app/api/realtime/token/route";
import { createClient, type RealtimeChannel } from "@supabase/supabase-js";
import axios from "axios";

// Initialize Supabase client
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL as string;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string;

export const supabaseClient = createClient(supabaseUrl, supabaseAnonKey);

/**
 * Cliente só do Realtime. As tabelas escutadas têm RLS (`drizzle/0184_chats_realtime_rls.sql`) e a
 * chave anon não lê nada nelas: o canal entra com o token de `GET /api/realtime/token`, que diz a
 * organização do membro. Separado de `supabaseClient` porque `accessToken` troca o Authorization de
 * todas as chamadas do cliente, e o storage (inclusive no servidor) segue com a chave anon.
 * O Realtime chama `accessToken` ao conectar e a cada heartbeat; o cache abaixo só busca um token
 * novo perto do vencimento.
 */
export const realtimeClient = createClient(supabaseUrl, supabaseAnonKey, {
	accessToken: async () => (await getRealtimeAccessToken()) ?? supabaseAnonKey,
});

const REALTIME_TOKEN_RENEW_BEFORE_MS = 5 * 60 * 1000;
let realtimeTokenCache: { token: string; expiresAtMs: number } | null = null;
let realtimeTokenRequest: Promise<{ token: string; expiresAtMs: number }> | null = null;

/** Token do Realtime em cache; null quando a sessão não emite um (sem login, sem secret no servidor). */
export async function getRealtimeAccessToken(): Promise<string | null> {
	if (typeof window === "undefined") return null;
	if (realtimeTokenCache && realtimeTokenCache.expiresAtMs - Date.now() > REALTIME_TOKEN_RENEW_BEFORE_MS) return realtimeTokenCache.token;
	if (!realtimeTokenRequest) {
		realtimeTokenRequest = axios
			.get<TGetRealtimeTokenOutput>("/api/realtime/token")
			.then(({ data }) => {
				const entry = { token: data.data.token, expiresAtMs: new Date(data.data.expiraEm).getTime() };
				realtimeTokenCache = entry;
				return entry;
			})
			.finally(() => {
				realtimeTokenRequest = null;
			});
	}
	try {
		return (await realtimeTokenRequest).token;
	} catch (error) {
		console.error("[REALTIME] Falha ao obter o token:", error);
		return null;
	}
}

type TRealtimeSubscribeCallback = Parameters<RealtimeChannel["subscribe"]>[0];
const removedRealtimeChannels = new WeakSet<RealtimeChannel>();

/**
 * `channel.subscribe` só depois do token: o join leva o token do momento da inscrição, e um join
 * com a chave anon não recebe evento nenhum (sem erro). Sem token, devolve CHANNEL_ERROR para a tela
 * cair na contingência (polling) em vez de ficar muda.
 */
export function subscribeRealtimeChannel(channel: RealtimeChannel, callback?: TRealtimeSubscribeCallback) {
	void getRealtimeAccessToken().then(async (token) => {
		if (removedRealtimeChannels.has(channel)) return;
		if (!token) {
			callback?.("CHANNEL_ERROR" as Parameters<NonNullable<TRealtimeSubscribeCallback>>[0], new Error("Token de tempo real indisponível."));
			return;
		}
		await realtimeClient.realtime.setAuth(token);
		if (removedRealtimeChannels.has(channel)) return;
		channel.subscribe(callback);
	});
	return channel;
}

export function removeRealtimeChannel(channel: RealtimeChannel) {
	removedRealtimeChannels.add(channel);
	return realtimeClient.removeChannel(channel);
}

let realtimeChannelSequence = 0;

/**
 * Cria um canal de realtime com nome único por inscrição.
 *
 * `supabaseClient.channel(nome)` devolve o canal **existente** quando já há um com o mesmo nome, e
 * `subscribe()` só entra de fato quando esse canal está `closed`. Já `removeChannel()` deixa o
 * canal em `leaving` e só o tira da lista quando o servidor confirma a saída. Logo, desmontar e
 * montar de novo com o mesmo nome dentro dessa janela (StrictMode, troca rápida de conversa, uma
 * dependência instável no efeito) devolvia o canal moribundo, o `subscribe()` virava um no-op
 * silencioso e a tela ficava sem realtime — a lista atualizava e a conversa aberta não.
 * O sufixo garante que cada inscrição tenha o seu canal, independente do ciclo do anterior.
 */
export function createRealtimeChannel(name: string) {
	realtimeChannelSequence += 1;
	return realtimeClient.channel(`${name}-${realtimeChannelSequence}`);
}
