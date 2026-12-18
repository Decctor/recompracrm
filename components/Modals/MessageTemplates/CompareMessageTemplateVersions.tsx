"use client";

import TemplatePreview from "@/components/MessageTemplates/TemplatePreview";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import { getErrorMessage } from "@/lib/errors";
import { hasUnsentMessageTemplateChanges } from "@/lib/message-templates/lifecycle";
import { useMessageTemplateById } from "@/lib/queries/message-templates";

type CompareMessageTemplateVersionsProps = {
	messageTemplateId: string;
	closeModal: () => void;
};

/**
 * Lado a lado: o que foi enviado à Meta (a versão que os disparos usam) e o que está salvo aqui.
 * Usa o primeiro número conectado com alterações; a lista não carrega o conteúdo enviado, o `byId` sim.
 */
export function CompareMessageTemplateVersions({ messageTemplateId, closeModal }: CompareMessageTemplateVersionsProps) {
	const { data: template, isLoading, isError, error } = useMessageTemplateById({ id: messageTemplateId });
	const changedPhoneId = template?.ciclo.telefones.find((phone) => phone.alteracoesNaoEnviadas)?.telefoneId ?? null;
	const sentEntry = template && changedPhoneId ? template.metadados.porNumeroTelefone[changedPhoneId] : null;
	const categoryChanged = !!sentEntry?.categoriaEnviada && !!template && sentEntry.categoriaEnviada !== template.categoria;
	const stillDifferent = !!template && hasUnsentMessageTemplateChanges({ template, entry: sentEntry });

	return (
		<ResponsiveMenu
			mode="read-only"
			menuTitle="COMPARAR VERSÕES"
			menuDescription="À esquerda, o que está na Meta e sai nos disparos. À direita, o que está salvo aqui e ainda não foi enviado."
			menuCancelButtonText="FECHAR"
			stateIsLoading={isLoading}
			stateError={isError ? getErrorMessage(error) : null}
			closeMenu={closeModal}
			dialogVariant="lg"
			drawerVariant="lg"
		>
			{template && sentEntry?.conteudoEnviado && stillDifferent ? (
				<div className="flex flex-col gap-3">
					{categoryChanged ? (
						<p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs">
							Categoria: <strong>{sentEntry.categoriaEnviada}</strong> na Meta → <strong>{template.categoria}</strong> aqui.
						</p>
					) : null}
					<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
						<div className="flex min-w-0 flex-col gap-2">
							<span className="text-[0.65rem] font-bold tracking-wider text-muted-foreground">NA META (EM USO)</span>
							<TemplatePreview content={sentEntry.conteudoEnviado} compact />
						</div>
						<div className="flex min-w-0 flex-col gap-2">
							<span className="text-[0.65rem] font-bold tracking-wider text-muted-foreground">SALVO AQUI (NÃO ENVIADO)</span>
							<TemplatePreview content={template.conteudo} compact />
						</div>
					</div>
				</div>
			) : (
				<p className="text-sm text-muted-foreground">Não há alterações pendentes: o template salvo é o mesmo que está na Meta.</p>
			)}
		</ResponsiveMenu>
	);
}
