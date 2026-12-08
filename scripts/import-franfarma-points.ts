import "@/utils/scripts/load-next-env";

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { formatToCPForCNPJ } from "@/lib/formatting";
import { isValidCpfCnpj } from "@/lib/validation";
import { connection, type DBTransaction, db } from "@/services/drizzle";
import { cashbackProgramBalances, cashbackProgramTransactions, clients } from "@/services/drizzle/schema";
import dayjs from "dayjs";
import { and, eq, inArray, sql } from "drizzle-orm";
import * as XLSX from "xlsx";

/**
 * Virada da Fran Farma para o clube de benefícios: zera o saldo do período de teste e importa o
 * retrato de saldo do app de fidelidade anterior.
 *
 * 1. ZERAGEM. O teste acumulou pontos pelas vendas do ERP; a planilha do app anterior já conta essas
 *    compras, então elas sairiam em dobro. Todo ACÚMULO ainda ativo de venda até o `--corte` (o
 *    momento da extração da planilha) vira EXPIRADO com `metadados.motivoExpiracao = ZERO_REASON`.
 *    Expirar, e não apagar nem só pôr o saldo em 0: o lançamento fica no histórico e a guarda de
 *    idempotência de `accumulateCashbackForClient` continua vendo a venda, então uma venda do
 *    teste reenviada ou editada pelo ERP não acumula de novo (só VENDA_REATRIBUIDA e
 *    VENDA_DESCONFIRMADA liberam reacúmulo). Cada cliente ganha um lançamento EXPIRAÇÃO com o que
 *    perdeu, e o saldo é reescrito a partir do que sobrou depois do corte: disponível e acumulado
 *    total pelos ACÚMULOs posteriores, resgatado total em 0. Vendas depois do corte continuam
 *    valendo. Reexecutável (`--somente-zerar`): só pega o que ainda está ativo, ou seja, vendas
 *    antigas que o ERP entregou atrasado.
 *
 * 2. IMPORTAÇÃO. A planilha (NOME, CPF, SEXO, DATA DE NASCIMENTO, SALDO) é um retrato sem
 *    histórico: cada cliente recebe UM ACÚMULO avulso (sem venda) marcado com
 *    `metadados.importacao = IMPORT_TAG`. Programa em PONTOS, 1 real = 1 ponto, então o saldo
 *    entra como veio. `--taxa` só é obrigatória num programa em DINHEIRO.
 *    Match por CPF/CNPJ (a planilha não traz telefone). Quando o mesmo documento tem mais de um
 *    cliente no CRM, o saldo vai para o canônico (`pickCanonicalClient`). Linhas com saldo e sem
 *    match viram clientes novos (nome, CPF e nascimento), salvo com --sem-criar-clientes.
 *    Reexecução: os ACÚMULOs da carga anterior são removidos antes de importar, e o reset recusa
 *    se algum já foi consumido ou expirado (a virada já aconteceu; reimportar duplicaria pontos).
 *
 * Uso:
 *   node --conditions=react-server --import tsx scripts/import-franfarma-points.ts \
 *     --file ./saldo-franfarma.xlsx --corte 2026-12-06T23:59:59-03:00 \
 *     [--validade-dias 365] [--sem-criar-clientes] [--taxa N] [--somente-zerar] [--apply]
 *
 * Sem --apply, só gera os relatórios (match em CSV + resumo da zeragem) em
 * scripts/output/franfarma-points/. Com --apply, grava antes um backup JSON do ledger e dos saldos.
 */

const ORGANIZATION_ID = "76e37c1c-927b-4f2c-88e5-104f07aa836a"; // Fran Farma
const IMPORT_TAG = "FRANFARMA_PONTOS";
const ZERO_REASON = "ZERAGEM_VIRADA_FRANFARMA";
const BATCH_SIZE = 500;
const OUTPUT_DIR = path.join("scripts", "output", "franfarma-points");
// Validade dos pontos migrados, contada da importação. A carga inteira vence no mesmo dia.
const DEFAULT_VALIDITY_DAYS = 365;

type TArgs = {
	file: string | null;
	cutoff: Date;
	rate: number;
	validityDays: number;
	createMissingClients: boolean;
	zeroOnly: boolean;
	apply: boolean;
};

function getArgValue(name: string) {
	const prefix = `--${name}=`;
	const inline = process.argv.find((arg) => arg.startsWith(prefix));
	if (inline) return inline.slice(prefix.length);
	const index = process.argv.indexOf(`--${name}`);
	if (index >= 0) return process.argv[index + 1] ?? null;
	return null;
}

