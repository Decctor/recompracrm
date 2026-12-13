/**
 * Perfil do pool de conexões por função da Vercel.
 *
 * O Supavisor limita o total de clientes (200), somando todas as instâncias, e cada instância abre
 * até `max` conexões. As consultas levam menos de 1 ms em média, então o que esgota o limite não é
 * o trabalho do banco, e sim conexões paradas em instâncias demais — nos consumers de fila, que a
 * Vercel escala sem teto de concorrência, isso cresce com o número de campanhas simultâneas.
 *
 * Uma função dedicada (consumer de fila) pode pedir um pool compacto importando
 * `@/services/drizzle/compact-pool` como o PRIMEIRO import do arquivo da rota: o perfil precisa
 * estar definido antes de `@/services/drizzle` ser avaliado. Só em rotas que viram função própria
 * (com gatilho de fila no vercel.json); numa rota comum o pool seria compartilhado com outras rotas
 * da mesma função.
 */

export type TDatabasePoolProfile = {
	max: number;
	idleTimeoutSeconds: number;
};

export const DEFAULT_DATABASE_POOL_PROFILE: TDatabasePoolProfile = { max: 10, idleTimeoutSeconds: 20 };

// Cinco conexões cobrem as consultas em paralelo dos consumers (início do envio, grupos de
// destinatários) sem espera relevante, e cada transação desses fluxos só usa o próprio `tx`.
export const COMPACT_DATABASE_POOL_PROFILE: TDatabasePoolProfile = { max: 5, idleTimeoutSeconds: 5 };

const PROFILE_KEY = Symbol.for("recompracrm.database.poolProfile");
const CREATED_KEY = Symbol.for("recompracrm.database.poolCreated");

type TGlobalWithProfile = typeof globalThis & {
	[PROFILE_KEY]?: TDatabasePoolProfile;
	[CREATED_KEY]?: boolean;
};

export function setDatabasePoolProfile(profile: TDatabasePoolProfile) {
	const target = globalThis as TGlobalWithProfile;
	if (target[CREATED_KEY]) {
		// O pool já foi criado com outro perfil: o import do perfil não veio primeiro.
		console.warn("[DATABASE] Perfil de pool definido depois da criação do pool; mantido o perfil anterior.", profile);
		return;
	}
	target[PROFILE_KEY] = profile;
}

/** Lido uma vez, ao criar o pool; marca o pool como criado. */
export function takeDatabasePoolProfile(): TDatabasePoolProfile {
	const target = globalThis as TGlobalWithProfile;
	target[CREATED_KEY] = true;
	return target[PROFILE_KEY] ?? DEFAULT_DATABASE_POOL_PROFILE;
}
