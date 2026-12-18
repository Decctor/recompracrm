import FullScreenWrapper from "@/components/Layouts/FullScreenWrapper";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { parseInviteErrorReason, type TInviteErrorReason } from "@/lib/organizations/invite-acceptance";
import Link from "next/link";

type InviteErrorPageProps = {
	searchParams: Promise<{ motivo?: string; message?: string }>;
};

const INVITE_ERROR_COPY: Record<TInviteErrorReason, { titulo: string; descricao: string; orientacao: string; acao: string }> = {
	ACESSO_ATIVO: {
		titulo: "Seu acesso já está ativo",
		descricao: "Este convite já foi usado.",
		orientacao: "Entre com o e-mail que recebeu o convite para acessar a organização.",
		acao: "ENTRAR",
	},
	EXPIRADO: {
		titulo: "Convite expirado",
		descricao: "O prazo deste convite terminou antes de ele ser aceito.",
		orientacao: "Peça ao administrador da organização para enviar um novo convite.",
		acao: "IR PARA O LOGIN",
	},
	INVALIDO: {
		titulo: "Convite inválido",
		descricao: "Não encontramos este convite. O link pode estar incompleto.",
		orientacao: "Se você acredita que isto é um erro, solicite um novo convite ao administrador da organização.",
		acao: "IR PARA O LOGIN",
	},
	FALHA: {
		titulo: "Não foi possível aceitar o convite",
		descricao: "Algo falhou ao criar seu acesso.",
		orientacao: "Tente abrir o link novamente. Se continuar, solicite um novo convite ao administrador da organização.",
		acao: "IR PARA O LOGIN",
	},
};

export default async function InviteErrorPage({ searchParams }: InviteErrorPageProps) {
	const { motivo, message } = await searchParams;
	const reason = parseInviteErrorReason(motivo);
	const copy = reason ? INVITE_ERROR_COPY[reason] : null;
	// `message` é o formato antigo do redirect; fica para links que já estejam em circulação.
	const titulo = copy?.titulo ?? "Convite inválido";
	const descricao = copy?.descricao ?? message ?? "Não foi possível validar este convite.";
	const orientacao = copy?.orientacao ?? INVITE_ERROR_COPY.INVALIDO.orientacao;
	const acao = copy?.acao ?? "IR PARA O LOGIN";
	return (
		<FullScreenWrapper>
			<div className="flex h-full w-full items-center justify-center">
				<Card className="w-full max-w-md border-none lg:border-solid">
					<CardHeader className="text-center">
						<CardTitle>{titulo}</CardTitle>
						<CardDescription>{descricao}</CardDescription>
					</CardHeader>
					<CardContent>
						<p className="w-full text-center font-medium text-foreground/80 text-sm tracking-tight">{orientacao}</p>
					</CardContent>
					<CardFooter className="flex justify-center">
						<Button asChild size="sm">
							<Link href="/auth/signin">{acao}</Link>
						</Button>
					</CardFooter>
				</Card>
			</div>
		</FullScreenWrapper>
	);
}