function parseArgs(terminology: string): TArgs {
	const zeroOnly = process.argv.includes("--somente-zerar");
	const file = getArgValue("file");
	if (!file && !zeroOnly) throw new Error("Informe --file <planilha.xlsx>.");

	// Sem default de propósito: o corte é o instante da extração da planilha, e errar para mais
	// apaga compras que a planilha não conta; para menos, conta compras em dobro.
	const cutoffRaw = getArgValue("corte");
	if (!cutoffRaw || !/[zZ]|[+-]\d{2}:\d{2}$/.test(cutoffRaw)) {
		throw new Error("Informe --corte com fuso, ex.: --corte 2026-12-06T23:59:59-03:00 (o momento em que a planilha foi extraída).");
	}
	const cutoff = new Date(cutoffRaw);
	if (Number.isNaN(cutoff.getTime())) throw new Error(`--corte inválido: ${cutoffRaw}`);
	if (cutoff.getTime() > Date.now()) throw new Error("--corte está no futuro.");

	const rateRaw = getArgValue("taxa");
	if (!rateRaw && terminology !== "PONTOS") {
		throw new Error(
			"O programa está em DINHEIRO: informe --taxa <reais por ponto> (ex.: --taxa 0.01 para 100 pontos = R$ 1,00). Não há default: é decisão comercial.",
		);
	}
	const rate = rateRaw ? Number(rateRaw) : 1;
	if (!Number.isFinite(rate) || rate <= 0) throw new Error("--taxa precisa ser um número positivo.");

	const validityRaw = getArgValue("validade-dias");
	const validityDays = validityRaw ? Number(validityRaw) : DEFAULT_VALIDITY_DAYS;
	if (!Number.isInteger(validityDays) || validityDays <= 0) throw new Error("--validade-dias precisa ser um inteiro positivo.");

	return {
		file,
		cutoff,
		rate,
		validityDays,
		createMissingClients: !process.argv.includes("--sem-criar-clientes"),
		zeroOnly,
		apply: process.argv.includes("--apply"),
	};
}

// ---------------------------------------------------------------------------------------------
// Planilha
// ---------------------------------------------------------------------------------------------

type TSheetRow = {
	line: number;
	document: string; // só dígitos, zeros à esquerda restaurados
	name: string;
	birthDate: Date | null;
	points: number;
};

function restoreDocumentDigits(raw: unknown) {
	const digits = String(raw ?? "").replace(/\D/g, "");
	if (!digits) return "";
	// Se o Excel tratar a coluna como número, CPF que começa com zero perde os zeros. 12–14 dígitos só pode ser CNPJ.
	return digits.length <= 11 ? digits.padStart(11, "0") : digits.padStart(14, "0");
}

/** Serial de data do Excel → meia-noite do dia (é como `data_nascimento` está gravado na base). */
function excelSerialToDate(raw: unknown) {
	if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
	const parsed = XLSX.SSF.parse_date_code(raw);
	if (!parsed || parsed.y < 1900 || parsed.y > new Date().getFullYear()) return null;
	return new Date(Date.UTC(parsed.y, parsed.m - 1, parsed.d));
}

function readSheet(file: string): TSheetRow[] {
	const workbook = XLSX.read(readFileSync(file));
	const sheet = workbook.Sheets[workbook.SheetNames[0]];
	const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null });
	const header = (rows[0] ?? []).map((cell) => String(cell ?? "").trim().toUpperCase());
	const expected = ["NOME", "CPF", "SEXO", "DATA DE NASCIMENTO", "SALDO"];
	if (expected.some((column, index) => header[index] !== column)) {
		throw new Error(`Cabeçalho inesperado: ${JSON.stringify(header)}. Esperado: ${JSON.stringify(expected)}.`);
	}

	return rows
		.slice(1)
		.map((row, index) => ({
			line: index + 2,
			document: restoreDocumentDigits(row[1]),
			name: String(row[0] ?? "").trim(),
			birthDate: excelSerialToDate(row[3]),
			points: Number(row[4] ?? 0),
		}))
		.filter((row) => row.document || row.name);
}

// ---------------------------------------------------------------------------------------------
// Match
// ---------------------------------------------------------------------------------------------

type TCrmClient = {
	id: string;
	nome: string;
	cpfCnpj: string | null;
	idExterno: string | null;
	totalCompras: number;
	ultimaCompraData: Date | null;
	dataInsercao: Date | null;
};

type TMatchMethod = "CPF" | "CPF_DUPLICADO_CRM" | "NOVO_CLIENTE" | "SEM_MATCH";

type TMatch = {
	row: TSheetRow;
	method: TMatchMethod;
	client: TCrmClient | null;
	candidates: TCrmClient[];
	alerts: string[];
};

function nameTokens(name: string) {
	return name
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toUpperCase()
		.replace(/[^A-Z ]/g, " ")
		.split(/\s+/)
		.filter((token) => token.length > 2);
}

/** Fração dos tokens do nome mais curto presentes no outro (0–1). */
function nameOverlap(a: string, b: string) {
	const tokensA = new Set(nameTokens(a));
	const tokensB = new Set(nameTokens(b));
	if (!tokensA.size || !tokensB.size) return 0;
	let shared = 0;
	for (const token of tokensA) if (tokensB.has(token)) shared++;
	return shared / Math.min(tokensA.size, tokensB.size);
}

