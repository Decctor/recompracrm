import "@/utils/scripts/load-next-env";

import { markControlOrganizationLostSafely } from "@/lib/control/sync";
import {
	ORGANIZATION_DELETION_STEPS,
	deleteAllOrganizationData,
	organizationHasBlockingSubscription,
	removeOrganizationStoredObjects,
} from "@/lib/organizations/deletion";
import { deleteSession as deleteGatewaySession } from "@/lib/whatsapp/internal-gateway";
import { connection, db } from "@/services/drizzle";
import { organizations } from "@/services/drizzle/schema";
import { count, eq, getTableName, or, sql } from "drizzle-orm";

/**
 * Exclui uma organização e todos os seus dados, com o mesmo plano da rota
 * `DELETE /api/admin/organizations` (`ORGANIZATION_DELETION_STEPS`), mas sem o limite de tempo de
 * uma função serverless e com progresso tabela a tabela.
 *
 * Por padrão só SIMULA: conta as linhas de cada etapa e confere o plano contra as FKs reais do
 * banco — tabela com dados da organização fora do plano, filha apagada depois da mãe (o banco
 * faria o trabalho linha a linha, por cascade/SET NULL, ou recusaria), e FK sem índice (cada linha
 * apagada na mãe varre a tabela filha inteira). `--apply` executa e exige `--confirm=<slug>` com o
 * slug da organização, para não apagar a organização errada por um id colado errado.
 *
 * Recusa quando:
 *   - a organização tem assinatura Stripe viva (mesma regra da rota: cancele antes);
 *   - o plano esbarra numa FK RESTRICT/NO ACTION (fora do plano com linhas, ou fora de ordem):
 *     o comando falharia e a transação inteira voltaria.
 *
 * Executa como a rota: desconecta as sessões do gateway WhatsApp (best-effort), apaga tudo numa
 * única transação (Ctrl+C antes do commit desfaz tudo) e, depois do commit, remove os bytes dos
 * arquivos no armazenamento (best-effort; falha vira objeto órfão, logado) e marca a oportunidade
 * da organização no Syncroniza Control como perdida.
 *
 * Uso:
 *   npx tsx --conditions=react-server ./scripts/delete-organization.ts --org=<id|slug>
 *   npx tsx --conditions=react-server ./scripts/delete-organization.ts --org=<id|slug> --apply --confirm=<slug>
 */

const LOG = "[DELETE ORG]";
// Etapas acima disso ganham uma linha "apagando..." antes de terminar, para não parecer travado.
const LARGE_STEP_ROWS = 10_000;
const COUNT_CONCURRENCY = 6;
// FK sem índice: avisa quando (linhas apagadas na mãe × linhas da filha) passa disso.
const UNINDEXED_SCAN_WARNING_ROWS = 1_000_000;

const numberFormat = new Intl.NumberFormat("pt-BR");
const formatNumber = (value: number) => numberFormat.format(Math.round(value));

function formatDuration(ms: number) {
	if (ms < 1000) return `${Math.round(ms)}ms`;
	const seconds = ms / 1000;
	if (seconds < 60) return `${seconds.toFixed(1).replace(".", ",")}s`;
	return `${Math.floor(seconds / 60)}min ${Math.round(seconds % 60)}s`;
}

function getArgValue(name: string) {
	const prefix = `--${name}=`;
	return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length) ?? null;
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>) {
	const results = new Array<R>(items.length);
	let next = 0;
	const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
		while (next < items.length) {
			const index = next++;
			results[index] = await fn(items[index] as T, index);
		}
	});
	await Promise.all(workers);
	return results;
}

const ON_DELETE_LABELS: Record<string, string> = {
	a: "NO ACTION",
	r: "RESTRICT",
	c: "CASCADE",
	n: "SET NULL",
	d: "SET DEFAULT",
};
const isBlockingAction = (onDelete: string) => onDelete === "a" || onDelete === "r";

type TForeignKey = {
	child: string;
	column: string;
	parent: string;
	on_delete: string;
	indexed: boolean;
	child_rows: number;
};

/**
 * Confere o plano contra as FKs do banco. `expectedRows[i]` é a contagem da etapa i.
 */
