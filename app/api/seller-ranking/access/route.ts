import { getRequestClientInfo } from "@/lib/access/events";
import { appApiHandler } from "@/lib/app-api";
import { isOperatorPasswordMatch, issueSellerRankingAccessToken, sellerRankingAccessCookieName } from "@/lib/seller-competitions/ranking-access";
import { assertSellerRankingUnlockAllowed, recordSellerRankingUnlockFailure } from "@/lib/seller-competitions/ranking-access-attempts";
import { getSellerRankingAccessKey } from "@/lib/seller-competitions/ranking-access-key";
import { loadSellerRankingAccessContext } from "@/lib/seller-competitions/seller-link";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const CreateSellerRankingAccessInputSchema = z.object({
	code: z
		.string({ required_error: "Código do link não informado.", invalid_type_error: "Tipo inválido para o código do link." })
		.trim()
		.min(1, "Código do link não informado.")
		.max(32, "Código do link inválido."),
	password: z
		.string({ required_error: "Senha não informada.", invalid_type_error: "Tipo inválido para a senha." })
		.trim()
		.min(1, "Digite sua senha de operador.")
		.max(32, "Senha inválida."),
});
export type TCreateSellerRankingAccessInput = z.infer<typeof CreateSellerRankingAccessInputSchema>;

/**
 * Libera a página do ranking neste aparelho: confere a senha de operador do vendedor dono do link e
 * emite o token do cookie. Rota pública por natureza (quem abre não tem sessão) — protegida pelo
 * código do link, pela senha e pelo limite de tentativas por link.
 */
async function createSellerRankingAccess({
	input,
	enderecoIp,
	userAgent,
}: {
	input: TCreateSellerRankingAccessInput;
	enderecoIp: string | null;
	userAgent: string | null;
}) {
	const now = new Date();
	const context = await loadSellerRankingAccessContext({ code: input.code, now });
	if (!context.ok) throw new createHttpError.NotFound(context.message);

	const { remainingAttempts } = await assertSellerRankingUnlockAllowed({ linkId: context.link.linkId, enderecoIp });
	if (!isOperatorPasswordMatch({ stored: context.seller.senhaOperador, presented: input.password })) {
		await recordSellerRankingUnlockFailure({ organizacaoId: context.link.organizacaoId, linkId: context.link.linkId, enderecoIp, userAgent });
		const left = remainingAttempts - 1;
		throw new createHttpError.Unauthorized(
			left > 0
				? `Senha incorreta. ${left === 1 ? "Resta 1 tentativa" : `Restam ${left} tentativas`} antes de uma pausa de uma hora.`
				: "Senha incorreta. Por segurança, tente de novo daqui a uma hora.",
		);
	}

	const access = issueSellerRankingAccessToken({
		key: getSellerRankingAccessKey(),
		linkId: context.link.linkId,
		vendedorId: context.seller.id,
		senhaOperador: context.seller.senhaOperador,
		now,
		availableUntil: context.availableUntil,
	});
	return {
		data: { expiresAt: access.expiresAt },
		message: "Acesso liberado neste aparelho.",
		cookie: { name: sellerRankingAccessCookieName(context.link.linkId), value: access.token, expiresAt: access.expiresAt },
	};
}

async function createSellerRankingAccessRoute(request: NextRequest) {
	const { enderecoIp, userAgent } = getRequestClientInfo(request);
	const input = CreateSellerRankingAccessInputSchema.parse(await request.json());
	const { cookie, ...result } = await createSellerRankingAccess({ input, enderecoIp, userAgent });

	const response = NextResponse.json(result);
	// O token nunca volta no corpo: só no cookie httpOnly, restrito às páginas do ranking.
	response.cookies.set(cookie.name, cookie.value, {
		httpOnly: true,
		secure: process.env.NODE_ENV === "production",
		sameSite: "lax",
		path: "/seller-ranking",
		expires: cookie.expiresAt,
	});
	return response;
}
export type TCreateSellerRankingAccessOutput = Omit<Awaited<ReturnType<typeof createSellerRankingAccess>>, "cookie">;

export const POST = appApiHandler({ POST: createSellerRankingAccessRoute });