/**
 * Entre clientes do CRM com o mesmo documento, o canônico é o que recebe as vendas: o cadastro do
 * ERP (`idExterno`), depois quem mais comprou, comprou por último e, por fim, o cadastro mais antigo.
 * O merge de clientes consolida saldo, então a escolha só importa até a deduplicação.
 */
function pickCanonicalClient(candidates: TCrmClient[]) {
	return [...candidates].sort((a, b) => {
		if (!!a.idExterno !== !!b.idExterno) return a.idExterno ? -1 : 1;
		if (a.totalCompras !== b.totalCompras) return b.totalCompras - a.totalCompras;
		const lastA = a.ultimaCompraData?.getTime() ?? 0;
		const lastB = b.ultimaCompraData?.getTime() ?? 0;
		if (lastA !== lastB) return lastB - lastA;
		return (a.dataInsercao?.getTime() ?? 0) - (b.dataInsercao?.getTime() ?? 0);
	})[0];
}

function matchRows(rows: TSheetRow[], crmClients: TCrmClient[]): TMatch[] {
	const byDocument = new Map<string, TCrmClient[]>();
	for (const client of crmClients) {
		const document = restoreDocumentDigits(client.cpfCnpj);
		if (!document) continue;
		const list = byDocument.get(document);
		if (list) list.push(client);
		else byDocument.set(document, [client]);
	}

	return rows.map((row) => {
		const alerts: string[] = [];
		if (!isValidCpfCnpj(row.document)) alerts.push("DOCUMENTO_INVALIDO");
		if (row.points < 0) alerts.push("SALDO_NEGATIVO_IGNORADO");

		const documentHits = byDocument.get(row.document) ?? [];
		if (documentHits.length === 0) return { row, method: "SEM_MATCH", client: null, candidates: [], alerts };

		const client = pickCanonicalClient(documentHits);
		if (nameOverlap(row.name, client.nome) < 0.5) alerts.push("NOME_DIVERGENTE");
		return { row, method: documentHits.length > 1 ? "CPF_DUPLICADO_CRM" : "CPF", client, candidates: documentHits, alerts };
	});
}

/** Linhas que viram cliente novo: sem match, com documento, nome e saldo a importar. */
const shouldCreateClient = (match: TMatch) => match.method === "SEM_MATCH" && !!match.row.document && !!match.row.name && match.row.points > 0;

// ---------------------------------------------------------------------------------------------
// Relatório
// ---------------------------------------------------------------------------------------------

const roundMoney = (value: number) => Math.round(value * 100) / 100;
const importablePoints = (match: TMatch) => Math.max(0, match.row.points);

