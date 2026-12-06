import { Button } from "@/components/ui/button";
import { getErrorMessage } from "@/lib/errors";
import { sendSellerOperatorAccess } from "@/lib/mutations/sellers";
import { OPERATOR_ACCESS_PASSWORD_PATTERN } from "@/lib/sellers/operator-access/template";
import { useMutation } from "@tanstack/react-query";
import { KeyRound, Loader2, Send } from "lucide-react";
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
};

function resolveBlockedReason({ saved, draft }: { saved: SavedSeller; draft: SavedSeller }) {
	if ((draft.telefone ?? "") !== (saved.telefone ?? "") || draft.senhaOperador !== saved.senhaOperador || draft.ativo !== saved.ativo) {
		return "Salve as alterações antes de enviar: a mensagem leva o que está salvo.";
	}
	if (!saved.ativo) return "Ative o vendedor para enviar o acesso.";
	if (!saved.telefone?.trim()) return "Cadastre o telefone do vendedor para enviar o acesso.";
	if (!OPERATOR_ACCESS_PASSWORD_PATTERN.test(saved.senhaOperador)) return "Defina uma senha de 5 dígitos para enviar o acesso.";
	return null;
}

/**
 * Envia a senha do operador ao WhatsApp dele, pelo número da RecompraCRM, com a identidade da loja.
 */
export function OperatorAccessBlock({ sellerId, saved, draft }: OperatorAccessBlockProps) {
	const blockedReason = resolveBlockedReason({ saved, draft });
	const { mutate, isPending } = useMutation({
		mutationKey: ["send-seller-operator-access", sellerId],
		mutationFn: sendSellerOperatorAccess,
		onSuccess: (data) => toast.success(data.message),
		onError: (error) => toast.error(getErrorMessage(error)),
	});

	return (
		<div className="flex w-full flex-col gap-3">
			<div className="flex w-fit items-center gap-2 rounded bg-primary/20 px-2 py-1">
				<KeyRound className="h-4 min-h-4 w-4 min-w-4" />
				<h1 className="w-fit text-start font-medium text-xs tracking-tight">ACESSO DO OPERADOR</h1>
			</div>
			<p className="text-xs text-muted-foreground">
				Envia a senha do operador para o WhatsApp cadastrado, com a identidade da loja. Use quando criar ou trocar a senha.
			</p>
			<div className="flex flex-col items-start gap-1.5">
				<Button
					type="button"
					variant="outline"
					size="sm"
					disabled={!!blockedReason || isPending}
					onClick={() => mutate({ sellerId })}
					className="gap-1.5"
				>
					{isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
					ENVIAR SENHA POR WHATSAPP
				</Button>
				{blockedReason ? <span className="text-[0.7rem] text-muted-foreground">{blockedReason}</span> : null}
			</div>
		</div>
	);
}
