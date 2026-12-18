"use client";

import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { InteractiveFilter, type InteractiveFilterOption } from "@/components/ui/interactive-filter";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
	AlertCircle,
	Archive,
	ArchiveRestore,
	CalendarPlus,
	CheckCircle2,
	CircleGauge,
	CircleX,
	Clock,
	Clock3,
	Copy,
	Diamond,
	Eye,
	FilePenLine,
	GitCompare,
	Info,
	ListFilter,
	MoreHorizontal,
	Pencil,
	Phone,
	Plus,
	RefreshCw,
	Send,
	Trash2,
	TriangleAlert,
	X,
} from "lucide-react";
import { useMessageTemplates } from "@/lib/queries/message-templates";
import GeneralPaginationComponent from "@/components/Utils/Pagination";
import ErrorComponent from "@/components/Layouts/ErrorComponent";
import { TGetMessageTemplatesOutputDefault } from "@/app/api/message-templates/route";
import { getErrorMessage } from "@/lib/errors";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { formatDateAsLocale } from "@/lib/formatting";
import { useMemo, useState } from "react";
import TemplatePreview from "@/components/MessageTemplates/TemplatePreview";
import { useWhatsappConnections } from "@/lib/queries/whatsapp-connections";
import { TGetWhatsappConnectionsOutput } from "@/app/api/whatsapp-connections/route";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import TestMessageTemplate from "@/components/Modals/MessageTemplates/TestMessageTemplate";
import { ViewMessageTemplatePhone } from "@/components/Modals/MessageTemplates/ViewMessageTemplatePhone";
import { CompareMessageTemplateVersions } from "@/components/Modals/MessageTemplates/CompareMessageTemplateVersions";
import { SubmitMessageTemplateDialog } from "@/components/MessageTemplates/SubmitMessageTemplateDialog";
import {
	MESSAGE_TEMPLATE_LIFECYCLE_FILTER_LABELS,
	MESSAGE_TEMPLATE_QUALITY_LABELS,
	MessageTemplateLifecycleBadge,
	MessageTemplatePhoneStatusBadge,
	getMessageTemplateLifecycleActionLabel,
	getMessageTemplateLifecycleTone,
} from "@/components/MessageTemplates/lifecycle-view";
import { LoadingButton } from "@/components/loading-button";
import { deleteMessageTemplate, setMessageTemplateArchived, submitMessageTemplates, syncMessageTemplates } from "@/lib/mutations/message-templates";
import type { TCommunicationPermissions } from "@/lib/permissions/communication";
import type { TMessageTemplateLifecycleAction } from "@/lib/message-templates/lifecycle";
import type { TMessageTemplateLifecycleFilterEnum } from "@/schemas/enums";
import type { TSubmitMessageTemplatesOutput } from "@/app/api/message-templates/submission/route";
import { appRoutes } from "@/lib/navigation/routes";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

type CommunicationTemplatesPageProps = {
	organizationName: string;
	showNewTemplateAction?: boolean;
	/**
	 * Permissões de comunicação do membro (lib/permissions/communication.ts), resolvidas por quem monta a
	 * tela. Sem `editar` somem criar, editar, testar e arquivar; sem `publicar` somem sincronizar e enviar à Meta.
	 */
	permissions: TCommunicationPermissions;
};

export type TTemplateListItem = TGetMessageTemplatesOutputDefault["messageTemplates"][number];

const BUILDER_PATH = "/dashboard/communication/builder";
const LIFECYCLE_FILTER_OPTIONS_ORDER: Exclude<TMessageTemplateLifecycleFilterEnum, "TODOS">[] = [
	"ACAO",
	"RASCUNHO",
	"EM_ANALISE",
	"COM_PROBLEMA",
	"APROVADO",
	"ARQUIVADO",
];

function renderLifecycleFilterIcon(filter: Exclude<TMessageTemplateLifecycleFilterEnum, "TODOS">) {
	switch (filter) {
		case "ACAO":
			return <AlertCircle className="size-4 text-warning-surface-foreground" />;
		case "RASCUNHO":
			return <FilePenLine className="size-4 text-muted-foreground" />;
		case "EM_ANALISE":
			return <Clock3 className="size-4 text-info-surface-foreground" />;
		case "COM_PROBLEMA":
			return <CircleX className="size-4 text-destructive-surface-foreground" />;
		case "APROVADO":
			return <CheckCircle2 className="size-4 text-success-surface-foreground" />;
		case "ARQUIVADO":
			return <Archive className="size-4 text-muted-foreground" />;
	}
}

export type TemplatesInlineFiltersProps = {
	activeFilter: TMessageTemplateLifecycleFilterEnum;
	counts: Partial<Record<TMessageTemplateLifecycleFilterEnum, number>> | null;
	onFilterChange: (nextFilter: TMessageTemplateLifecycleFilterEnum) => void;
};