function csvCell(value: unknown) {
	const text = value === null || value === undefined ? "" : String(value);
	return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function writeMatchReport(matches: TMatch[], args: TArgs, stamp: string) {
	mkdirSync(OUTPUT_DIR, { recursive: true });

	const header = ["linha", "documento", "nome", "pontos_planilha", "valor_importado", "metodo", "cliente_id", "cliente_nome", "cliente_documento", "clientes_mesmo_documento", "alertas"];
	const lines = matches.map((match) =>
		[
			match.row.line,
			formatToCPForCNPJ(match.row.document),
			match.row.name,
			match.row.points.toFixed(2).replace(".", ","),
			roundMoney(importablePoints(match) * args.rate).toFixed(2).replace(".", ","),
			match.method,
			match.client?.id,
			match.client?.nome,
			match.client?.cpfCnpj,
			match.candidates.length > 1 ? match.candidates.map((client) => client.id).join(" | ") : "",
			match.alerts.join(" | "),
		]
			.map(csvCell)
			.join(";"),
	);
	const csvPath = path.join(OUTPUT_DIR, `match-${stamp}.csv`);
	// BOM para o Excel abrir acentos corretamente.
	writeFileSync(csvPath, `﻿${[header.join(";"), ...lines].join("\n")}`);

	// Resumo só do que tem saldo: linhas zeradas não geram lançamento.
	const withBalance = matches.filter((match) => importablePoints(match) > 0);
	const totalPoints = withBalance.reduce((sum, match) => sum + importablePoints(match), 0);
	const summary: Record<string, { linhas: number; pctLinhas: string; pontos: number; pctPontos: string }> = {};
	for (const match of withBalance) {
		const entry = (summary[match.method] ??= { linhas: 0, pctLinhas: "", pontos: 0, pctPontos: "" });
		entry.linhas++;
		entry.pontos += importablePoints(match);
	}
	for (const entry of Object.values(summary)) {
		entry.pctLinhas = `${((100 * entry.linhas) / withBalance.length).toFixed(1)}%`;
		entry.pctPontos = `${((100 * entry.pontos) / totalPoints).toFixed(1)}%`;
		entry.pontos = roundMoney(entry.pontos);
	}

	const alertCounts: Record<string, number> = {};
	for (const match of matches) for (const alert of match.alerts) alertCounts[alert] = (alertCounts[alert] ?? 0) + 1;

	const report = {
		arquivo: path.resolve(args.file ?? ""),
		taxa: args.rate,
		validadeDias: args.validityDays,
		linhasPlanilha: matches.length,
		linhasComSaldo: withBalance.length,
		pontosTotal: roundMoney(totalPoints),
		valorTotalImportado: roundMoney(totalPoints * args.rate),
		clientesNovosACriar: args.createMissingClients ? matches.filter(shouldCreateClient).length : 0,
		porMetodoComSaldo: summary,
		alertas: alertCounts,
		csv: path.resolve(csvPath),
	};
	writeFileSync(path.join(OUTPUT_DIR, `match-${stamp}.json`), JSON.stringify(report, null, 2));
	return report;
}

// ---------------------------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------------------------

async function loadProgram() {
	const programs = await db.query.cashbackPrograms.findMany({
		where: (fields, { and, eq }) => and(eq(fields.organizacaoId, ORGANIZATION_ID), eq(fields.ativo, true)),
	});
	if (programs.length !== 1) throw new Error(`Esperado 1 programa de cashback ativo, encontrado ${programs.length}.`);
	return programs[0];
}

async function loadCrmClients(): Promise<TCrmClient[]> {
	const rows = await db
		.select({
			id: clients.id,
			nome: clients.nome,
			cpfCnpj: clients.cpfCnpj,
			idExterno: clients.idExterno,
			totalCompras: clients.metadataTotalCompras,
			ultimaCompraData: clients.ultimaCompraData,
			dataInsercao: clients.dataInsercao,
		})
		.from(clients)
		.where(eq(clients.organizacaoId, ORGANIZATION_ID));
	return rows.map((row) => ({ ...row, totalCompras: row.totalCompras ?? 0 }));
}

function chunk<T>(items: T[], size: number) {
	const chunks: T[][] = [];
	for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size));
	return chunks;
}

/** `timestamp without time zone` guarda UTC: o corte vai como texto UTC, nunca como Date no template. */
const toDbTimestamp = (date: Date) => date.toISOString().replace("T", " ").replace("Z", "");

async function backupLedger(programId: string, stamp: string) {
	mkdirSync(OUTPUT_DIR, { recursive: true });
	const transactions = await db
		.select()
		.from(cashbackProgramTransactions)
		.where(and(eq(cashbackProgramTransactions.organizacaoId, ORGANIZATION_ID), eq(cashbackProgramTransactions.programaId, programId)));
	const balances = await db
		.select()
		.from(cashbackProgramBalances)
		.where(and(eq(cashbackProgramBalances.organizacaoId, ORGANIZATION_ID), eq(cashbackProgramBalances.programaId, programId)));
	const file = path.join(OUTPUT_DIR, `backup-${stamp}.json`);
	writeFileSync(file, JSON.stringify({ geradoEm: new Date().toISOString(), programId, transactions, balances }));
	return { file: path.resolve(file), transactions: transactions.length, balances: balances.length };
}

// ---------------------------------------------------------------------------------------------
// Zeragem
// ---------------------------------------------------------------------------------------------

/** ACÚMULOs do teste que a zeragem expira: ativos, com saldo, de antes do corte, fora da carga. */
const zeroableFilter = (programId: string, cutoff: Date) => sql`
	t.organizacao_id = ${ORGANIZATION_ID} and t.programa_id = ${programId}
	and t.tipo = 'ACÚMULO' and t.status = 'ATIVO' and t.valor_restante > 0
	and t.data_insercao <= ${toDbTimestamp(cutoff)}::timestamp
	and coalesce(t.metadados->>'importacao', '') <> ${IMPORT_TAG}
`;

