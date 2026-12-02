/**
 * Catálogo de campos de uma exportação: a entidade declara todos os campos que sabe exportar
 * (rótulo, grupo, permissão exigida, se depende de período) e cada tela só diz quais vêm marcados.
 * A planilha sai com os escolhidos, sempre na ordem do catálogo — nunca na ordem dos cliques —,
 * para quem monta PROCV em cima do arquivo encontrar as colunas no mesmo lugar.
 *
 * Puro e sem React: o servidor usa o mesmo catálogo para saber o que calcular.
 */

export type TExportFieldGroup<TGroupKey extends string = string> = {
	key: TGroupKey;
	label: string;
	description?: string;
};

export type TExportFieldDefinition<TGroupKey extends string = string, TPermission extends string = string> = {
	key: string;
	/** Cabeçalho da coluna na planilha. */
	label: string;
	group: TGroupKey;
	/** Explicação curta no seletor (de onde vem o número, quando fica vazio). */
	description?: string;
	/** Sem a permissão o campo não aparece no seletor e o servidor não o calcula. */
	requires?: TPermission;
	/** Depende do período da tela. */
	periodic?: boolean;
};

export type TExportPermissionSet<TPermission extends string> = Record<TPermission, boolean>;

/** Campos que a pessoa pode exportar. */
export function listAllowedExportFields<TField extends TExportFieldDefinition<string, TPermission>, TPermission extends string>(
	fields: readonly TField[],
	permissions: TExportPermissionSet<TPermission>,
) {
	return fields.filter((field) => !field.requires || permissions[field.requires]);
}

/** Chaves escolhidas, sem desconhecidas nem repetidas, na ordem do catálogo. */
export function normalizeExportFieldSelection(fields: readonly TExportFieldDefinition[], keys: Iterable<string>) {
	const wanted = new Set(keys);
	return fields.filter((field) => wanted.has(field.key)).map((field) => field.key);
}

/** Grupos que têm ao menos um dos campos dados, na ordem dos grupos. */
export function listExportFieldGroups<TGroupKey extends string>(groups: readonly TExportFieldGroup<TGroupKey>[], fields: readonly TExportFieldDefinition<TGroupKey>[]) {
	return groups
		.map((group) => ({ ...group, fields: fields.filter((field) => field.group === group.key) }))
		.filter((group) => group.fields.length > 0);
}

/** Largura de coluna proporcional ao cabeçalho, com piso e teto. */
export function resolveExportColumnWidth(header: string) {
	return Math.min(42, Math.max(14, header.length + 2));
}
