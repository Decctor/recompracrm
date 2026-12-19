/**
 * `Promise.all` que só rejeita depois que todas as promessas assentaram, relançando a primeira
 * falha **na ordem dos argumentos** (não na ordem de chegada).
 *
 * Para paralelizar etapas independentes com efeito colateral sem mudar o contrato de erro: com
 * `Promise.all` a rejeição de uma etapa devolve o controle enquanto as outras ainda gravam — sob
 * `waitUntil` elas podem ser congeladas no meio, e o chamador já registrou o desfecho.
 */
export async function settleAll<T extends readonly unknown[] | []>(promises: T): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
	const results = await Promise.allSettled(promises);
	for (const result of results) {
		if (result.status === "rejected") throw result.reason;
	}
	return results.map((result) => (result as PromiseFulfilledResult<unknown>).value) as { -readonly [K in keyof T]: Awaited<T[K]> };
}

/**
 * Como `settleAll`, mas executa as etapas uma de cada vez, na ordem: todas rodam mesmo que uma
 * falhe, e a primeira falha é relançada no fim. Para etapas independentes num caminho quente,
 * onde o paralelismo só multiplicava as conexões abertas por instância sem ganho que importe
 * (cada consulta leva ~1 ms e o caminho roda sob `waitUntil`).
 */
export async function settleAllInSequence<T extends readonly (() => unknown)[] | []>(
	steps: T,
): Promise<{ -readonly [K in keyof T]: T[K] extends () => infer R ? Awaited<R> : never }> {
	const values: unknown[] = [];
	let firstError: { error: unknown } | null = null;
	for (const step of steps) {
		try {
			values.push(await step());
		} catch (error) {
			values.push(undefined);
			firstError ??= { error };
		}
	}
	if (firstError) throw firstError.error;
	return values as { -readonly [K in keyof T]: T[K] extends () => infer R ? Awaited<R> : never };
}