async function previewZero(programId: string, cutoff: Date) {
	const [row] = (await db.execute(sql`
		select
			(select count(*) from ${cashbackProgramTransactions} t where ${zeroableFilter(programId, cutoff)}) as acumulos_a_expirar,
			(select count(distinct t.cliente_id) from ${cashbackProgramTransactions} t where ${zeroableFilter(programId, cutoff)}) as clientes_afetados,
			(select round(coalesce(sum(t.valor_restante), 0)::numeric, 2) from ${cashbackProgramTransactions} t where ${zeroableFilter(programId, cutoff)}) as pontos_a_expirar,
			(select count(*) from ${cashbackProgramTransactions} t
				where t.organizacao_id = ${ORGANIZATION_ID} and t.programa_id = ${programId} and t.tipo = 'ACÚMULO'
				and t.data_insercao > ${toDbTimestamp(cutoff)}::timestamp and coalesce(t.metadados->>'importacao', '') <> ${IMPORT_TAG}) as acumulos_mantidos_apos_corte,
			(select count(*) from ${cashbackProgramTransactions} t
				where t.organizacao_id = ${ORGANIZATION_ID} and t.programa_id = ${programId} and t.tipo = 'RESGATE'
				and t.data_insercao > ${toDbTimestamp(cutoff)}::timestamp) as resgates_apos_corte,
			(select round(coalesce(sum(b.saldo_valor_disponivel), 0)::numeric, 2) from ${cashbackProgramBalances} b
				where b.organizacao_id = ${ORGANIZATION_ID} and b.programa_id = ${programId}) as saldo_disponivel_atual,
			(select round(coalesce(sum(b.saldo_valor_acumulado_total), 0)::numeric, 2) from ${cashbackProgramBalances} b
				where b.organizacao_id = ${ORGANIZATION_ID} and b.programa_id = ${programId}) as acumulado_total_atual,
			(select round(coalesce(sum(b.saldo_valor_resgatado_total), 0)::numeric, 2) from ${cashbackProgramBalances} b
				where b.organizacao_id = ${ORGANIZATION_ID} and b.programa_id = ${programId}) as resgatado_total_atual
	`)) as unknown as Record<string, string | number>[];
	return row;
}

/**
 * Ver o cabeçalho. Numa transação só, com os saldos do programa travados: uma venda que o ERP
 * entrega no meio não lê um saldo pela metade.
 */
async function zeroTestBalances(programId: string, cutoff: Date) {
	const cutoffDb = toDbTimestamp(cutoff);
	return db.transaction(async (tx: DBTransaction) => {
		await tx.execute(sql`set local lock_timeout = '15s'`);
		await tx.execute(sql`
			select 1 from ${cashbackProgramBalances}
			where organizacao_id = ${ORGANIZATION_ID} and programa_id = ${programId}
			for update
		`);

		// Um resgate depois do corte pode ter gasto ponto do teste: decisão humana, não do script.
		const [redemptions] = (await tx.execute(sql`
			select count(*)::int as n from ${cashbackProgramTransactions}
			where organizacao_id = ${ORGANIZATION_ID} and programa_id = ${programId} and tipo = 'RESGATE' and data_insercao > ${cutoffDb}::timestamp
		`)) as unknown as { n: number }[];
		if (redemptions.n > 0) {
			throw new Error(`${redemptions.n} resgate(s) depois do corte podem ter usado pontos do teste. Nada foi alterado; revise-os antes de zerar.`);
		}

		const expiredByClient = (await tx.execute(sql`
			with expired as (
				update ${cashbackProgramTransactions} t
				set status = 'EXPIRADO',
					valor_restante = 0,
					metadados = coalesce(t.metadados, '{}'::jsonb) || jsonb_build_object(
						'motivoExpiracao', ${ZERO_REASON}::text,
						'zeragemValorRestante', t.valor_restante,
						'zeragemCorte', ${cutoff.toISOString()}::text
					),
					data_atualizacao = now()
				where ${zeroableFilter(programId, cutoff)}
				returning t.cliente_id, (t.metadados->>'zeragemValorRestante')::double precision as restante
			)
			select cliente_id, sum(restante)::double precision as expirado, count(*)::int as acumulos
			from expired group by cliente_id
		`)) as unknown as { cliente_id: string; expirado: number; acumulos: number }[];

		// O que sobra por cliente: ACÚMULOs depois do corte (fora da carga, que é removida/reposta à parte).
		const keptRows = (await tx.execute(sql`
			select cliente_id,
				coalesce(sum(valor_restante) filter (where status = 'ATIVO'), 0)::double precision as disponivel,
				coalesce(sum(valor) filter (where status <> 'EXPIRADO'), 0)::double precision as acumulado
			from ${cashbackProgramTransactions}
			where organizacao_id = ${ORGANIZATION_ID} and programa_id = ${programId} and tipo = 'ACÚMULO'
				and data_insercao > ${cutoffDb}::timestamp and coalesce(metadados->>'importacao', '') <> ${IMPORT_TAG}
			group by cliente_id
		`)) as unknown as { cliente_id: string; disponivel: number; acumulado: number }[];
		const kept = new Map(keptRows.map((row) => [row.cliente_id, row]));

		const balances = await tx
			.select({
				id: cashbackProgramBalances.id,
				clienteId: cashbackProgramBalances.clienteId,
				disponivel: cashbackProgramBalances.saldoValorDisponivel,
				acumulado: cashbackProgramBalances.saldoValorAcumuladoTotal,
				resgatado: cashbackProgramBalances.saldoValorResgatadoTotal,
			})
			.from(cashbackProgramBalances)
			.where(and(eq(cashbackProgramBalances.organizacaoId, ORGANIZATION_ID), eq(cashbackProgramBalances.programaId, programId)));
		const balanceByClient = new Map(balances.map((balance) => [balance.clienteId, balance]));

		// Um EXPIRAÇÃO por cliente, do saldo atual até o que sobra depois do corte.
		const now = new Date();
		let divergent = 0;
		const expirations = expiredByClient.flatMap((row) => {
			const balance = balanceByClient.get(row.cliente_id);
			if (!balance) return [];
			const remaining = roundMoney(kept.get(row.cliente_id)?.disponivel ?? 0);
			if (Math.abs(balance.disponivel - row.expirado - remaining) > 0.01) divergent++;
			return [
				{
					organizacaoId: ORGANIZATION_ID,
					clienteId: row.cliente_id,
					programaId: programId,
					tipo: "EXPIRAÇÃO" as const,
					status: "EXPIRADO" as const,
					valor: -roundMoney(row.expirado),
					valorRestante: 0,
					saldoValorAnterior: balance.disponivel,
					saldoValorPosterior: remaining,
					dataInsercao: now,
					metadados: { motivo: ZERO_REASON, corte: cutoff.toISOString(), acumulosExpirados: row.acumulos },
				},
			];
		});
		for (const batch of chunk(expirations, BATCH_SIZE)) await tx.insert(cashbackProgramTransactions).values(batch);

		// Reescreve todos os saldos do programa: disponível e acumulado pelo que sobrou, resgatado em 0.
		const updates = balances
			.map((balance) => ({
				id: balance.id,
				disponivel: roundMoney(kept.get(balance.clienteId)?.disponivel ?? 0),
				acumulado: roundMoney(kept.get(balance.clienteId)?.acumulado ?? 0),
				before: balance,
			}))
			.filter(({ disponivel, acumulado, before }) => before.disponivel !== disponivel || before.acumulado !== acumulado || before.resgatado !== 0);
		for (const batch of chunk(updates, BATCH_SIZE)) {
			const values = sql.join(
				batch.map((update) => sql`(${update.id}::varchar, ${update.disponivel}::double precision, ${update.acumulado}::double precision)`),
				sql`, `,
			);
			await tx.execute(sql`
				update ${cashbackProgramBalances} as b
				set saldo_valor_disponivel = v.disponivel, saldo_valor_acumulado_total = v.acumulado, saldo_valor_resgatado_total = 0, data_atualizacao = now()
				from (values ${values}) as v(id, disponivel, acumulado)
				where b.id = v.id
			`);
		}

		return {
			acumulosExpirados: expiredByClient.reduce((sum, row) => sum + row.acumulos, 0),
			clientesComExpiracao: expirations.length,
			pontosExpirados: roundMoney(expiredByClient.reduce((sum, row) => sum + row.expirado, 0)),
			saldosReescritos: updates.length,
			clientesSaldoDivergenteDoLedger: divergent,
		};
	});
}

