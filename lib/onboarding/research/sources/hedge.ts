/*
 * Fontes equivalentes em corrida escalonada. A fila de um provedor na Monid já levou minutos enquanto
 * outro respondia em segundos (Litescrape 3 min × AnyAPI 4 s × SerpApi 3 s, 09/12/2026, a mesma busca):
 * esperar uma fonte só é apostar a pesquisa inteira nela.
 */

export type THedgeAttempt<T> = {
	/** Quando começa, contado do início da corrida. Começa antes se uma anterior falhar ou voltar vazia. */
	startAfterMs: number;
	run: (signal: AbortSignal) => Promise<T>;
};

/**
 * A primeira resposta com conteúdo vence e as outras chamadas são abandonadas (o sinal de cada uma
 * aborta). Uma resposta vazia não basta sozinha: `emptyQuorum` respostas vazias encerram com "nada".
 * Falha ou resposta vazia adianta a próxima fonte só quando nenhuma outra está correndo (enquanto uma
 * corre, a próxima espera a sua hora). Só rejeita se todas falharem (com o primeiro erro).
 */
export function firstAnswer<T>(attempts: THedgeAttempt<T>[], { isEmpty, emptyQuorum = 2 }: { isEmpty: (value: T) => boolean; emptyQuorum?: number }) {
	return new Promise<T>((resolve, reject) => {
		if (!attempts.length) return reject(new Error("Nenhuma fonte para consultar."));
		const controllers = attempts.map(() => new AbortController());
		const started = attempts.map(() => false);
		const timers: ReturnType<typeof setTimeout>[] = [];
		const empties: T[] = [];
		const errors: unknown[] = [];
		let finished = 0;
		let running = 0;
		let settled = false;

		function settle(action: () => void) {
			if (settled) return;
			settled = true;
			for (const timer of timers) clearTimeout(timer);
			// Abandona quem ainda corre: nada de novas tentativas depois que a pesquisa já tem a resposta.
			for (const [index, controller] of controllers.entries()) if (started[index]) controller.abort();
			action();
		}
		function startNext() {
			const next = started.indexOf(false);
			if (next >= 0) start(next);
		}
		function done() {
			finished++;
			running--;
			if (finished < attempts.length) return running === 0 ? startNext() : undefined;
			settle(() => (empties.length ? resolve(empties[0]) : reject(errors[0])));
		}
		function start(index: number) {
			if (settled || started[index]) return;
			started[index] = true;
			running++;
			let promise: Promise<T>;
			try {
				promise = attempts[index].run(controllers[index].signal);
			} catch (error) {
				promise = Promise.reject(error);
			}
			promise.then(
				(value) => {
					if (settled) return;
					if (!isEmpty(value)) return settle(() => resolve(value));
					empties.push(value);
					if (empties.length >= emptyQuorum) return settle(() => resolve(value));
					done();
				},
				(error: unknown) => {
					if (settled) return;
					errors.push(error);
					done();
				},
			);
		}
		for (const [index, attempt] of attempts.entries()) {
			if (attempt.startAfterMs <= 0) start(index);
			else timers.push(setTimeout(() => start(index), attempt.startAfterMs));
		}
	});
}

/** O valor da promessa, ou `null` se ela não vier em `ms` (a promessa segue; sua falha é ignorada). */
export function withDeadline<T>(promise: Promise<T>, ms: number) {
	return new Promise<T | null>((resolve) => {
		const timer = setTimeout(() => resolve(null), ms);
		promise.then(
			(value) => (clearTimeout(timer), resolve(value)),
			() => (clearTimeout(timer), resolve(null)),
		);
	});
}