export function TemplatesInlineFilters({ activeFilter, counts, onFilterChange }: TemplatesInlineFiltersProps) {
	const options = useMemo<InteractiveFilterOption<Exclude<TMessageTemplateLifecycleFilterEnum, "TODOS">>[]>(() => {
		return LIFECYCLE_FILTER_OPTIONS_ORDER.filter((filter) => {
			if (filter === "ARQUIVADO" && !counts?.ARQUIVADO && activeFilter !== "ARQUIVADO") return false;
			return true;
		}).map((filter) => {
			const count = counts?.[filter];
			const baseLabel = MESSAGE_TEMPLATE_LIFECYCLE_FILTER_LABELS[filter];
			return {
				id: filter,
				value: filter,
				label: typeof count === "number" ? `${baseLabel} (${count})` : baseLabel,
				startContent: renderLifecycleFilterIcon(filter),
				keywords: [baseLabel, filter],
			};
		});
	}, [counts, activeFilter]);

	const activeCount = activeFilter !== "TODOS" ? counts?.[activeFilter] : undefined;
	const activeLabel =
		activeFilter !== "TODOS"
			? `${MESSAGE_TEMPLATE_LIFECYCLE_FILTER_LABELS[activeFilter].toUpperCase()}${typeof activeCount === "number" ? ` (${activeCount})` : ""}`
			: null;

	return (
		<div className="flex w-full flex-wrap items-center gap-2">
			<InteractiveFilter.Root className="w-fit">
				<InteractiveFilter.Trigger>
					<InteractiveFilter.Icon>
						<ListFilter className="h-4 w-4 min-h-4 min-w-4" />
						<InteractiveFilter.Label>SITUAÇÃO</InteractiveFilter.Label>
					</InteractiveFilter.Icon>
					<InteractiveFilter.Value>{activeLabel ? <strong>{activeLabel}</strong> : <span>TODOS</span>}</InteractiveFilter.Value>
					{activeFilter !== "TODOS" ? <InteractiveFilter.Clear onClear={() => onFilterChange("TODOS")} /> : null}
				</InteractiveFilter.Trigger>
				<InteractiveFilter.Content className="w-72 p-0">
					<InteractiveFilter.SingleContent
						options={options}
						value={activeFilter === "TODOS" ? null : activeFilter}
						onChange={(nextFilter) => onFilterChange(nextFilter)}
						onClear={() => onFilterChange("TODOS")}
						isCleared={activeFilter === "TODOS"}
						clearLabel={typeof counts?.TODOS === "number" ? `Todos (${counts.TODOS})` : "Todos"}
						searchPlaceholder="Buscar situação..."
						emptyLabel="Nenhuma situação encontrada."
					/>
				</InteractiveFilter.Content>
			</InteractiveFilter.Root>
		</div>
	);
}

function getWhatsappConnectionPhones(whatsappConnections: TGetWhatsappConnectionsOutput["data"]) {
	return whatsappConnections.flatMap((connection) =>
		connection.telefones.map((phone) => ({
			phoneId: phone.id,
			phoneNumber: phone.numero,
			connectionId: connection.id,
			connectionType: connection.tipoConexao,
		})),
	);
}
export type TWhatsappConnectionPhones = ReturnType<typeof getWhatsappConnectionPhones>;

/** A mensagem do servidor já nomeia o que falhou; aqui só se escolhe o tom. */
function notifySubmissionResult(response: TSubmitMessageTemplatesOutput) {
	if (response.data.failed > 0) toast.warning(response.message);
	else toast.success(response.message);
}

function renderPrimaryActionIcon(action: TMessageTemplateLifecycleAction | null) {
	switch (action) {
		case "ENVIAR":
		case "TESTAR":
			return <Send className="size-3.5" />;
		case "CORRIGIR":
			return <Pencil className="size-3.5" />;
		case "DUPLICAR":
			return <Copy className="size-3.5" />;
		case "ATUALIZAR":
			return <RefreshCw className="size-3.5" />;
		case "DESARQUIVAR":
			return <ArchiveRestore className="size-3.5" />;
		default:
			return null;
	}
}