// ---------------------------------------------------------------------------------------------
// Importação
// ---------------------------------------------------------------------------------------------

const importedTransactionFilter = (programId: string) =>
	and(
		eq(cashbackProgramTransactions.organizacaoId, ORGANIZATION_ID),
		eq(cashbackProgramTransactions.programaId, programId),
		eq(cashbackProgramTransactions.tipo, "ACÚMULO"),
		sql`${cashbackProgramTransactions.metadados}->>'importacao' = ${IMPORT_TAG}`,
	);

/** Soma `deltas` aos saldos, arredondando para centavos (evita resíduo de ponto flutuante). */
async function applyBalanceDeltas(tx: DBTransaction, programId: string, deltas: { clientId: string; available: number; accumulated: number }[]) {
	if (deltas.length === 0) return;
	const values = sql.join(
		deltas.map((delta) => sql`(${delta.clientId}::varchar, ${delta.available}::double precision, ${delta.accumulated}::double precision)`),
		sql`, `,
	);
	await tx.execute(sql`
		update ${cashbackProgramBalances} as b
		set saldo_valor_disponivel = round((b.saldo_valor_disponivel + v.available)::numeric, 2)::double precision,
			saldo_valor_acumulado_total = round((b.saldo_valor_acumulado_total + v.accumulated)::numeric, 2)::double precision,
			data_atualizacao = now()
		from (values ${values}) as v(cliente_id, available, accumulated)
		where b.organizacao_id = ${ORGANIZATION_ID} and b.programa_id = ${programId} and b.cliente_id = v.cliente_id
	`);
}

