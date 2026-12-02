"use client";
import ExportFieldPicker from "@/components/Modals/Exportation/ExportFieldPicker";
import PaginatedExportMenu from "@/components/Modals/Exportation/PaginatedExportMenu";
import { listExportFieldGroups } from "@/lib/exportations/field-catalog";
import { clearStoredExportFields, readStoredExportFields, writeStoredExportFields } from "@/lib/exportations/field-selection-storage";
import { useProductsExport } from "@/lib/products/export";
import {
	getProductExportField,
	listAllowedProductExportFields,
	normalizeProductExportFields,
	PRODUCT_EXPORT_GROUPS,
	resolveProductExportPreset,
	type TProductExportPermissions,
} from "@/lib/products/export-fields";
import type { TProductExportScopeEnum } from "@/schemas/enums";
import dayjs from "dayjs";
import { useMemo, useState } from "react";

const SCOPE_COPY: Record<TProductExportScopeEnum, { title: string; description: string; note: string; lockedLabels: string[] }> = {
	PRODUTOS: {
		title: "Exportar produtos",
		description: "Escolha os campos e exporte os produtos filtrados em um arquivo XLSX.",
		note: "Uma linha por produto, com as variantes numa aba à parte. Segue os filtros e a ordenação da tela.",
		lockedLabels: ["ID DO PRODUTO", "CÓDIGO DO PRODUTO", "PRODUTO"],
	},
	ESTOQUE: {
		title: "Exportar estoque",
		description: "Escolha os campos e exporte o estoque filtrado em um arquivo XLSX.",
		note: "Uma linha por SKU: cada variante ativa na sua linha e o produto sem variantes na dele. Segue os filtros e a ordenação da tela.",
		lockedLabels: ["ID DO PRODUTO", "CÓDIGO DO PRODUTO", "PRODUTO", "ID DA VARIANTE", "VARIANTE", "CÓDIGO DA VARIANTE"],
	},
};

type ExportProductsProps = {
	scope: TProductExportScopeEnum;
	/** Filtros da aba no momento em que o modal abriu (a página é ignorada). */
	filters: { statsPeriodAfter?: Date | null; statsPeriodBefore?: Date | null } & object;
	permissions: TProductExportPermissions;
	closeModal: () => void;
};

export default function ExportProducts({ scope, filters, permissions, closeModal }: ExportProductsProps) {
	const copy = SCOPE_COPY[scope];
	// Congela os filtros de quando o modal abriu: mexer na tela atrás dele não muda a exportação em curso.
	const [params] = useState(() => {
		const { page: _page, pageSize: _pageSize, mode: _mode, ...rest } = filters as Record<string, unknown>;
		return rest;
	});
	const preset = useMemo(() => resolveProductExportPreset(scope, permissions), [scope, permissions]);
	const [fieldKeys, setFieldKeys] = useState(() => {
		const stored = readStoredExportFields(`produtos:${scope}`);
		return stored ? normalizeProductExportFields(stored, permissions) : preset;
	});
	const groups = useMemo(() => listExportFieldGroups(PRODUCT_EXPORT_GROUPS, listAllowedProductExportFields(permissions)), [permissions]);

	const updateFieldKeys = (keys: string[]) => {
		const normalized = normalizeProductExportFields(keys, permissions);
		setFieldKeys(normalized);
		writeStoredExportFields(`produtos:${scope}`, normalized);
	};
	const resetToPreset = () => {
		setFieldKeys(preset);
		clearStoredExportFields(`produtos:${scope}`);
	};
	const isPreset = fieldKeys.length === preset.length && fieldKeys.every((key, index) => key === preset[index]);

	const exporter = useProductsExport({ scope, params, fieldKeys });
	const periodNote = describePeriod(fieldKeys, filters.statsPeriodAfter ?? null, filters.statsPeriodBefore ?? null);

	return (
		<PaginatedExportMenu
			title={copy.title}
			description={copy.description}
			note={copy.note}
			exporter={exporter}
			download={{ label: "BAIXAR XLSX", onClick: () => exporter.downloadXlsx() }}
			completedMessage={`${exporter.exportData.length} produtos prontos para download.`}
			size="wide"
			closeModal={closeModal}
		>
			<div className="flex flex-col gap-2">
				<ExportFieldPicker
					groups={groups}
					selected={fieldKeys}
					onChange={updateFieldKeys}
					lockedLabels={copy.lockedLabels}
					onResetToPreset={resetToPreset}
					isPreset={isPreset}
				/>
				{periodNote ? <p className="text-muted-foreground text-xs">{periodNote}</p> : null}
			</div>
		</PaginatedExportMenu>
	);
}

/** Só fala de período quando algum campo escolhido depende dele. */
function describePeriod(fieldKeys: string[], after: Date | null, before: Date | null) {
	const periodic = fieldKeys.map(getProductExportField).filter((field) => field?.periodic);
	if (periodic.length === 0) return null;
	const format = (date: Date) => dayjs(date).format("DD/MM/YYYY");
	if (after && before) return `Campos de período usam o período da tela: ${format(after)} a ${format(before)}.`;
	if (after) return `Campos de período usam o período da tela: desde ${format(after)}.`;
	if (before) return `Campos de período usam o período da tela: até ${format(before)}.`;
	const ledgerBased = periodic.some((field) => field?.group === "ESTOQUE" || field?.group === "REPOSICAO");
	return ledgerBased
		? "Sem período na tela: as vendas contam todo o histórico; entradas, saídas e giro, os últimos 30 dias."
		: "Sem período na tela: as vendas contam todo o histórico.";
}
