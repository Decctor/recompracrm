"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import {
	Archive,
	ArchiveRestore,
	ChevronDown,
	Copy,
	Diamond,
	Eye,
	GitCompare,
	Info,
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
	MESSAGE_TEMPLATE_PHONE_STATUS_LABELS,
	MESSAGE_TEMPLATE_PHONE_STATUS_TONES,
	MESSAGE_TEMPLATE_QUALITY_LABELS,
	MessageTemplateLifecycleBadge,
	getMessageTemplateLifecycleActionLabel,
	getMessageTemplateLifecycleDetail,
	getMessageTemplateLifecycleTone,
} from "@/components/MessageTemplates/lifecycle-view";
import { LoadingButton } from "@/components/loading-button";
import { deleteMessageTemplate, setMessageTemplateArchived, submitMessageTemplates, syncMessageTemplates } from "@/lib/mutations/message-templates";
import type { TCommunicationPermissions } from "@/lib/permissions/communication";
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

type TTemplateListItem = TGetMessageTemplatesOutputDefault["messageTemplates"][number];

const BUILDER_PATH = "/dashboard/communication/builder";
const FILTER_ORDER: TMessageTemplateLifecycleFilterEnum[] = ["TODOS", "ACAO", "RASCUNHO", "EM_ANALISE", "COM_PROBLEMA", "APROVADO", "ARQUIVADO"];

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
type TWhatsappConnectionPhones = ReturnType<typeof getWhatsappConnectionPhones>;

