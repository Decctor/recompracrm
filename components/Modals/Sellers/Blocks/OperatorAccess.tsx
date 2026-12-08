import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import { regenerateSellerOperatorPassword, sendSellerOperatorAccess } from "@/lib/mutations/sellers";
import { OPERATOR_PASSWORD_WEAKNESS_MESSAGES, resolveOperatorPasswordWeakness } from "@/lib/sellers/operator-access/password";
import { OPERATOR_ACCESS_PASSWORD_PATTERN } from "@/lib/sellers/operator-access/template";
import { useMutation } from "@tanstack/react-query";
import { KeyRound, Loader2, RefreshCw, Send, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

type SavedSeller = {
	ativo: boolean;
	telefone?: string | null;
	senhaOperador: string;
};

type OperatorAccessBlockProps = {
	sellerId: string;
	/** O cadastro como está no banco — é ele que a mensagem leva. */
	saved: SavedSeller;
	/** O formulário, para avisar quando há alteração de telefone ou senha ainda não salva. */
	draft: SavedSeller;
	/** A senha mudou no banco: o modal recarrega o cadastro (e a lista, o aviso de senha fraca). */
	onPasswordRegenerated: () => void;
};

function hasUnsavedChanges({ saved, draft }: { saved: SavedSeller; draft: SavedSeller }) {
	return (draft.telefone ?? "") !== (saved.telefone ?? "") || draft.senhaOperador !== saved.senhaOperador || draft.ativo !== saved.ativo;
}

function resolveSendBlockedReason({ saved, draft }: { saved: SavedSeller; draft: SavedSeller }) {
	if (hasUnsavedChanges({ saved, draft })) return "Salve as alterações antes de enviar: a mensagem leva o que está salvo.";
	if (!saved.ativo) return "Ative o vendedor para enviar o acesso.";
	if (!saved.telefone?.trim()) return "Cadastre o telefone do vendedor para enviar o acesso.";
	if (!OPERATOR_ACCESS_PASSWORD_PATTERN.test(saved.senhaOperador)) return "Defina uma senha de 5 dígitos para enviar o acesso.";
	return null;
}

function resolveRegenerateBlockedReason({ saved, draft }: { saved: SavedSeller; draft: SavedSeller }) {
	// O cadastro recarrega depois da troca: o que estivesse só no formulário se perderia.
	if (hasUnsavedChanges({ saved, draft })) return "Salve as alterações antes de gerar uma nova senha.";
	if (!saved.ativo) return "Ative o vendedor para gerar uma nova senha.";
	return null;
}

/**
 * Envia a senha do operador ao WhatsApp dele, pelo número da RecompraCRM, com a identidade da loja.
 * Também troca a senha por uma sorteada — sob demanda, porque é o que o operador digita no caixa.
 */
export function OperatorAccessBlock({ sellerId, saved, draft, onPasswordRegenerated }: OperatorAccessBlockProps) {
	const [confirmingRegenerate, setConfirmingRegenerate] = useState(false);
	const sendBlockedReason = resolveSendBlockedReason({ saved, draft });
	const regenerateBlockedReason = resolveRegenerateBlockedReason({ saved, draft });
	const weakness = resolveOperatorPasswordWeakness(saved.senhaOperador);
	const hasPhone = !!saved.telefone?.trim();

	const { mutate: sendAccess, isPending: isSending } = useMutation({
		mutationKey: ["send-seller-operator-access", sellerId],
		mutationFn: sendSellerOperatorAccess,
		onSuccess: (data) => toast.success(data.message),
		onError: (error) => toast.error(getErrorMessage(error)),
	});
	const { mutate: regeneratePassword, isPending: isRegenerating } = useMutation({
		mutationKey: ["regenerate-seller-operator-password", sellerId],
		mutationFn: regenerateSellerOperatorPassword,
		onSuccess: (data) => {
			setConfirmingRegenerate(false);
			if (data.data.envio === "ENVIADA") toast.success(data.message);
			else toast.warning(data.message, { duration: 15_000 });
			onPasswordRegenerated();
		},
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	return (
		<div className="flex w-full flex-col gap-3">
			<div className="flex w-fit items-center gap-2 rounded bg-primary/20 px-2 py-1">
				<KeyRound className="h-4 min-h-4 w-4 min-w-4" />
				<h1 className="w-fit text-start font-medium text-xs tracking-tight">ACESSO DO OPERADOR</h1>
			</div>
			{weakness ? (
				<div className="flex items-start gap-2 rounded-md bg-amber-500/15 px-2.5 py-2 text-amber-700 dark:text-amber-400">
					<TriangleAlert className="mt-0.5 h-3.5 min-h-3.5 w-3.5 min-w-3.5" />
					<p className="text-xs">
						{OPERATOR_PASSWORD_WEAKNESS_MESSAGES[weakness]} Outra pessoa consegue adivinhá-la, e ela não abre o ranking das competições. Gere uma nova.
					</p>
				</div>
			) : null}
			<p className="text-xs text-muted-foreground">
				Envia a senha do operador para o WhatsApp cadastrado, com a identidade da loja. Use quando criar ou trocar a senha.
			</p>
			<div className="flex flex-col items-start gap-1.5">
				<div className="flex flex-wrap items-center gap-2">
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={!!sendBlockedReason || isSending || isRegenerating}
						onClick={() => sendAccess({ sellerId })}
						className="gap-1.5"
					>
						{isSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
						ENVIAR SENHA POR WHATSAPP
					</Button>
					{confirmingRegenerate ? null : (
						<Button
							type="button"
							variant={weakness ? "default" : "outline"}
							size="sm"
							disabled={!!regenerateBlockedReason || isSending || isRegenerating}
							onClick={() => setConfirmingRegenerate(true)}
							className="gap-1.5"
						>
							<RefreshCw className="h-3.5 w-3.5" />
							{hasPhone ? "GERAR NOVA SENHA E ENVIAR" : "GERAR NOVA SENHA"}
						</Button>
					)}
				</div>
				{sendBlockedReason ? <span className="text-[0.7rem] text-muted-foreground">{sendBlockedReason}</span> : null}
				{regenerateBlockedReason && !sendBlockedReason ? <span className="text-[0.7rem] text-muted-foreground">{regenerateBlockedReason}</span> : null}
				{confirmingRegenerate ? (
					<div className="flex w-full flex-col gap-2 rounded-md border border-border px-2.5 py-2">
						<p className="text-xs">
							A senha atual para de funcionar na hora: no caixa, no ponto de interação e no ranking.{" "}
							{hasPhone ? "A nova vai para o WhatsApp do vendedor." : "O vendedor não tem telefone: repasse a nova senha a ele."}
						</p>
						<div className="flex flex-wrap items-center gap-2">
							<Button type="button" size="sm" disabled={isRegenerating} onClick={() => regeneratePassword({ sellerId })} className="gap-1.5">
								{isRegenerating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
								CONFIRMAR TROCA
							</Button>
							<Button type="button" variant="ghost" size="sm" disabled={isRegenerating} onClick={() => setConfirmingRegenerate(false)}>
								CANCELAR
							</Button>
						</div>
					</div>
				) : null}
			</div>
		</div>
	);
}