/** Remove a carga anterior. Ver o cabeçalho: recusa se algum ACÚMULO importado já foi tocado. */
async function resetPreviousImport(programId: string) {
	const previous = await db
		.select({
			id: cashbackProgramTransactions.id,
			clienteId: cashbackProgramTransactions.clienteId,
			status: cashbackProgramTransactions.status,
			valor: cashbackProgramTransactions.valor,
			valorRestante: cashbackProgramTransactions.valorRestante,
		})
		.from(cashbackProgramTransactions)
		.where(importedTransactionFilter(programId));

	const touched = previous.filter((row) => row.status !== "ATIVO" || Math.abs(row.valor - row.valorRestante) > 0.001);
	if (touched.length > 0) {
		throw new Error(
			`${touched.length} acúmulo(s) importado(s) já foram consumidos ou expirados (ex.: ${touched.slice(0, 3).map((row) => row.id).join(", ")}). A virada já aconteceu; reimportar duplicaria pontos. Nada foi alterado.`,
		);
	}
	if (previous.length === 0) return 0;

	for (const batch of chunk(previous, BATCH_SIZE)) {
		await db.transaction(async (tx) => {
			await tx.delete(cashbackProgramTransactions).where(inArray(cashbackProgramTransactions.id, batch.map((row) => row.id)));
			await applyBalanceDeltas(
				tx,
				programId,
				batch.map((row) => ({ clientId: row.clienteId, available: -row.valorRestante, accumulated: -row.valor })),
			);
		});
	}
	return previous.length;
}

async function createMissingClients(matches: TMatch[]) {
	const missing = matches.filter(shouldCreateClient);
	for (const batch of chunk(missing, BATCH_SIZE)) {
		const inserted = await db
			.insert(clients)
			.values(
				batch.map((match) => ({
					organizacaoId: ORGANIZATION_ID,
					nome: match.row.name,
					cpfCnpj: formatToCPForCNPJ(match.row.document),
					dataNascimento: match.row.birthDate,
					telefone: "",
					telefoneBase: "",
					canalAquisicao: "IMPORTAÇÃO APP FIDELIDADE ANTERIOR",
				})),
			)
			.returning({ id: clients.id, nome: clients.nome, cpfCnpj: clients.cpfCnpj });

		batch.forEach((match, index) => {
			match.method = "NOVO_CLIENTE";
			match.client = { ...inserted[index], idExterno: null, totalCompras: 0, ultimaCompraData: null, dataInsercao: new Date() };
		});
	}
	return missing.length;
}

async function importBalances(matches: TMatch[], args: TArgs, programId: string) {
	// Duas linhas da planilha podem cair no mesmo cliente (CPF duplicado no CRM): soma.
	const byClient = new Map<string, { points: number; documents: string[]; lines: number[] }>();
	for (const match of matches) {
		if (!match.client || importablePoints(match) <= 0) continue;
		const entry = byClient.get(match.client.id) ?? { points: 0, documents: [], lines: [] };
		entry.points += importablePoints(match);
		entry.documents.push(match.row.document);
		entry.lines.push(match.row.line);
		byClient.set(match.client.id, entry);
	}

	const now = new Date();
	const expiresAt = dayjs(now).add(args.validityDays, "day").toDate();
	const entries = [...byClient.entries()]
		.map(([clientId, entry]) => ({ clientId, ...entry, value: roundMoney(entry.points * args.rate) }))
		.filter((entry) => entry.value > 0);

	let processed = 0;
	for (const batch of chunk(entries, BATCH_SIZE)) {
		await db.transaction(async (tx) => {
			await tx
				.insert(cashbackProgramBalances)
				.values(batch.map((entry) => ({ organizacaoId: ORGANIZATION_ID, clienteId: entry.clientId, programaId: programId })))
				.onConflictDoNothing();

			const balances = await tx
				.select({ clienteId: cashbackProgramBalances.clienteId, saldo: cashbackProgramBalances.saldoValorDisponivel })
				.from(cashbackProgramBalances)
				.where(
					and(
						eq(cashbackProgramBalances.organizacaoId, ORGANIZATION_ID),
						eq(cashbackProgramBalances.programaId, programId),
						inArray(cashbackProgramBalances.clienteId, batch.map((entry) => entry.clientId)),
					),
				);
			const balanceByClient = new Map(balances.map((balance) => [balance.clienteId, balance.saldo]));

			await tx.insert(cashbackProgramTransactions).values(
				batch.map((entry) => {
					const previous = balanceByClient.get(entry.clientId) ?? 0;
					return {
						organizacaoId: ORGANIZATION_ID,
						clienteId: entry.clientId,
						programaId: programId,
						tipo: "ACÚMULO" as const,
						status: "ATIVO" as const,
						valor: entry.value,
						valorRestante: entry.value,
						saldoValorAnterior: previous,
						saldoValorPosterior: roundMoney(previous + entry.value),
						expiracaoData: expiresAt,
						dataInsercao: now,
						metadados: {
							importacao: IMPORT_TAG,
							pontosOrigem: roundMoney(entry.points),
							taxa: args.rate,
							documentosOrigem: entry.documents,
							linhasPlanilha: entry.lines,
							arquivo: path.basename(args.file ?? ""),
							corte: args.cutoff.toISOString(),
						},
					};
				}),
			);

			await applyBalanceDeltas(
				tx,
				programId,
				batch.map((entry) => ({ clientId: entry.clientId, available: entry.value, accumulated: entry.value })),
			);
		});
		processed += batch.length;
		console.log(`  ${processed}/${entries.length} clientes creditados`);
	}

	return { clients: entries.length, total: roundMoney(entries.reduce((sum, entry) => sum + entry.value, 0)), expiresAt };
}