async function checkPlanAgainstDatabase(organizationId: string, expectedRows: number[]) {
	const foreignKeys = [
		...(await db.execute<TForeignKey>(sql`
			select cl.relname as child, a.attname as column, pl.relname as parent, con.confdeltype as on_delete,
				exists (select 1 from pg_index i where i.indrelid = con.conrelid and i.indkey[0] = con.conkey[1]) as indexed,
				greatest(cl.reltuples, 0)::bigint::float8 as child_rows
			from pg_constraint con
			join pg_class cl on cl.oid = con.conrelid
			join pg_class pl on pl.oid = con.confrelid
			join pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
			where con.contype = 'f' and cl.relnamespace = 'public'::regnamespace
		`)),
	];

	const organizationsTable = getTableName(organizations);
	const deleteStepByTable = new Map<string, number>();
	const detachedColumns = new Map<string, number>(); // "tabela.coluna" -> posição da etapa
	for (const [position, step] of ORGANIZATION_DELETION_STEPS.entries()) {
		const tableName = getTableName(step.table);
		if (step.detach) for (const column of step.detach.columns) detachedColumns.set(`${tableName}.${column.name}`, position);
		else deleteStepByTable.set(tableName, position);
	}
	const detachedBefore = (foreignKey: TForeignKey, position: number) => {
		const detachedAt = detachedColumns.get(`${foreignKey.child}.${foreignKey.column}`);
		return detachedAt !== undefined && detachedAt < position;
	};

	// Fora do plano: FK para uma tabela que o plano apaga, vinda de uma tabela que ele não apaga
	// nem desvincula. Linhas contadas pelas da mãe que esta organização perde.
	const outsideCandidates = foreignKeys.filter(
		(foreignKey) =>
			deleteStepByTable.has(foreignKey.parent) &&
			!deleteStepByTable.has(foreignKey.child) &&
			!detachedColumns.has(`${foreignKey.child}.${foreignKey.column}`),
	);
	const outsidePlan = await mapWithConcurrency(outsideCandidates, COUNT_CONCURRENCY, async (foreignKey) => {
		const parentStep = ORGANIZATION_DELETION_STEPS[deleteStepByTable.get(foreignKey.parent) as number];
		if (!parentStep) throw new Error(`Etapa não encontrada para ${foreignKey.parent}.`);
		const [row] = await db.execute<{ total: number }>(sql`
			select count(*)::int as total from ${sql.identifier(foreignKey.child)}
			where ${sql.identifier(foreignKey.column)} in (select id from ${parentStep.table} where ${parentStep.where(organizationId)})
		`);
		return { ...foreignKey, rows: row?.total ?? 0 };
	});

	// Fora de ordem: filha apagada depois da mãe (sem desvínculo antes).
	const outOfOrder = foreignKeys.filter((foreignKey) => {
		if (foreignKey.child === foreignKey.parent) return false;
		const childPosition = deleteStepByTable.get(foreignKey.child);
		const parentPosition = deleteStepByTable.get(foreignKey.parent);
		if (childPosition === undefined || parentPosition === undefined) return false;
		return childPosition > parentPosition && !detachedBefore(foreignKey, parentPosition);
	});

	// FK sem índice: cada linha apagada na mãe dispara uma busca na filha por essa coluna — sem
	// índice, uma varredura da tabela filha inteira (de todas as organizações).
	const unindexedScans = foreignKeys
		.filter((foreignKey) => !foreignKey.indexed && deleteStepByTable.has(foreignKey.parent) && foreignKey.parent !== organizationsTable)
		.map((foreignKey) => {
			const parentRows = expectedRows[deleteStepByTable.get(foreignKey.parent) as number] ?? 0;
			return { ...foreignKey, parentRows, rowReads: parentRows * foreignKey.child_rows };
		})
		.filter((scan) => scan.rowReads >= UNINDEXED_SCAN_WARNING_ROWS)
		.sort((a, b) => b.rowReads - a.rowReads);

	return { outsidePlan, outOfOrder, unindexedScans };
}

async function getOrphanUsersCount(organizationId: string) {
	const [row] = await db.execute<{ total: number }>(sql`
		select count(*)::int as total
		from ampmais_organization_members m
		where m.organizacao_id = ${organizationId}
			and m.usuario_id is not null
			and not exists (
				select 1 from ampmais_organization_members o
				where o.usuario_id = m.usuario_id and o.organizacao_id <> ${organizationId}
			)
	`);
	return row?.total ?? 0;
}

