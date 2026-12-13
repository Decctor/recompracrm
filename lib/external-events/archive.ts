import type { TExternalEventSourceEnum } from "@/schemas/enums";
import { retryOnPoolerCapacity } from "@/lib/db/pooler-capacity";
import { db } from "@/services/drizzle";
import { externalEvents } from "@/services/drizzle/schema";
import { and, eq } from "drizzle-orm";
import { computeExternalEventIdempotencyKey } from "./payload-hash";

const PROCESSING_ERROR_MAX_LENGTH = 2000;

// Falta de vaga no pooler (EMAXCONN) numa rajada de webhooks: ver lib/db/pooler-capacity.ts.
// O arquivamento roda dentro da request — esperas curtas, para responder ao provider em poucos
// segundos; se não der, o 5xx faz o provider reentregar.
const ARCHIVE_POOLER_RETRY_DELAYS_MS = [500, 1500] as const;
// Processamento e desfecho rodam sob `waitUntil`, sem ninguém esperando: dá para atravessar uma
// rajada inteira (a de 11/12/2026 durou cerca de um minuto em cada pico).
const PROCESSING_POOLER_RETRY_DELAYS_MS = [2000, 5000, 15000, 30000] as const;

/**
 * Arquiva um payload de webhook no inbox — chamado após a autenticação e ANTES de qualquer
 * processamento. **Contrato durável**: se o insert falhar, a exceção propaga e o route
 * handler devolve 5xx — o provider reentrega (redelivery inócua: chave de idempotência aqui,
 * índice de wamid e idempotencyKey da fila no processamento). "Catch + 200" seria payload
 * perdido com o provider achando que entregou.
 *
 * Retry com body idêntico colapsa na linha existente (`duplicate: true`) — o processamento
 * roda de novo mesmo assim, preservando o comportamento atual de redeliveries.
 */
export async function archiveExternalEvent({
	origem,
	tipo,
	payload,
}: {
	origem: TExternalEventSourceEnum;
	tipo: string;
	payload: unknown;
}): Promise<{ id: string; duplicate: boolean }> {
	const chaveIdempotencia = computeExternalEventIdempotencyKey(payload);

	// Insert com ON CONFLICT DO NOTHING + leitura: repetir é inócuo.
	return retryOnPoolerCapacity(
		async () => {
			const inserted = await db
				.insert(externalEvents)
				.values({ origem, tipo, chaveIdempotencia, payload })
				.onConflictDoNothing({ target: [externalEvents.origem, externalEvents.chaveIdempotencia] })
				.returning({ id: externalEvents.id });
			if (inserted[0]) return { id: inserted[0].id, duplicate: false };

			const existing = await db.query.externalEvents.findFirst({
				where: and(eq(externalEvents.origem, origem), eq(externalEvents.chaveIdempotencia, chaveIdempotencia)),
				columns: { id: true },
			});
			if (!existing) throw new Error("Falha ao arquivar evento externo: conflito no insert e linha não encontrada.");
			return { id: existing.id, duplicate: true };
		},
		{
			delaysMs: ARCHIVE_POOLER_RETRY_DELAYS_MS,
			onRetry: ({ attempt, delayMs }) =>
				console.warn(`[EXTERNAL_EVENTS] Pooler sem vaga ao arquivar evento de ${origem}; tentativa ${attempt} em ${delayMs}ms.`),
		},
	);
}

/**
 * Executa o processador de um evento arquivado e registra o desfecho na linha do inbox
 * (status + data + erro truncado + backfill de organização). Nunca lança: é o adapter usado
 * sob `waitUntil` nos webhooks e pelo script de replay — o desfecho volta como retorno.
 *
 * O processador (`run`) DEVE lançar em falha (não suprimir com catch interno), senão o
 * status mente e o replay reporta sucesso falso.
 */
export async function runArchivedEventProcessing({
	eventId,
	run,
	resolveOrganizationId,
	retryOnPoolerCapacityError = false,
}: {
	eventId: string;
	run: () => Promise<void>;
	/** Best-effort: falha na resolução não derruba o processamento, só deixa a org em null. */
	resolveOrganizationId?: () => Promise<string | null>;
	/**
	 * Repete `run` quando ele falha por falta de vaga no pooler (EMAXCONN). Só para
	 * processadores que podem rodar de novo após uma falha parcial — o mesmo requisito do
	 * script de replay (ex.: webhook da Meta, cujas gravações são idempotentes).
	 */
	retryOnPoolerCapacityError?: boolean;
}): Promise<"PROCESSADO" | "FALHOU"> {
	let organizacaoId: string | null = null;
	try {
		organizacaoId = (await resolveOrganizationId?.()) ?? null;
	} catch (error) {
		console.error(`[EXTERNAL_EVENTS] Falha ao resolver organização do evento ${eventId}:`, error);
	}

	let status: "PROCESSADO" | "FALHOU" = "PROCESSADO";
	let processingError: string | null = null;
	try {
		if (retryOnPoolerCapacityError) {
			await retryOnPoolerCapacity(run, {
				delaysMs: PROCESSING_POOLER_RETRY_DELAYS_MS,
				onRetry: ({ attempt, delayMs }) =>
					console.warn(`[EXTERNAL_EVENTS] Pooler sem vaga ao processar o evento ${eventId}; tentativa ${attempt} em ${delayMs}ms.`),
			});
		} else {
			await run();
		}
	} catch (error) {
		status = "FALHOU";
		const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
		processingError = message.slice(0, PROCESSING_ERROR_MAX_LENGTH);
		console.error(`[EXTERNAL_EVENTS] Falha no processamento do evento ${eventId}:`, error);
	}

	try {
		// UPDATE único da própria linha: repetir é inócuo, para qualquer origem. Sem isso o evento
		// processado ficava em RECEBIDO quando só o registro do desfecho esbarrava no pooler.
		await retryOnPoolerCapacity(
			() =>
				db
					.update(externalEvents)
					.set({
						processamentoStatus: status,
						processamentoData: new Date(),
						processamentoUltimoErro: processingError,
						...(organizacaoId ? { organizacaoId } : {}),
					})
					.where(eq(externalEvents.id, eventId)),
			{ delaysMs: PROCESSING_POOLER_RETRY_DELAYS_MS },
		);
	} catch (error) {
		console.error(`[EXTERNAL_EVENTS] Falha ao registrar o desfecho do evento ${eventId}:`, error);
	}

	return status;
}