async function verify(programId: string) {
	const [row] = (await db.execute(sql`
		with imported as (
			select cliente_id, sum(valor) as valor
			from ${cashbackProgramTransactions}
			where organizacao_id = ${ORGANIZATION_ID} and programa_id = ${programId} and tipo = 'ACÚMULO' and metadados->>'importacao' = ${IMPORT_TAG}
			group by cliente_id
		), ledger as (
			select cliente_id, sum(valor_restante) filter (where tipo = 'ACÚMULO' and status = 'ATIVO') as restante
			from ${cashbackProgramTransactions}
			where organizacao_id = ${ORGANIZATION_ID} and programa_id = ${programId}
			group by cliente_id
		)
		select
			(select count(*) from imported) as clientes_importados,
			(select round(sum(valor)::numeric, 2) from imported) as valor_importado,
			(select round(sum(saldo_valor_disponivel)::numeric, 2) from ${cashbackProgramBalances} where organizacao_id = ${ORGANIZATION_ID} and programa_id = ${programId}) as saldo_disponivel_total,
			(select round(sum(saldo_valor_resgatado_total)::numeric, 2) from ${cashbackProgramBalances} where organizacao_id = ${ORGANIZATION_ID} and programa_id = ${programId}) as resgatado_total,
			(select count(*) from ${cashbackProgramBalances} b left join ledger l using (cliente_id)
				where b.organizacao_id = ${ORGANIZATION_ID} and b.programa_id = ${programId}
				and abs(b.saldo_valor_disponivel - coalesce(l.restante, 0)) > 0.01) as saldos_divergentes_do_ledger
	`)) as unknown as Record<string, unknown>[];
	return row;
}

async function main() {
	const program = await loadProgram();
	const args = parseArgs(program.terminologia);
	const stamp = dayjs().format("YYYYMMDD-HHmmss");
	console.log(
		`Programa: ${program.titulo} (${program.terminologia}, acúmulo ${program.acumuloTipo} ${program.acumuloValor}, validade ${program.expiracaoRegraValidadeValor} dias)`,
	);
	console.log(
		`Corte: ${dayjs(args.cutoff).format("DD/MM/YYYY HH:mm:ss")} (${args.cutoff.toISOString()}) | carga: taxa ${args.rate}, validade ${args.validityDays} dias, ${args.createMissingClients ? "cria" : "não cria"} clientes sem match`,
	);
	if (program.terminologia === "PONTOS" && program.modalidadeDescontosPermitida) {
		// Em PONTOS o resgate como desconto trata 1 ponto como R$ 1,00 (describeCashbackDiscount). Com
		// acúmulo de 1 ponto por real, a carga viraria desconto de real por real.
		throw new Error("O programa está em PONTOS com resgate como desconto ligado (1 ponto = R$ 1,00). Desligue os descontos antes de importar.");
	}

	console.log("\nZeragem (prévia):", await previewZero(program.id, args.cutoff));

	let matches: TMatch[] = [];
	if (!args.zeroOnly && args.file) {
		const rows = readSheet(args.file);
		const crmClients = await loadCrmClients();
		console.log(`\nPlanilha: ${rows.length} linhas | CRM: ${crmClients.length} clientes`);
		matches = matchRows(rows, crmClients);
		console.log(JSON.stringify(writeMatchReport(matches, args, stamp), null, 2));
	}

	if (!args.apply) {
		console.log("\nDry-run: nada foi gravado. Rode com --apply para gravar.");
		return;
	}

	console.log("\nBackup:", await backupLedger(program.id, stamp));

	if (!args.zeroOnly) {
		console.log("Removendo carga anterior...");
		console.log(`  ${await resetPreviousImport(program.id)} acúmulo(s) importado(s) removido(s)`);
	}

	console.log("Zerando saldos do teste...");
	console.log(" ", await zeroTestBalances(program.id, args.cutoff));

	if (!args.zeroOnly) {
		if (args.createMissingClients) console.log(`  ${await createMissingClients(matches)} cliente(s) criado(s) para linhas sem match`);
		console.log("Importando saldos...");
		const result = await importBalances(matches, args, program.id);
		console.log(
			`  ${result.clients} clientes, ${result.total.toFixed(2)} ${program.terminologia === "PONTOS" ? "pontos" : "reais"}, validade ${args.validityDays} dias (até ${dayjs(result.expiresAt).format("DD/MM/YYYY")})`,
		);
	}

	console.log("Conferência:", await verify(program.id));
}

main()
	.catch((error) => {
		console.error(error);
		process.exitCode = 1;
	})
	.finally(() => connection.end());
