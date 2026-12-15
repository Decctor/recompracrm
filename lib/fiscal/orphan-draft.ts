/**
 * Rascunho órfão: documento que ficou em RASCUNHO porque o processo que o criou morreu entre a
 * criação e o preparo (banco recusando conexões, função interrompida). Nesse caso nem o `catch`
 * consegue gravar ERRO, e nada mais volta ao documento: a fila já reconheceu a mensagem, o
 * agendamento da venda já foi limpo, o worker só olha PRONTO_PARA_ENVIO/ERRO e os gatilhos da
 * venda param em "documento existente".
 *
 * Um rascunho legítimo vive milissegundos (criação → preparo, na mesma requisição), então idade
 * basta para separar os dois.
 */
export const FISCAL_ORPHAN_DRAFT_MINUTES = 15;

/**
 * Até quando o worker reenvia sozinho. Depois disso a nota só aparece nas pendências e o reenvio é
 * decisão do operador: uma venda de semanas atrás pode ter mudado (devolução combinada, nota
 * emitida por fora) sem que o sistema saiba.
 */
export const FISCAL_ORPHAN_DRAFT_AUTO_RETRY_DAYS = 7;

export function resolveOrphanDraftCutoff(now: Date) {
	return new Date(now.getTime() - FISCAL_ORPHAN_DRAFT_MINUTES * 60_000);
}

export function resolveOrphanDraftAutoRetryWindow(now: Date) {
	return {
		oldest: new Date(now.getTime() - FISCAL_ORPHAN_DRAFT_AUTO_RETRY_DAYS * 86_400_000),
		newest: resolveOrphanDraftCutoff(now),
	};
}

export function isOrphanFiscalDraft({ statusInterno, dataInsercao }: { statusInterno: string; dataInsercao: Date }, now: Date = new Date()) {
	return statusInterno === "RASCUNHO" && dataInsercao.getTime() <= resolveOrphanDraftCutoff(now).getTime();
}