const pad = (index: number, total: number) => `[${String(index).padStart(3)}/${total}]`;

async function main() {
	const orgArg = getArgValue("org");
	const apply = process.argv.includes("--apply");
	const confirm = getArgValue("confirm");
	if (!orgArg) throw new Error("Informe a organização: --org=<id|slug>.");

	const organization = await db.query.organizations.findFirst({
		where: (fields) => or(eq(fields.id, orgArg), eq(fields.slug, orgArg)),
		columns: {
			id: true,
			nome: true,
			slug: true,
			assinaturaPlano: true,
			stripeSubscriptionStatus: true,
			stripeSubscriptionId: true,
			dataInsercao: true,
		},
	});
	if (!organization) throw new Error(`Organização não encontrada: ${orgArg}`);

	console.log(`${LOG} Organização: ${organization.nome}`);
	console.log(`${LOG}   id:          ${organization.id}`);
	console.log(`${LOG}   slug:        ${organization.slug}`);
	console.log(`${LOG}   plano:       ${organization.assinaturaPlano ?? "—"}`);
	console.log(`${LOG}   stripe:      ${organization.stripeSubscriptionStatus ?? "—"} ${organization.stripeSubscriptionId ?? ""}`.trimEnd());
	console.log(`${LOG}   criada em:   ${organization.dataInsercao.toISOString()}`);
	console.log(`${LOG}   modo:        ${apply ? "EXECUÇÃO" : "SIMULAÇÃO (nada será apagado)"}`);
	console.log("");

	// --- Contagem por etapa ---
	const totalSteps = ORGANIZATION_DELETION_STEPS.length;
	console.log(`${LOG} Contando linhas em ${totalSteps} etapas...`);
	let counted = 0;
	const countStartedAt = performance.now();
	const expectedRows = await mapWithConcurrency(ORGANIZATION_DELETION_STEPS, COUNT_CONCURRENCY, async (step) => {
		const [row] = await db.select({ value: count() }).from(step.table).where(step.where(organization.id));
		counted++;
		if (counted % 20 === 0 || counted === totalSteps) console.log(`${LOG}   ${counted}/${totalSteps} contadas`);
		return row?.value ?? 0;
	});
	const totalToDelete = expectedRows.reduce((sum, value, position) => (ORGANIZATION_DELETION_STEPS[position]?.detach ? sum : sum + value), 0);
	const totalToDetach = expectedRows.reduce((sum, value, position) => (ORGANIZATION_DELETION_STEPS[position]?.detach ? sum + value : sum), 0);
	console.log(`${LOG} Contagem em ${formatDuration(performance.now() - countStartedAt)}.`);
	console.log("");

	console.log(`${LOG} Plano (só etapas com linhas):`);
	let currentGroup: string | null = null;
	for (const [position, step] of ORGANIZATION_DELETION_STEPS.entries()) {
		const rows = expectedRows[position] ?? 0;
		if (rows === 0) continue;
		if (step.group !== currentGroup) {
			currentGroup = step.group;
			console.log(`${LOG}   ${step.group}`);
		}
		const action = step.detach ? `desvincula ${step.detach.columns.map((column) => column.name).join(", ")}` : "";
		console.log(
			`${LOG}     ${pad(position + 1, totalSteps)} ${getTableName(step.table).padEnd(48)} ${formatNumber(rows).padStart(12)}  ${action}`.trimEnd(),
		);
	}
	const emptySteps = expectedRows.filter((value) => value === 0).length;
	console.log(
		`${LOG}   Total: ${formatNumber(totalToDelete)} linhas a apagar e ${formatNumber(totalToDetach)} a desvincular, em ${totalSteps - emptySteps} etapas (${emptySteps} vazias).`,
	);
	console.log("");

	// --- Conferência do plano contra as FKs do banco ---
	const blockers: string[] = [];
	const { outsidePlan, outOfOrder, unindexedScans } = await checkPlanAgainstDatabase(organization.id, expectedRows);

	const outsideWithRows = outsidePlan.filter((foreignKey) => foreignKey.rows > 0);
	if (outsideWithRows.length > 0) {
		console.log(`${LOG} Tabelas fora do plano com linhas (o banco cuidaria delas linha a linha, pela FK):`);
		for (const foreignKey of outsideWithRows) {
			const action = ON_DELETE_LABELS[foreignKey.on_delete] ?? foreignKey.on_delete;
			const flag = isBlockingAction(foreignKey.on_delete) ? "  <- BLOQUEIA" : "";
			console.log(
				`${LOG}   ${`${foreignKey.child}.${foreignKey.column}`.padEnd(56)} -> ${foreignKey.parent.padEnd(36)} ${formatNumber(foreignKey.rows).padStart(10)}  ${action}${flag}`,
			);
			if (isBlockingAction(foreignKey.on_delete))
				blockers.push(`${foreignKey.child}.${foreignKey.column} (${action}) tem ${formatNumber(foreignKey.rows)} linha(s) fora do plano.`);
		}
		console.log(`${LOG}   Inclua essas tabelas em ORGANIZATION_DELETION_STEPS (lib/organizations/deletion.ts).`);
		console.log("");
	}

	if (outOfOrder.length > 0) {
		console.log(`${LOG} Etapas fora de ordem (filha apagada depois da mãe):`);
		for (const foreignKey of outOfOrder) {
			const action = ON_DELETE_LABELS[foreignKey.on_delete] ?? foreignKey.on_delete;
			const flag = isBlockingAction(foreignKey.on_delete) ? "  <- BLOQUEIA" : "";
			console.log(`${LOG}   ${`${foreignKey.child}.${foreignKey.column}`.padEnd(56)} -> ${foreignKey.parent.padEnd(36)} ${action}${flag}`);
			if (isBlockingAction(foreignKey.on_delete)) blockers.push(`${foreignKey.child} é apagada depois de ${foreignKey.parent} (${action}).`);
		}
		console.log("");
	}

	if (unindexedScans.length > 0) {
		console.log(`${LOG} FKs sem índice (cada linha apagada na mãe varre a tabela filha inteira):`);
		for (const scan of unindexedScans) {
			console.log(
				`${LOG}   ${`${scan.child}.${scan.column}`.padEnd(56)} ${formatNumber(scan.parentRows).padStart(8)} × ${formatNumber(scan.child_rows).padStart(10)} = ${formatNumber(scan.rowReads).padStart(16)} linhas lidas`,
			);
		}
		console.log("");
	}

	// --- Bloqueios e avisos ---
	if (organizationHasBlockingSubscription(organization.stripeSubscriptionStatus))
		blockers.unshift(`assinatura Stripe "${organization.stripeSubscriptionStatus}" — cancele a assinatura antes de excluir.`);

	const gatewayConnections = await db.query.whatsappConnections.findMany({
		where: (fields, { and, eq, isNotNull }) =>
			and(eq(fields.organizacaoId, organization.id), eq(fields.tipoConexao, "INTERNAL_GATEWAY"), isNotNull(fields.gatewaySessaoId)),
		columns: { id: true, gatewaySessaoId: true },
	});
	const orphanUsers = await getOrphanUsersCount(organization.id);
	if (orphanUsers > 0) console.log(`${LOG} Aviso: ${orphanUsers} usuário(s) ficam sem nenhuma organização (não são excluídos).`);
	if (gatewayConnections.length > 0)
		console.log(`${LOG} Aviso: ${gatewayConnections.length} sessão(ões) WhatsApp do gateway interno serão desconectadas.`);

	if (blockers.length > 0) {
		console.log("");
		for (const blocker of blockers) console.error(`${LOG} BLOQUEIO: ${blocker}`);
		throw new Error("Exclusão bloqueada.");
	}

	if (!apply) {
		console.log("");
		console.log(`${LOG} Simulação: nada foi apagado.`);
		console.log(`${LOG} Para executar: --org=${organization.id} --apply --confirm=${organization.slug}`);
		return;
	}
	if (confirm !== organization.slug)
		throw new Error(`Confirmação inválida: passe --confirm=${organization.slug} (o slug da organização) junto com --apply.`);

	// --- Execução ---
	const startedAt = performance.now();
	console.log("");

	for (const gatewayConnection of gatewayConnections) {
		if (!gatewayConnection.gatewaySessaoId) continue;
		try {
			await deleteGatewaySession(gatewayConnection.gatewaySessaoId);
			console.log(`${LOG} Sessão do gateway desconectada: ${gatewayConnection.gatewaySessaoId}`);
		} catch (error) {
			console.error(`${LOG} Falha ao desconectar sessão do gateway ${gatewayConnection.gatewaySessaoId} (segue):`, error);
		}
	}

	console.log(`${LOG} Apagando ${formatNumber(totalToDelete)} linhas em uma transação (Ctrl+C antes do commit desfaz tudo)...`);
	let deletedSoFar = 0;
	let detachedSoFar = 0;
	let lastGroup: string | null = null;
	const { storedObjects } = await db.transaction(async (tx) => {
		// O pooler pode ter statement_timeout curto; uma tabela grande leva mais que isso.
		await tx.execute(sql`set local statement_timeout = '30min'`);
		return await deleteAllOrganizationData({
			trx: tx,
			organizationId: organization.id,
			organizationName: organization.nome,
			onStepStart: ({ index, total, tableName, action }) => {
				const expected = expectedRows[index - 1] ?? 0;
				if (expected >= LARGE_STEP_ROWS)
					console.log(
						`${LOG}   ${pad(index, total)} ${tableName}: ${action === "DETACH" ? "desvinculando" : "apagando"} ${formatNumber(expected)} linhas...`,
					);
			},
			onStepDone: ({ index, total, group, tableName, action, affected, durationMs }) => {
				if (action === "DETACH") detachedSoFar += affected;
				else deletedSoFar += affected;
				const expected = expectedRows[index - 1] ?? 0;
				if (affected === 0 && expected === 0) return;
				if (group !== lastGroup) {
					lastGroup = group;
					console.log(`${LOG}   ${group}`);
				}
				const verb = action === "DETACH" ? " desvinculadas" : "";
				const mismatch = affected !== expected ? ` (esperadas ${formatNumber(expected)})` : "";
				const percent =
					totalToDelete > 0
						? Math.min(100, (deletedSoFar / totalToDelete) * 100)
								.toFixed(1)
								.replace(".", ",")
						: "100";
				console.log(
					`${LOG}     ${pad(index, total)} ${tableName.padEnd(48)} ${formatNumber(affected).padStart(12)}${verb}${mismatch}  ${formatDuration(durationMs).padStart(8)}  · ${percent}% · ${formatDuration(performance.now() - startedAt)}`,
				);
			},
		});
	});
	console.log(
		`${LOG} Transação confirmada: ${formatNumber(deletedSoFar)} linhas apagadas e ${formatNumber(detachedSoFar)} desvinculadas em ${formatDuration(performance.now() - startedAt)}.`,
	);

	if (storedObjects.length > 0) {
		console.log(`${LOG} Removendo ${formatNumber(storedObjects.length)} arquivo(s) do armazenamento...`);
		const step = Math.max(1, Math.ceil(storedObjects.length / 10));
		const { failed } = await removeOrganizationStoredObjects(storedObjects, ({ done, total, failed }) => {
			if (done % step === 0 || done === total) console.log(`${LOG}   ${done}/${total} arquivos${failed > 0 ? ` (${failed} falha(s))` : ""}`);
		});
		if (failed > 0) console.log(`${LOG} ${failed} arquivo(s) ficaram órfãos no armazenamento (ver erros acima).`);
	}

	// Mesmo passo da rota: o cartão no Control vira perdido (nunca lança; sem CONTROL_API_KEY, nada).
	const lost = await markControlOrganizationLostSafely({ organizationId: organization.id, organizationName: organization.nome });
	if (lost) console.log(`${LOG} Oportunidade no Control marcada como perdida.`);

	console.log(`${LOG} Concluído: ${organization.nome} (${organization.id}) excluída em ${formatDuration(performance.now() - startedAt)}.`);
}

main()
	.catch((error) => {
		console.error(`${LOG} Falha:`, error instanceof Error ? error.message : error);
		// O DrizzleQueryError traz só a consulta; o motivo do Postgres está em `cause`.
		const cause =
			error instanceof Error
				? (error.cause as { message?: string; detail?: string; constraint_name?: string; table_name?: string } | undefined)
				: undefined;
		if (cause?.message) console.error(`${LOG} Causa: ${cause.message}${cause.detail ? ` — ${cause.detail}` : ""}`);
		if (cause?.constraint_name) console.error(`${LOG} Restrição: ${cause.constraint_name}${cause.table_name ? ` (${cause.table_name})` : ""}`);
		console.error(`${LOG} Nada foi apagado: a transação foi desfeita.`);
		process.exitCode = 1;
	})
	.finally(async () => {
		await connection.end();
	});
