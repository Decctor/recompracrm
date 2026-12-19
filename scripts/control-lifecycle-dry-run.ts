import "@/utils/scripts/load-next-env";

import { syncControlLifecycle, type TControlPlannedAction } from "@/lib/control/sync";
import { isControlLifecycleSyncEnabled } from "@/services/control";
import { connection, db } from "@/services/drizzle";
import { organizations } from "@/services/drizzle/schema";
import { asc } from "drizzle-orm";

/**
 * Simula a sincronização com o Syncroniza Control (`syncControlLifecycle` com `dryRun`) e lista, por
 * organização, o que a próxima rodada do cron faria: oportunidade criada, cartões movidos, eventos
 * (e os workflows que eles disparam), interações e campos. Não envia nem grava nada — nem no Control,
 * nem em `control_lifecycle_syncs`. Lê o Control (quadros, estágio atual, campos), então precisa do
 * `CONTROL_API_KEY` do ambiente simulado.
 *
 * Rode antes de publicar uma mudança nas regras do ciclo de vida, com o banco e a chave de produção.
 *
 * Uso:
 *   npm run control:dry-run                      # todas as organizações, só as que fariam algo
 *   npm run control:dry-run -- --org=<id>        # uma organização
 *   npm run control:dry-run -- --all             # inclui as que não fariam nada
 *   npm run control:dry-run -- --json            # saída em JSON (uma linha por organização)
 */

const LOG = "[CONTROL DRY-RUN]";

function readArgs() {
	const args = process.argv.slice(2);
	const org = args.find((arg) => arg.startsWith("--org="))?.slice("--org=".length) ?? null;
	return { org, all: args.includes("--all"), json: args.includes("--json") };
}

function describe(action: TControlPlannedAction) {
	switch (action.tipo) {
		case "CRIAR_OPORTUNIDADE":
			return `criar oportunidade${action.quadro ? ` em ${action.quadro} › ${action.estagio}` : " (sem quadro)"}`;
		case "MOVER_ESTAGIO":
			return `mover em ${action.quadro}: ${action.de ?? "(fora do quadro)"} → ${action.para}`;
		case "ESTAGIO_RECUSADO":
			return `não move em ${action.quadro} → ${action.para}: ${action.motivo}`;
		case "REGISTRAR_ENTREGUE_SEM_EVENTO":
			return `backfill silencioso: ${action.chaves.join(", ")}`;
		case "EVENTO":
			return `evento ${action.evento} (${action.chave})`;
		case "INTERACAO":
			return `interação "${action.titulo}"`;
		case "REGISTRAR_SITUACAO_COMERCIAL":
			return `situação comercial = ${action.situacao}`;
		case "ATUALIZAR_CAMPOS":
			return `campos: ${Object.keys(action.campos).join(", ")}`;
	}
}

async function main() {
	if (!isControlLifecycleSyncEnabled()) throw new Error("CONTROL_API_KEY ausente: a simulação lê o Control do ambiente simulado.");
	const { org, all, json } = readArgs();
	const now = new Date();

	const targets = org ? [{ id: org }] : await db.select({ id: organizations.id }).from(organizations).orderBy(asc(organizations.dataInsercao));

	const totals = new Map<string, number>();
	let withActions = 0;
	for (const target of targets) {
		const result = await syncControlLifecycle({ organizationId: target.id, now, dryRun: true });
		if (result.status !== "SIMULADO") {
			if (!json) console.log(`${LOG} ${target.id}: ${result.status}`);
			continue;
		}
		// Registrar a situação comercial e atualizar campos não disparam nada no Control: não contam como "algo".
		const meaningful = result.acoes.filter((action) => action.tipo !== "ATUALIZAR_CAMPOS" && action.tipo !== "REGISTRAR_SITUACAO_COMERCIAL");
		if (meaningful.length > 0) withActions += 1;
		for (const action of result.acoes) {
			const key = action.tipo === "EVENTO" ? `evento ${action.evento}` : action.tipo === "MOVER_ESTAGIO" ? `mover → ${action.para}` : action.tipo;
			totals.set(key, (totals.get(key) ?? 0) + 1);
		}
		if (json) {
			console.log(JSON.stringify({ organizacaoId: target.id, ...result }));
			continue;
		}
		if (meaningful.length === 0 && !all) continue;
		console.log("");
		console.log(`${LOG} ${target.id}${result.backfillSilencioso ? " (backfill silencioso)" : ""}`);
		if (result.acoes.length === 0) console.log(`${LOG}   nada a fazer`);
		for (const action of result.acoes) console.log(`${LOG}   - ${describe(action)}`);
	}

	if (json) return;
	console.log("");
	console.log(`${LOG} ${targets.length} organização(ões) simuladas, ${withActions} moveriam cartões ou disparariam eventos.`);
	for (const [key, total] of [...totals.entries()].sort((a, b) => b[1] - a[1])) console.log(`${LOG}   ${String(total).padStart(4)}  ${key}`);
	console.log(`${LOG} Nada foi enviado nem gravado.`);
}

main()
	.catch((error) => {
		console.error(`${LOG} Falha:`, error instanceof Error ? error.message : error);
		process.exitCode = 1;
	})
	.finally(async () => {
		await connection.end();
	});
