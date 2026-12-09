import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { getWhatsappSyncRequestDeadlineAt } from "@/lib/whatsapp/connection-phone-metadata";
import { db } from "@/services/drizzle";
import { campaigns, chats, clients, interactions, whatsappConnectionPhones, whatsappConnections } from "@/services/drizzle/schema";
import dayjs from "dayjs";
import { and, count, eq, gte, inArray, isNotNull } from "drizzle-orm";
import createHttpError from "http-errors";
import { NextResponse } from "next/server";

/**
 * O que a página do canal mostra sobre o uso de cada número, além dos passos do canal
 * (channel-status): envios de campanha dos últimos 30 dias por estado de entrega, conversas no
 * hub e a janela de sincronização da coexistência. Mais os contatos que vieram do WhatsApp, que
 * são da organização (o cliente não guarda por qual número chegou).
 */

const SENDS_WINDOW_DAYS = 30;

async function getWhatsappChannelOverview({ session }: { session: TAuthUserSession }) {
	const organizationId = session.membership?.organizacao.id;
	if (!organizationId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização.");

	const phones = await db
		.select({
			id: whatsappConnectionPhones.id,
			metadados: whatsappConnectionPhones.metadados,
			dataConexao: whatsappConnections.dataInsercao,
		})
		.from(whatsappConnectionPhones)
		.innerJoin(whatsappConnections, eq(whatsappConnections.id, whatsappConnectionPhones.conexaoId))
		.where(and(eq(whatsappConnections.organizacaoId, organizationId), eq(whatsappConnections.tipoConexao, "META_CLOUD_API")));
	const phoneIds = phones.map((phone) => phone.id);

	const since = dayjs().subtract(SENDS_WINDOW_DAYS, "day").toDate();
	const [sendRows, chatRows, [whatsappContacts]] = await Promise.all([
		phoneIds.length > 0
			? db
					.select({ telefoneId: campaigns.whatsappConexaoTelefoneId, statusEnvio: interactions.statusEnvio, total: count() })
					.from(interactions)
					.innerJoin(campaigns, eq(campaigns.id, interactions.campanhaId))
					.where(
						and(
							eq(interactions.organizacaoId, organizationId),
							isNotNull(interactions.campanhaId),
							isNotNull(interactions.statusEnvio),
							gte(interactions.dataInsercao, since),
							inArray(campaigns.whatsappConexaoTelefoneId, phoneIds),
						),
					)
					.groupBy(campaigns.whatsappConexaoTelefoneId, interactions.statusEnvio)
			: Promise.resolve([]),
		phoneIds.length > 0
			? db
					.select({ telefoneId: chats.whatsappConexaoTelefoneId, total: count() })
					.from(chats)
					.where(and(eq(chats.organizacaoId, organizationId), inArray(chats.whatsappConexaoTelefoneId, phoneIds)))
					.groupBy(chats.whatsappConexaoTelefoneId)
			: Promise.resolve([]),
		db
			.select({ total: count() })
			.from(clients)
			.where(and(eq(clients.organizacaoId, organizationId), eq(clients.canalAquisicao, "WHATSAPP"))),
	]);

	const telefones = phones.map((phone) => {
		const sends = sendRows.filter((row) => row.telefoneId === phone.id);
		const sendsWith = (statuses: string[]) =>
			sends.filter((row) => row.statusEnvio && statuses.includes(row.statusEnvio)).reduce((acc, row) => acc + row.total, 0);
		const sync = phone.metadados?.sincronizacaoSmbApp;
		return {
			id: phone.id,
			envios: {
				total: sends.reduce((acc, row) => acc + row.total, 0),
				// Lida também foi entregue: a Meta só manda "read" depois de "delivered".
				entregues: sendsWith(["ENTREGUE", "LIDO"]),
				lidos: sendsWith(["LIDO"]),
				falhas: sendsWith(["FALHOU"]),
			},
			conversas: chatRows.find((row) => row.telefoneId === phone.id)?.total ?? 0,
			sincronizacao: {
				// A Meta só aceita pedir contatos e histórico da coexistência nas 24 h após o onboarding.
				dataLimite: sync?.dataLimiteRequisicao ?? getWhatsappSyncRequestDeadlineAt(phone.dataConexao).toISOString(),
				contatosSolicitadosEm: sync?.contacts?.dataRequisicao ?? null,
				historicoSolicitadoEm: sync?.historicoMensagens?.dataRequisicao ?? null,
			},
		};
	});

	return {
		data: { telefones, janelaEnviosDias: SENDS_WINDOW_DAYS, contatosWhatsapp: whatsappContacts?.total ?? 0 },
		message: "Visão geral do canal consultada.",
	};
}
export type TGetWhatsappChannelOverviewOutput = Awaited<ReturnType<typeof getWhatsappChannelOverview>>;

async function getWhatsappChannelOverviewRoute() {
	const session = await getCurrentSessionUncached();
	if (!session?.membership) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership.permissoes.empresa.visualizar) {
		throw new createHttpError.Forbidden("Você não tem permissão para ver os dados da empresa.");
	}
	return NextResponse.json(await getWhatsappChannelOverview({ session }));
}

export const GET = appApiHandler({ GET: getWhatsappChannelOverviewRoute });

export const dynamic = "force-dynamic";
