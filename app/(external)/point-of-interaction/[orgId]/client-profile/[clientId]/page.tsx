import ErrorComponent from "@/components/Layouts/ErrorComponent";
import { OrgColorsProvider } from "@/components/Providers/OrgColorsProvider";
import { getClientClubLink } from "@/lib/links/client-club";
import { derivePoiTheme, getPoiThemeStyle } from "@/lib/point-of-interaction/theme";
import { db } from "@/services/drizzle";
import { cashbackProgramBalances, cashbackProgramPrizes, cashbackProgramTransactions } from "@/services/drizzle/schema";
import { and, asc, desc, eq, gt, lte } from "drizzle-orm";
import type { Metadata } from "next";
import ClientProfileContent from "./client-profile-content";

// Página pública com dado de cliente: fora de buscadores.
export const metadata: Metadata = {
	title: "Meu clube",
	robots: { index: false, follow: false },
};

// Janela do aviso de "saldo a vencer" no extrato.
const EXPIRING_WINDOW_DAYS = 30;
// O extrato mostra o recente; o histórico completo é assunto da loja.
const HISTORY_LIMIT = 30;

export default async function ClientProfilePage({
	params,
	searchParams,
}: {
	params: Promise<{ orgId: string; clientId: string }>;
	searchParams: Promise<{ mode?: string; welcome?: string }>;
}) {
	const { orgId, clientId } = await params;
	const { mode, welcome } = await searchParams;
	const interfaceMode = mode === "mobile" ? "mobile" : "kiosk";
	// Chegada via cadastro no fluxo de clube: exibe as boas-vindas ao programa.
	const showWelcome = welcome === "true";

	if (!orgId || !clientId) {
		return <ErrorComponent msg="Oops, parâmetro inválido." />;
	}

	const [org, cashbackProgram, client] = await Promise.all([
		db.query.organizations.findFirst({
			where: (fields, { eq: eqFilter }) => eqFilter(fields.id, orgId),
			columns: {
				id: true,
				nome: true,
				logoUrl: true,
				corPrimaria: true,
				corPrimariaForeground: true,
				corSecundaria: true,
				corSecundariaForeground: true,
			},
		}),
		db.query.cashbackPrograms.findFirst({
			where: (fields, { eq: eqFilter }) => eqFilter(fields.organizacaoId, orgId),
		}),
		// Sem e-mail, CPF ou endereço: a página é pública e só mostra o que o extrato precisa.
		db.query.clients.findFirst({
			where: (fields, { and: andFilter, eq: eqFilter }) => andFilter(eqFilter(fields.id, clientId), eqFilter(fields.organizacaoId, orgId)),
			columns: {
				id: true,
				nome: true,
				telefone: true,
				dataInsercao: true,
				metadataTotalCompras: true,
			},
		}),
	]);

	if (!org) return <ErrorComponent msg="Organização não encontrada" />;
	if (!cashbackProgram) return <ErrorComponent msg="Programa de cashback não encontrado" />;
	if (!client) return <ErrorComponent msg="Cliente não encontrado" />;

	const now = new Date();
	const expiringWindowEnd = new Date(now.getTime() + EXPIRING_WINDOW_DAYS * 24 * 60 * 60 * 1000);

	const [balance, transactions, expiringAccumulations, rewards, clubLink] = await Promise.all([
		db.query.cashbackProgramBalances.findFirst({
			where: and(eq(cashbackProgramBalances.clienteId, clientId), eq(cashbackProgramBalances.organizacaoId, orgId)),
			columns: { saldoValorDisponivel: true, dataAdesao: true },
		}),
		db.query.cashbackProgramTransactions.findMany({
			where: and(eq(cashbackProgramTransactions.clienteId, clientId), eq(cashbackProgramTransactions.organizacaoId, orgId)),
			columns: { id: true, tipo: true, valor: true, valorRestante: true, dataInsercao: true, expiracaoData: true },
			orderBy: [desc(cashbackProgramTransactions.dataInsercao)],
			limit: HISTORY_LIMIT,
		}),
		db.query.cashbackProgramTransactions.findMany({
			where: and(
				eq(cashbackProgramTransactions.clienteId, clientId),
				eq(cashbackProgramTransactions.organizacaoId, orgId),
				eq(cashbackProgramTransactions.tipo, "ACÚMULO"),
				eq(cashbackProgramTransactions.status, "ATIVO"),
				gt(cashbackProgramTransactions.valorRestante, 0),
				gt(cashbackProgramTransactions.expiracaoData, now),
				lte(cashbackProgramTransactions.expiracaoData, expiringWindowEnd),
			),
			columns: { valorRestante: true, expiracaoData: true },
		}),
		cashbackProgram.modalidadeRecompensasPermitida
			? db.query.cashbackProgramPrizes.findMany({
					where: and(eq(cashbackProgramPrizes.programaId, cashbackProgram.id), eq(cashbackProgramPrizes.ativo, true)),
					columns: { id: true, titulo: true, valor: true, imagemCapaUrl: true },
					orderBy: [asc(cashbackProgramPrizes.valor)],
				})
			: Promise.resolve([]),
		// O link pessoal do extrato (lib/links): sempre o mesmo para este cliente.
		getClientClubLink({ organizacaoId: orgId, clienteId: client.id, origem: "PONTO_INTERACAO", origin: "" }).catch((error) => {
			console.error("[CLIENT_PROFILE] Failed to resolve club link.", error);
			return null;
		}),
	]);

	if (!balance) {
		return <ErrorComponent msg="Saldo de cashback não encontrado para este cliente." />;
	}

	// Uma ação de balcão só faz sentido no totem, e só se o programa deixa o POI pontuar ou resgatar.
	const canStartTransaction =
		interfaceMode === "kiosk" &&
		cashbackProgram.ativo &&
		(cashbackProgram.acumuloPermitirViaPontoIntegracao || cashbackProgram.resgatePermitirViaPontoIntegracao);

	return (
		<OrgColorsProvider
			scoped
			corPrimaria={org.corPrimaria}
			corPrimariaForeground={org.corPrimariaForeground}
			corSecundaria={org.corSecundaria}
			corSecundariaForeground={org.corSecundariaForeground}
		>
			<div className="contents" style={getPoiThemeStyle(derivePoiTheme(org))}>
				<ClientProfileContent
					org={{ id: org.id, nome: org.nome, logoUrl: org.logoUrl }}
					mode={interfaceMode}
					showWelcome={showWelcome}
					cashbackProgram={cashbackProgram}
					client={client}
					balance={balance}
					transactions={transactions}
					expiringAccumulations={expiringAccumulations}
					rewards={rewards}
					clubLinkCode={clubLink?.codigo ?? null}
					canStartTransaction={canStartTransaction}
				/>
			</div>
		</OrgColorsProvider>
	);
}