/** A mensagem do servidor já nomeia o que falhou; aqui só se escolhe o tom. */
function notifySubmissionResult(response: TSubmitMessageTemplatesOutput) {
	if (response.data.failed > 0) toast.warning(response.message);
	else toast.success(response.message);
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
		<div className="flex h-full w-full flex-col gap-3">
			<div className="flex w-full flex-col gap-3">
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
					<div className="flex w-full flex-col gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
						<div className="flex items-start gap-2">
							<TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
							<p className="text-xs leading-relaxed">
								Nenhum número de WhatsApp conectado. Os templates funcionam por e-mail, mas só vão para a Meta depois que um número for conectado.
							</p>
						</div>
						<Button size="sm" variant="secondary" asChild>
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
				<div className="flex w-full flex-wrap items-center gap-1.5">
					{FILTER_ORDER.map((filter) => {
						const count = counts?.[filter];
						if (filter === "ARQUIVADO" && !count && activeFilter !== "ARQUIVADO") return null;
						const active = activeFilter === filter;
						const highlight = filter === "ACAO" && !!count;
						return (
							<button
								key={filter}
								type="button"
								onClick={() => {
									updateParams({ lifecycleFilter: filter, page: 1 });
									setSelectedIds([]);
								}}
								className={cn(
									"flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
									active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-accent",
									!active && highlight && "border-amber-500/60",
								)}
							>
								{MESSAGE_TEMPLATE_LIFECYCLE_FILTER_LABELS[filter]}
								{typeof count === "number" ? (
									<span
										className={cn(
											"rounded-full px-1.5 text-[0.65rem] font-bold",
											active ? "bg-primary-foreground/20" : highlight ? "bg-amber-500 text-white" : "bg-muted",
										)}
									>
										{count}
									</span>
								) : null}
							</button>
						);
					})}
				</div>
			</div>
			{selectableTemplates.length > 0 ? (
				<div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2">
					<label className="flex items-center gap-2 text-xs font-medium">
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
			{isLoading ? <p className="w-full flex items-center justify-center animate-pulse">Carregando templates...</p> : null}
			{isError ? <ErrorComponent msg={getErrorMessage(error)} /> : null}
			{isSuccess ? (
				<div className="w-full flex flex-col gap-1.5">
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
						<p className="w-full flex items-center justify-center py-6 text-sm text-muted-foreground">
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

type TemplateCardProps = {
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

function TemplateCard({ template, whatsappConnectionPhones, permissions, selectable, selected, onSelectedChange, callbacks }: TemplateCardProps) {
	const router = useRouter();
	const { ciclo } = template;
	const [testingTemplate, setTestingTemplate] = useState(false);
	const [viewPhoneTelefoneId, setViewPhoneTelefoneId] = useState<string | null>(null);
	const [showPhones, setShowPhones] = useState(false);
	const [showPreview, setShowPreview] = useState(false);
	const [comparing, setComparing] = useState(false);
	const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
	const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
	const [deleteFromMeta, setDeleteFromMeta] = useState(false);

	// Templates gerais (sem organização) só são lidos.
	const ownTemplate = !!template.organizacaoId;
	const canEdit = ownTemplate && permissions.editar;
	const canPublish = ownTemplate && permissions.publicar;
	const tone = getMessageTemplateLifecycleTone(ciclo);
	const detail = getMessageTemplateLifecycleDetail(ciclo);
	const actionLabel = getMessageTemplateLifecycleActionLabel(ciclo);
	const phoneNumberById = useMemo(
		() => new Map(whatsappConnectionPhones.map((phone) => [phone.phoneId, phone.phoneNumber])),
		[whatsappConnectionPhones],
	);
	const submitPhoneNumbers = ciclo.telefones
		.filter((phone) => phone.paraEnviar)
		.map((phone) => phoneNumberById.get(phone.telefoneId) ?? phone.telefoneId);
	const wasSent = ciclo.telefones.some((phone) => phone.status !== "NAO_ENVIADO" && phone.status !== "RASCUNHO");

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

	return (
		<div className={cn("bg-card border-border flex w-full flex-col gap-2.5 rounded-xl border border-l-4 px-3 py-3 shadow-2xs", tone.border)}>
			<div className="flex w-full items-start justify-between gap-2">
				<div className="flex min-w-0 items-start gap-2">
					{selectable ? <Checkbox className="mt-0.5" checked={selected} onCheckedChange={(checked) => onSelectedChange(checked === true)} /> : null}
					<div className="flex min-w-0 flex-col gap-1">
						<div className="flex flex-wrap items-center gap-2">
							<p className="truncate font-mono text-sm font-bold tracking-tight">{template.nome}</p>
							<MessageTemplateLifecycleBadge ciclo={ciclo} />
							{ciclo.alteracoesNaoEnviadas && ciclo.estado !== "RASCUNHO" ? (
								<span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[0.65rem] font-bold text-amber-800 dark:text-amber-300">
									ALTERAÇÕES NÃO ENVIADAS
								</span>
							) : null}
						</div>
						<div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
							<span className="flex items-center gap-1">
								<Diamond className="size-3.5" />
								{template.categoria}
							</span>
							<span>criado em {formatDateAsLocale(template.dataInsercao)}</span>
						</div>
					</div>
				</div>
				<TemplateMenu
					canEdit={canEdit}
					canPublish={canPublish}
					archived={ciclo.estado === "ARQUIVADO"}
					hasUnsentChanges={ciclo.alteracoesNaoEnviadas && ciclo.telefonesAprovados > 0}
					showPreview={showPreview}
					onTogglePreview={() => setShowPreview((value) => !value)}
					editHref={editHref}
					duplicateHref={duplicateHref}
					onCompare={() => setComparing(true)}
					onTest={() => setTestingTemplate(true)}
					onSync={wasSent ? () => syncMutation({ messageTemplateId: template.id }) : null}
					onArchive={() => archiveMutation({ messageTemplateId: template.id, archived: ciclo.estado !== "ARQUIVADO" })}
					onDelete={() => {
						setDeleteFromMeta(false);
						setDeleteDialogOpen(true);
					}}
				/>
			</div>

			<div className="flex flex-col gap-0.5">
				<p className="text-sm">{detail.principal}</p>
				{detail.apoio ? <p className="text-xs text-muted-foreground">{detail.apoio}</p> : null}
			</div>

			{ciclo.motivo ? (
				<div className="flex flex-col gap-1 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2">
					<div className="flex items-start gap-2">
						<Info className="mt-0.5 size-3.5 shrink-0 text-red-600" />
						<p className="text-xs leading-relaxed">{ciclo.motivo.texto}</p>
					</div>
					{ciclo.motivo.detalheMeta ? (
						<p className="pl-5.5 text-[0.7rem] leading-relaxed text-muted-foreground">Meta: “{ciclo.motivo.detalheMeta}”</p>
					) : null}
					{ciclo.motivo.codigo || ciclo.motivo.data ? (
						<p className="pl-5.5 text-[0.65rem] text-muted-foreground">
							{[ciclo.motivo.codigo, ciclo.motivo.data ? formatDateAsLocale(ciclo.motivo.data, true) : null].filter(Boolean).join(" · ")}
						</p>
					) : null}
				</div>
			) : null}

			{template.alerta ? (
				<div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2">
					<TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
					<p className="whitespace-pre-line text-xs leading-relaxed">{template.alerta}</p>
				</div>
			) : null}

			{showPreview ? (
				<div className="max-w-[380px] rounded-lg border border-border/60 p-2">
					<TemplatePreview content={template.conteudo} />
				</div>
			) : null}

			<div className="flex w-full flex-wrap items-center justify-between gap-2">
				{ciclo.telefonesConectados > 0 ? (
					<button
						type="button"
						onClick={() => setShowPhones((value) => !value)}
						className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-xs text-muted-foreground hover:text-foreground"
						aria-expanded={showPhones}
					>
						<Phone className="size-3.5" />
						{ciclo.telefonesAprovados}/{ciclo.telefonesConectados} número{ciclo.telefonesConectados === 1 ? "" : "s"} aprovado
						{ciclo.telefonesAprovados === 1 ? "" : "s"}
						<ChevronDown className={cn("size-3.5 transition-transform", showPhones && "rotate-180")} />
					</button>
				) : (
					<span />
				)}
				{primaryAction && actionLabel ? (
					<LoadingButton
						size="sm"
						variant={ciclo.precisaAcao ? "default" : "secondary"}
						onClick={primaryAction.onClick}
						loading={primaryAction.loading}
						disabled={primaryAction.loading}
						className="flex items-center gap-1.5"
					>
						{actionLabel}
					</LoadingButton>
				) : null}
			</div>

			{showPhones ? (
				<div className="flex flex-col divide-y divide-border/60 rounded-lg border border-border/60">
					{ciclo.telefones.map((phone) => {
						const quality = phone.qualidade ? MESSAGE_TEMPLATE_QUALITY_LABELS[phone.qualidade] : null;
						return (
							<div key={phone.telefoneId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
								<div className="flex min-w-0 flex-col gap-0.5">
									<p className="text-xs font-medium">{phoneNumberById.get(phone.telefoneId) ?? phone.telefoneId}</p>
									<p className="text-[0.65rem] text-muted-foreground">
										{[
											quality,
											phone.alteracoesNaoEnviadas ? "alterações não enviadas" : null,
											phone.dataEnvio ? `enviado em ${formatDateAsLocale(phone.dataEnvio, true)}` : null,
										]
											.filter(Boolean)
											.join(" · ") || "—"}
									</p>
									{phone.motivo ? <p className="text-[0.65rem] text-red-700 dark:text-red-300">{phone.motivo.texto}</p> : null}
								</div>
								<div className="flex items-center gap-1.5">
									<span className={cn("rounded-full px-2 py-0.5 text-[0.6rem] font-bold", MESSAGE_TEMPLATE_PHONE_STATUS_TONES[phone.status])}>
										{MESSAGE_TEMPLATE_PHONE_STATUS_LABELS[phone.status]}
									</span>
									{phone.status !== "NAO_ENVIADO" ? (
										<Button size="sm" variant="ghost" onClick={() => setViewPhoneTelefoneId(phone.telefoneId)}>
											DETALHES
										</Button>
									) : null}
								</div>
							</div>
						);
					})}
				</div>
			) : null}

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
	showPreview: boolean;
	onTogglePreview: () => void;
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
	showPreview,
	onTogglePreview,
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
					<Button size="icon" variant="ghost" className="size-8 shrink-0" aria-label="Mais ações">
						<MoreHorizontal className="size-4" />
					</Button>
				}
			/>
			<DropdownMenuContent align="end" className="min-w-56">
				<DropdownMenuGroup>
					<DropdownMenuItem onClick={onTogglePreview}>
						<Eye />
						{showPreview ? "Ocultar prévia" : "Ver prévia"}
					</DropdownMenuItem>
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
					{canEdit && !archived ? (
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