export default function CommunicationTemplatesPage({
	organizationName: _organizationName,
	showNewTemplateAction = true,
	permissions,
}: CommunicationTemplatesPageProps) {
	const queryClient = useQueryClient();
	const { data: whatsappConnections, isSuccess: whatsappConnectionsLoaded } = useWhatsappConnections();
	const {
		data: templatesResult,
		isLoading,
		isSuccess,
		isError,
		error,
		params,
		updateParams,
	} = useMessageTemplates({ initialParams: { search: "", page: 1, pageSize: DEFAULT_PAGE_SIZE, lifecycleFilter: "TODOS" } });
	const templates = templatesResult?.messageTemplates ?? [];
	const templatesMatched = templatesResult?.messageTemplatesMatched ?? 0;
	const totalPages = templatesResult?.totalPages ?? 0;
	const counts = templatesResult?.contagens ?? null;
	const activeFilter = params.lifecycleFilter ?? "TODOS";

	const whatsappConnectionPhones = useMemo(() => getWhatsappConnectionPhones(whatsappConnections ?? []), [whatsappConnections]);
	const phoneNumberById = useMemo(
		() => new Map(whatsappConnectionPhones.map((phone) => [phone.phoneId, phone.phoneNumber])),
		[whatsappConnectionPhones],
	);
	const hasMetaCloudApiConnection = useMemo(
		() => (whatsappConnections ?? []).some((connection) => connection.tipoConexao === "META_CLOUD_API"),
		[whatsappConnections],
	);
	const showSyncAction = hasMetaCloudApiConnection && permissions.publicar;
	const showCreateAction = showNewTemplateAction && permissions.editar;
	const showNoPhoneBanner = whatsappConnectionsLoaded && whatsappConnectionPhones.length === 0;

	// Seleção para o envio em lote: só entram templates cuja ação principal é enviar.
	const [selectedIds, setSelectedIds] = useState<string[]>([]);
	const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
	const selectableTemplates = useMemo(
		() => (permissions.publicar ? templates.filter((template) => template.organizacaoId && template.ciclo.acao === "ENVIAR") : []),
		[templates, permissions.publicar],
	);
	const selectedTemplates = useMemo(
		() => selectableTemplates.filter((template) => selectedIds.includes(template.id)),
		[selectableTemplates, selectedIds],
	);
	const bulkPhoneNumbers = useMemo(() => {
		const ids = new Set(
			selectedTemplates.flatMap((template) => template.ciclo.telefones.filter((phone) => phone.paraEnviar).map((phone) => phone.telefoneId)),
		);
		return [...ids].map((id) => phoneNumberById.get(id) ?? id);
	}, [selectedTemplates, phoneNumberById]);

	const handleOnMutate = async () => await queryClient.cancelQueries({ queryKey: ["message-templates"] });
	const handleOnSettled = async () => {
		await queryClient.invalidateQueries({ queryKey: ["message-templates"] });
		await queryClient.invalidateQueries({ queryKey: ["message-template-by-id"] });
	};

	const { mutate: syncTemplatesMutation, isPending: isSyncingTemplates } = useMutation({
		mutationKey: ["sync-message-templates"],
		mutationFn: syncMessageTemplates,
		onMutate: handleOnMutate,
		onSuccess: (response) => {
			const failedPhones = response.data.phoneErrors;
			if (failedPhones.length > 0) {
				const failureSummary = failedPhones.map((phone) => `${phone.telefoneNome} (${phone.telefoneNumero})`).join(", ");
				toast.warning(`${response.message} Telefones com falha: ${failureSummary}.`);
				return;
			}
			toast.success(response.message);
		},
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: handleOnSettled,
	});

	const { mutate: bulkSubmitMutation, isPending: isBulkSubmitting } = useMutation({
		mutationKey: ["submit-message-templates-bulk"],
		mutationFn: submitMessageTemplates,
		onMutate: handleOnMutate,
		onSuccess: (response) => {
			notifySubmissionResult(response);
			setSelectedIds([]);
			setBulkDialogOpen(false);
		},
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: handleOnSettled,
	});

	function toggleSelected(templateId: string, checked: boolean) {
		setSelectedIds((current) => (checked ? [...new Set([...current, templateId])] : current.filter((id) => id !== templateId)));
	}

	return (
		<div className="text-numeric flex h-full w-full flex-col gap-3">
			<div className="flex w-full flex-col gap-2">
				{showSyncAction || showCreateAction ? (
					<div className="flex w-full flex-wrap items-center justify-end gap-2">
						{showSyncAction ? (
							<LoadingButton
								size="sm"
								variant="secondary"
								className="flex items-center gap-2"
								onClick={() => syncTemplatesMutation({})}
								loading={isSyncingTemplates}
								disabled={isSyncingTemplates}
							>
								<RefreshCw className="h-4 w-4 min-h-4 min-w-4" />
								SINCRONIZAR TEMPLATES
							</LoadingButton>
						) : null}
						{showCreateAction ? (
							<Button size="sm" asChild>
								<Link href={BUILDER_PATH} className="flex items-center gap-2">
									<Plus className="h-4 w-4 min-h-4 min-w-4" />
									NOVO TEMPLATE
								</Link>
							</Button>
						) : null}
					</div>
				) : null}
				{showNoPhoneBanner ? (
					<div className="flex w-full flex-col gap-2 rounded-xl border border-warning/35 bg-warning-surface px-3.5 py-2.5 text-warning-surface-foreground sm:flex-row sm:items-center sm:justify-between">
						<div className="flex items-start gap-2">
							<TriangleAlert className="mt-0.5 size-4 shrink-0" />
							<p className="text-xs leading-relaxed font-medium">
								Nenhum número de WhatsApp conectado. Os templates funcionam por e-mail, mas só vão para a Meta depois que um número for conectado.
							</p>
						</div>
						<Button size="sm" variant="outline" className="shrink-0 bg-card text-foreground" asChild>
							<Link href={appRoutes.channels.whatsapp()}>CONECTAR WHATSAPP</Link>
						</Button>
					</div>
				) : null}
				<Input
					value={params.search ?? ""}
					placeholder="Pesquisar template..."
					onChange={(e) => updateParams({ search: e.target.value, page: 1 })}
					className="w-full rounded-xl"
				/>
				<TemplatesInlineFilters
					activeFilter={activeFilter}
					counts={counts}
					onFilterChange={(lifecycleFilter) => {
						updateParams({ lifecycleFilter, page: 1 });
						setSelectedIds([]);
					}}
				/>
			</div>
			{selectableTemplates.length > 0 ? (
				<div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2 shadow-2xs">
					<label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
						<Checkbox
							checked={selectedTemplates.length > 0 && selectedTemplates.length === selectableTemplates.length}
							onCheckedChange={(checked) => setSelectedIds(checked ? selectableTemplates.map((template) => template.id) : [])}
						/>
						{selectedTemplates.length > 0
							? `${selectedTemplates.length} selecionado${selectedTemplates.length === 1 ? "" : "s"}`
							: `Selecionar os ${selectableTemplates.length} prontos para enviar nesta página`}
					</label>
					{selectedTemplates.length > 0 ? (
						<div className="flex items-center gap-1.5">
							<Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
								<X className="size-3.5" />
								LIMPAR
							</Button>
							<Button size="sm" onClick={() => setBulkDialogOpen(true)}>
								<Send className="size-3.5" />
								ENVIAR {selectedTemplates.length} PARA APROVAÇÃO
							</Button>
						</div>
					) : null}
				</div>
			) : null}
			<GeneralPaginationComponent
				activePage={params.page ?? 1}
				queryLoading={isLoading}
				selectPage={(page) => updateParams({ page })}
				totalPages={totalPages ?? 0}
				pageSize={params.pageSize}
				onPageSizeChange={(pageSize) => updateParams({ pageSize, page: 1 })}
				itemsMatchedText={templatesMatched === 1 ? "1 template encontrado" : `${templatesMatched} templates encontrados`}
				itemsShowingText={`mostrando ${templates.length}`}
			/>
			{isLoading ? <p className="flex w-full items-center justify-center animate-pulse">Carregando templates...</p> : null}
			{isError ? <ErrorComponent msg={getErrorMessage(error)} /> : null}
			{isSuccess ? (
				<div className="flex w-full flex-col gap-1.5">
					{templates.length > 0 ? (
						templates.map((template) => (
							<TemplateCard
								key={template.id}
								template={template}
								callbacks={{ onMutate: handleOnMutate, onSettled: handleOnSettled }}
								whatsappConnectionPhones={whatsappConnectionPhones}
								permissions={permissions}
								selectable={selectableTemplates.some((item) => item.id === template.id)}
								selected={selectedIds.includes(template.id)}
								onSelectedChange={(checked) => toggleSelected(template.id, checked)}
							/>
						))
					) : (
						<p className="flex w-full items-center justify-center py-6 text-sm text-muted-foreground">
							{activeFilter === "ACAO" ? "Nenhum template precisa de ação agora." : "Nenhum template encontrado."}
						</p>
					)}
				</div>
			) : null}
			<SubmitMessageTemplateDialog
				open={bulkDialogOpen}
				onOpenChange={setBulkDialogOpen}
				templateLabel={selectedTemplates.length === 1 ? (selectedTemplates[0]?.nome ?? "1 template") : `${selectedTemplates.length} templates`}
				phoneNumbers={bulkPhoneNumbers}
				hasApprovedVersion={selectedTemplates.some((template) => template.ciclo.telefonesAprovados > 0)}
				loading={isBulkSubmitting}
				onConfirm={() => bulkSubmitMutation({ messageTemplateIds: selectedTemplates.map((template) => template.id) })}
			/>
		</div>
	);
}

export type TemplateCardProps = {
	template: TTemplateListItem;
	whatsappConnectionPhones: TWhatsappConnectionPhones;
	permissions: TCommunicationPermissions;
	selectable: boolean;
	selected: boolean;
	onSelectedChange: (checked: boolean) => void;
	callbacks: {
		onMutate?: () => void;
		onSuccess?: () => void;
		onError?: () => void;
		onSettled?: () => void;
	};
};

export function TemplateCard({ template, whatsappConnectionPhones, permissions, selectable, selected, onSelectedChange, callbacks }: TemplateCardProps) {
	const router = useRouter();
	const { ciclo } = template;
	const [testingTemplate, setTestingTemplate] = useState(false);
	const [viewPhoneTelefoneId, setViewPhoneTelefoneId] = useState<string | null>(null);
	const [comparing, setComparing] = useState(false);
	const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
	const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
	const [deleteFromMeta, setDeleteFromMeta] = useState(false);

	// Templates gerais (sem organização) só são lidos.
	const ownTemplate = !!template.organizacaoId;
	const canEdit = ownTemplate && permissions.editar;
	const canPublish = ownTemplate && permissions.publicar;
	const isArchived = ciclo.estado === "ARQUIVADO";
	const tone = getMessageTemplateLifecycleTone(ciclo);
	const actionLabel = getMessageTemplateLifecycleActionLabel(ciclo);
	const phoneNumberById = useMemo(
		() => new Map(whatsappConnectionPhones.map((phone) => [phone.phoneId, phone.phoneNumber])),
		[whatsappConnectionPhones],
	);
	const submitPhoneNumbers = ciclo.telefones
		.filter((phone) => phone.paraEnviar)
		.map((phone) => phoneNumberById.get(phone.telefoneId) ?? phone.telefoneId);
	const wasSent = ciclo.telefones.some((phone) => phone.status !== "NAO_ENVIADO" && phone.status !== "RASCUNHO");
	const showQuality = ciclo.telefonesAprovados > 0 && template.qualidadeGeral !== "PENDENTE";
	const showUnsentBadge = ciclo.alteracoesNaoEnviadas && ciclo.estado !== "RASCUNHO";
	const hasApprovedUnsentDiff = ciclo.alteracoesNaoEnviadas && ciclo.telefonesAprovados > 0;

	const { mutate: submitMutation, isPending: isSubmitting } = useMutation({
		mutationKey: ["submit-message-templates", template.id],
		mutationFn: submitMessageTemplates,
		onMutate: () => callbacks.onMutate?.(),
		onSuccess: (response) => {
			notifySubmissionResult(response);
			setSubmitDialogOpen(false);
		},
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: () => callbacks.onSettled?.(),
	});
	const { mutate: syncMutation, isPending: isSyncing } = useMutation({
		mutationKey: ["sync-message-template", template.id],
		mutationFn: syncMessageTemplates,
		onMutate: () => callbacks.onMutate?.(),
		onSuccess: (response) => toast.success(response.message),
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: () => callbacks.onSettled?.(),
	});
	const { mutate: archiveMutation, isPending: isArchiving } = useMutation({
		mutationKey: ["archive-message-template", template.id],
		mutationFn: setMessageTemplateArchived,
		onMutate: () => callbacks.onMutate?.(),
		onSuccess: (response) => toast.success(response.message),
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: () => callbacks.onSettled?.(),
	});
	const { mutate: deleteMutation, isPending: isDeleting } = useMutation({
		mutationKey: ["delete-message-template", template.id],
		mutationFn: deleteMessageTemplate,
		onMutate: () => callbacks.onMutate?.(),
		onSuccess: (response) => {
			toast.success(response.message);
			setDeleteDialogOpen(false);
		},
		onError: (error) => toast.error(getErrorMessage(error)),
		onSettled: () => callbacks.onSettled?.(),
	});

	const editHref = `${BUILDER_PATH}?templateId=${template.id}`;
	const duplicateHref = `${BUILDER_PATH}?duplicateFrom=${template.id}`;

	// A ação principal respeita as permissões: sem a permissão certa, o botão some e o estado continua dizendo o que falta.
	function resolvePrimaryAction(): { onClick: () => void; loading: boolean } | null {
		switch (ciclo.acao) {
			case "ENVIAR":
				return canPublish ? { onClick: () => setSubmitDialogOpen(true), loading: isSubmitting } : null;
			case "CORRIGIR":
				return canEdit ? { onClick: () => router.push(editHref), loading: false } : null;
			case "DUPLICAR":
				return canEdit ? { onClick: () => router.push(duplicateHref), loading: false } : null;
			case "ATUALIZAR":
				return canPublish ? { onClick: () => syncMutation({ messageTemplateId: template.id }), loading: isSyncing } : null;
			case "TESTAR":
				return canEdit ? { onClick: () => setTestingTemplate(true), loading: false } : null;
			case "DESARQUIVAR":
				return canEdit ? { onClick: () => archiveMutation({ messageTemplateId: template.id, archived: false }), loading: isArchiving } : null;
			default:
				return null;
		}
	}
	const primaryAction = resolvePrimaryAction();
	const showInlineEdit = canEdit && !isArchived && ciclo.acao !== "CORRIGIR" && ciclo.acao !== "DUPLICAR";
	const showInlineCompare = canEdit && hasApprovedUnsentDiff && ciclo.estado === "APROVADO";
	const showOverflowMenu = canEdit || (canPublish && wasSent);
	const isApprovedInSync = ciclo.acao === "TESTAR";

	return (
		<div
			className={cn(
				"bg-card border-border text-numeric flex w-full flex-col gap-2 rounded-xl border px-3.5 py-3.5 shadow-2xs transition-colors",
				selected && "border-primary/45 ring-1 ring-primary/15",
				isArchived && "opacity-75",
			)}
		>
			<div className="flex w-full flex-col gap-2">
				<div className="flex w-full flex-wrap items-center justify-between gap-2">
					<div className="flex min-w-0 flex-wrap items-center gap-2">
						{selectable ? (
							<Checkbox
								checked={selected}
								onCheckedChange={(checked) => onSelectedChange(checked === true)}
								aria-label={`Selecionar ${template.nome}`}
							/>
						) : null}
						<span className="text-xs leading-none font-extrabold tracking-wide text-foreground">TEMPLATE</span>
						<p className="max-w-full truncate rounded-lg bg-primary/10 px-2 py-1 text-xs font-medium text-foreground">{template.nome}</p>
						{showUnsentBadge ? (
							<Chip.Root variant="warning" size="sm" shape="xl" className="py-1">
								<Chip.Icon>
									<GitCompare />
								</Chip.Icon>
								<Chip.Label caps weight="bold">
									ALTERAÇÕES NÃO ENVIADAS
								</Chip.Label>
							</Chip.Root>
						) : null}
					</div>
					<div className="flex shrink-0 flex-wrap items-center gap-1.5">
						<Popover>
							<PopoverTrigger
								render={
									<Button
										type="button"
										size="sm"
										variant="ghost"
										className="-ml-2 h-8 gap-1.5 px-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground sm:ml-0"
									>
										<Eye className="size-3.5" />
										PREVIEW
									</Button>
								}
							/>
							<PopoverContent
								className="max-h-[70vh] w-[360px] max-w-[calc(100vw-2rem)] overflow-auto p-2 scrollbar-thin scrollbar-track-primary/10 scrollbar-thumb-primary/30"
								side="bottom"
								align="end"
							>
								<TemplatePreview content={template.conteudo} />
							</PopoverContent>
						</Popover>

						{template.alerta ? (
							<Popover>
								<PopoverTrigger
									type="button"
									className="rounded-xl transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
								>
									<Chip.Root variant="warning" size="md" shape="xl">
										<Chip.Icon>
											<TriangleAlert />
										</Chip.Icon>
										<Chip.Label caps weight="bold">
											ALERTA
										</Chip.Label>
									</Chip.Root>
								</PopoverTrigger>
								<PopoverContent className="w-80 max-w-[calc(100vw-2rem)] gap-1.5 p-3" side="bottom" align="end">
									<p className="text-xs font-bold tracking-tight">Atenção na sincronização</p>
									<p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{template.alerta}</p>
								</PopoverContent>
							</Popover>
						) : null}

						{ciclo.telefonesConectados > 0 ? (
							<Popover>
								<PopoverTrigger
									type="button"
									className="inline-flex items-center gap-2 rounded-xl px-1.5 py-0.5 transition-colors hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
									aria-label={`Ver status nos ${ciclo.telefonesConectados} números conectados`}
								>
									<span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
										<Phone className="size-3.5" />
										<span>
											{ciclo.telefonesAprovados}/{ciclo.telefonesConectados}
										</span>
									</span>
									<MessageTemplateLifecycleBadge ciclo={ciclo} compact />
								</PopoverTrigger>
								<PopoverContent className="flex w-88 max-w-[calc(100vw-2rem)] flex-col gap-2.5 p-3" side="bottom" align="end">
									<div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
										<h3 className="text-xs font-bold tracking-tight">TELEFONES CONECTADOS</h3>
										<span className="text-[0.65rem] font-medium text-muted-foreground">
											{ciclo.telefonesAprovados}/{ciclo.telefonesConectados} aprovados
										</span>
									</div>
									<div className="flex max-h-[min(50vh,280px)] w-full flex-col gap-2 overflow-y-auto scrollbar-thin scrollbar-track-primary/10 scrollbar-thumb-primary/30">
										{ciclo.telefones.map((phone) => {
											const quality = phone.qualidade ? MESSAGE_TEMPLATE_QUALITY_LABELS[phone.qualidade] : null;
											const phoneMeta = [
												quality,
												phone.alteracoesNaoEnviadas ? "alterações não enviadas" : null,
												phone.dataEnvio ? `enviado em ${formatDateAsLocale(phone.dataEnvio, true)}` : null,
											]
												.filter(Boolean)
												.join(" · ");

											return (
												<div
													key={phone.telefoneId}
													className="flex flex-col gap-1.5 rounded-lg border border-border/80 bg-muted/30 p-2.5"
												>
													<div className="flex items-center justify-between gap-2">
														<div className="flex min-w-0 items-center gap-1.5">
															<Phone className="size-3.5 shrink-0 text-muted-foreground" />
															<span className="truncate text-xs font-medium text-foreground">
																{phoneNumberById.get(phone.telefoneId) ?? phone.telefoneId}
															</span>
														</div>
														<MessageTemplatePhoneStatusBadge status={phone.status} />
													</div>
													{phoneMeta || phone.status !== "NAO_ENVIADO" ? (
														<div className="flex items-center justify-between gap-2">
															<span className="text-[0.65rem] leading-snug text-muted-foreground">{phoneMeta || "Sem envio registrado"}</span>
															{phone.status !== "NAO_ENVIADO" ? (
																<Button
																	type="button"
																	size="xs"
																	variant="ghost"
																	className="h-6 shrink-0 px-2 text-[0.65rem] font-semibold"
																	onClick={() => setViewPhoneTelefoneId(phone.telefoneId)}
																>
																	DETALHES
																</Button>
															) : null}
														</div>
													) : null}
													{phone.motivo ? (
														<p className="text-[0.65rem] leading-relaxed text-destructive-surface-foreground">{phone.motivo.texto}</p>
													) : null}
												</div>
											);
										})}
									</div>
								</PopoverContent>
							</Popover>
						) : (
							<MessageTemplateLifecycleBadge ciclo={ciclo} />
						)}
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground">
					<span className="inline-flex items-center gap-1 text-foreground/80">
						<Diamond className="size-3.5 shrink-0" />
						{template.categoria}
					</span>
					{showQuality ? (
						<span className="inline-flex items-center gap-1 text-foreground/80">
							<CircleGauge className="size-3.5 shrink-0" />
							{template.qualidadeGeral}
						</span>
					) : null}
					{ciclo.estado === "EM_ANALISE" && ciclo.dataEnvio ? (
						<span className="inline-flex items-center gap-1">
							<Clock className="size-3.5 shrink-0" />
							Enviado em {formatDateAsLocale(ciclo.dataEnvio, true)}
						</span>
					) : null}
				</div>
			</div>

			{ciclo.motivo ? (
				<div className={cn("flex items-start gap-2 rounded-lg border px-2.5 py-2", tone.surface)}>
					<Info className="mt-0.5 size-3.5 shrink-0" />
					<div className="flex min-w-0 flex-col gap-0.5">
						<p className="text-xs leading-relaxed font-medium">{ciclo.motivo.texto}</p>
						{ciclo.motivo.detalheMeta ? (
							<p className="text-[0.7rem] leading-relaxed opacity-85">Meta: “{ciclo.motivo.detalheMeta}”</p>
						) : null}
						{ciclo.motivo.codigo || ciclo.motivo.data ? (
							<p className="text-[0.65rem] opacity-75">
								{[ciclo.motivo.codigo, ciclo.motivo.data ? formatDateAsLocale(ciclo.motivo.data, true) : null].filter(Boolean).join(" · ")}
							</p>
						) : null}
					</div>
				</div>
			) : null}

			<div className="flex w-full flex-wrap items-center justify-between gap-2 pt-0.5">
				<div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
					<CalendarPlus className="size-3.5 shrink-0" />
					<span>{formatDateAsLocale(template.dataInsercao, true)}</span>
				</div>

				<div className="flex w-full flex-wrap items-center justify-end gap-1 sm:w-auto">
					{isApprovedInSync && primaryAction && actionLabel ? (
						<LoadingButton
							size="sm"
							variant="ghost"
							onClick={primaryAction.onClick}
							loading={primaryAction.loading}
							disabled={primaryAction.loading}
							className="h-8 gap-1.5 text-xs font-semibold"
						>
							{renderPrimaryActionIcon(ciclo.acao)}
							{actionLabel}
						</LoadingButton>
					) : null}

					{showInlineCompare ? (
						<Button size="sm" variant="ghost" className="hidden h-8 gap-1.5 text-xs font-semibold sm:inline-flex" onClick={() => setComparing(true)}>
							<GitCompare className="size-3.5" />
							COMPARAR
						</Button>
					) : null}

					{showInlineEdit ? (
						<Button
							variant="ghost"
							className={cn("h-8 gap-1.5 text-xs font-semibold", !isApprovedInSync && primaryAction && "hidden sm:inline-flex")}
							size="sm"
							asChild
						>
							<Link href={editHref}>
								<Pencil className="size-3.5" />
								EDITAR
							</Link>
						</Button>
					) : null}

					{!isApprovedInSync && primaryAction && actionLabel ? (
						<LoadingButton
							size="sm"
							variant={ciclo.precisaAcao ? "default" : "ghost"}
							onClick={primaryAction.onClick}
							loading={primaryAction.loading}
							disabled={primaryAction.loading}
							className="h-8 gap-1.5 text-xs font-semibold"
						>
							{renderPrimaryActionIcon(ciclo.acao)}
							{actionLabel}
						</LoadingButton>
					) : null}

					{showOverflowMenu ? (
						<TemplateMenu
							canEdit={canEdit}
							canPublish={canPublish}
							archived={isArchived}
							hasUnsentChanges={hasApprovedUnsentDiff}
							showTest={canEdit && !isArchived && !isApprovedInSync}
							editHref={editHref}
							duplicateHref={duplicateHref}
							onCompare={() => setComparing(true)}
							onTest={() => setTestingTemplate(true)}
							onSync={wasSent && ciclo.acao !== "ATUALIZAR" ? () => syncMutation({ messageTemplateId: template.id }) : null}
							onArchive={() => archiveMutation({ messageTemplateId: template.id, archived: !isArchived })}
							onDelete={() => {
								setDeleteFromMeta(false);
								setDeleteDialogOpen(true);
							}}
						/>
					) : null}
				</div>
			</div>

			{viewPhoneTelefoneId ? (
				<ViewMessageTemplatePhone
					messageTemplateId={template.id}
					telefoneId={viewPhoneTelefoneId}
					closeMenu={() => setViewPhoneTelefoneId(null)}
					canPublish={canPublish}
					callbacks={callbacks}
				/>
			) : null}
			{testingTemplate ? <TestMessageTemplate template={template} closeModal={() => setTestingTemplate(false)} callbacks={callbacks} /> : null}
			{comparing ? <CompareMessageTemplateVersions messageTemplateId={template.id} closeModal={() => setComparing(false)} /> : null}
			<SubmitMessageTemplateDialog
				open={submitDialogOpen}
				onOpenChange={setSubmitDialogOpen}
				templateLabel={template.nome}
				phoneNumbers={submitPhoneNumbers}
				hasApprovedVersion={ciclo.telefonesAprovados > 0}
				loading={isSubmitting}
				onConfirm={() => submitMutation({ messageTemplateIds: [template.id] })}
			/>
			<Dialog
				open={deleteDialogOpen}
				onOpenChange={(open) => {
					if (!isDeleting) setDeleteDialogOpen(open);
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>Excluir {template.nome}?</DialogTitle>
						<DialogDescription>
							Campanhas que usam este template deixam de disparar. Se a ideia é só tirá-lo da lista, arquive em vez de excluir.
						</DialogDescription>
					</DialogHeader>
					{wasSent ? (
						<label className="flex items-start gap-2 text-sm">
							<Checkbox className="mt-0.5" checked={deleteFromMeta} onCheckedChange={(checked) => setDeleteFromMeta(checked === true)} />
							<span>
								Excluir também na Meta.
								<span className="block text-xs text-muted-foreground">A Meta não deixa reutilizar o nome por 30 dias depois da exclusão.</span>
							</span>
						</label>
					) : null}
					<DialogFooter>
						<Button variant="ghost" onClick={() => setDeleteDialogOpen(false)} disabled={isDeleting}>
							CANCELAR
						</Button>
						<LoadingButton
							variant="destructive"
							loading={isDeleting}
							disabled={isDeleting}
							onClick={() => deleteMutation({ id: template.id, deleteFromMeta: wasSent && deleteFromMeta })}
						>
							EXCLUIR
						</LoadingButton>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}

type TemplateMenuProps = {
	canEdit: boolean;
	canPublish: boolean;
	archived: boolean;
	hasUnsentChanges: boolean;
	showTest: boolean;
	editHref: string;
	duplicateHref: string;
	onCompare: () => void;
	onTest: () => void;
	onSync: (() => void) | null;
	onArchive: () => void;
	onDelete: () => void;
};

function TemplateMenu({
	canEdit,
	canPublish,
	archived,
	hasUnsentChanges,
	showTest,
	editHref,
	duplicateHref,
	onCompare,
	onTest,
	onSync,
	onArchive,
	onDelete,
}: TemplateMenuProps) {
	const router = useRouter();
	return (
		<DropdownMenu>
			<DropdownMenuTrigger
				render={
					<Button size="icon-sm" variant="ghost" className="shrink-0" aria-label="Mais ações">
						<MoreHorizontal className="size-4" />
					</Button>
				}
			/>
			<DropdownMenuContent align="end" className="min-w-52">
				<DropdownMenuGroup>
					{hasUnsentChanges ? (
						<DropdownMenuItem onClick={onCompare}>
							<GitCompare />
							Comparar com a aprovada
						</DropdownMenuItem>
					) : null}
					{canEdit && !archived ? (
						<DropdownMenuItem onClick={() => router.push(editHref)}>
							<Pencil />
							Editar
						</DropdownMenuItem>
					) : null}
					{canEdit ? (
						<DropdownMenuItem onClick={() => router.push(duplicateHref)}>
							<Copy />
							Duplicar
						</DropdownMenuItem>
					) : null}
					{showTest ? (
						<DropdownMenuItem onClick={onTest}>
							<Send />
							Testar
						</DropdownMenuItem>
					) : null}
					{canPublish && onSync ? (
						<DropdownMenuItem onClick={onSync}>
							<RefreshCw />
							Atualizar status da Meta
						</DropdownMenuItem>
					) : null}
				</DropdownMenuGroup>
				{canEdit ? (
					<>
						<DropdownMenuSeparator />
						<DropdownMenuGroup>
							<DropdownMenuItem onClick={onArchive}>
								{archived ? <ArchiveRestore /> : <Archive />}
								{archived ? "Desarquivar" : "Arquivar"}
							</DropdownMenuItem>
							<DropdownMenuItem variant="destructive" onClick={onDelete}>
								<Trash2 />
								Excluir
							</DropdownMenuItem>
						</DropdownMenuGroup>
					</>
				) : null}
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
