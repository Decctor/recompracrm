import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isWeakOperatorPassword } from "@/lib/sellers/operator-access/password";
import { addDaysToKey, dayKeyToInstant, instantToDayKey } from "./calendar";

/**
 * Acesso à página do ranking do vendedor (`/seller-ranking/<código>`), a que o botão do WhatsApp
 * abre. O código do link diz QUEM é o vendedor; a senha de operador prova que é ELE quem abre — o
 * link encaminhado não basta. A senha é pedida uma vez por aparelho e vira um cookie assinado.
 *
 * Puro: a chave de assinatura chega de fora (`ranking-access-key.ts`), para os testes rodarem sem
 * ambiente.
 */

/** O link continua abrindo por este tempo depois do fim da competição: dá para conferir o resultado e o prêmio. */
export const SELLER_RANKING_LINK_GRACE_DAYS = 30;
/** Um aparelho liberado fica liberado por até este tempo (ou até o link vencer, o que vier antes). */
export const SELLER_RANKING_ACCESS_MAX_AGE_DAYS = 180;

/**
 * A senha de operador tem 5 dígitos — 100 mil combinações. O que segura a adivinhação é o limite
 * POR LINK (quem tem o link encaminhado pode trocar de IP à vontade): 5 erros por hora fazem uma
 * varredura levar anos. O limite por IP só contém quem testa vários links.
 */
export const SELLER_RANKING_UNLOCK_LINK_WINDOW_MINUTES = 60;
export const SELLER_RANKING_UNLOCK_MAX_FAILURES_PER_LINK = 5;
export const SELLER_RANKING_UNLOCK_IP_WINDOW_MINUTES = 15;
export const SELLER_RANKING_UNLOCK_MAX_FAILURES_PER_IP = 20;

type TCompetitionAvailability = { dataPublicacao: Date | null; dataCancelamento: Date | null; dataFim: Date | null };

/**
 * Até quando o link abre: o fim da competição mais a folga, em dias locais. Competição sem data de
 * fim não vence enquanto estiver no ar. Derivado, como a situação da competição: editar o fim
 * move a validade junto, sem nada gravado no link.
 */
export function resolveSellerRankingLinkAvailableUntil({ dataFim }: Pick<TCompetitionAvailability, "dataFim">): Date | null {
	if (!dataFim) return null;
	return dayKeyToInstant(addDaysToKey(instantToDayKey(dataFim), SELLER_RANKING_LINK_GRACE_DAYS));
}

export function isSellerRankingLinkAvailable({ competition, now }: { competition: TCompetitionAvailability; now: Date }): boolean {
	if (!competition.dataPublicacao || competition.dataCancelamento) return false;
	const availableUntil = resolveSellerRankingLinkAvailableUntil(competition);
	return !availableUntil || now < availableUntil;
}

/** Um cookie por link: quem tem links de duas competições (ou de duas lojas) libera cada um. */
export function sellerRankingAccessCookieName(linkId: string) {
	return `ranking_acesso_${linkId}`;
}

/**
 * Só uma senha forte protege a página (`isWeakOperatorPassword`). O padrão antigo do cadastro era
 * "0000", os convites davam 00001, 00002… e muita loja usa 11111: com elas o link encaminhado abriria
 * na primeira tentativa. Sem senha forte a página fica fechada para todos, inclusive o próprio
 * vendedor, até o gestor gerar uma nova no cadastro.
 */
export function isSellerRankingPasswordUsable(senhaOperador: string) {
	return !isWeakOperatorPassword(senhaOperador);
}

const sha256 = (value: string) => createHash("sha256").update(value).digest();

/** Comparação em tempo constante: compara os hashes, que têm sempre o mesmo tamanho. */
export function isOperatorPasswordMatch({ stored, presented }: { stored: string; presented: string }) {
	return timingSafeEqual(sha256(stored.trim()), sha256(presented.trim()));
}

type TAccessSubject = { linkId: string; vendedorId: string; senhaOperador: string };

function signAccess({ key, linkId, vendedorId, senhaOperador, expiresAtSeconds }: TAccessSubject & { key: Buffer; expiresAtSeconds: number }) {
	// A impressão da senha entra na assinatura (nunca a senha): trocar a senha de operador
	// desliga todos os aparelhos liberados com a antiga — é o "sair de todos" do vendedor.
	const passwordFingerprint = sha256(`seller-ranking-password:v1:${senhaOperador.trim()}`).toString("hex").slice(0, 32);
	return createHmac("sha256", key).update(`seller-ranking-access:v1:${linkId}:${vendedorId}:${passwordFingerprint}:${expiresAtSeconds}`).digest("base64url");
}

export function issueSellerRankingAccessToken({
	key,
	now,
	availableUntil,
	...subject
}: TAccessSubject & { key: Buffer; now: Date; availableUntil: Date | null }) {
	const maximum = now.getTime() + SELLER_RANKING_ACCESS_MAX_AGE_DAYS * 86_400_000;
	const expiresAt = new Date(availableUntil ? Math.min(maximum, availableUntil.getTime()) : maximum);
	const expiresAtSeconds = Math.floor(expiresAt.getTime() / 1000);
	return { token: `${expiresAtSeconds}.${signAccess({ key, expiresAtSeconds, ...subject })}`, expiresAt };
}

export function verifySellerRankingAccessToken({ key, token, now, ...subject }: TAccessSubject & { key: Buffer; token: string | null | undefined; now: Date }) {
	if (!token) return false;
	const [expiresPart, signature, ...rest] = token.split(".");
	if (!expiresPart || !signature || rest.length > 0 || !/^\d+$/.test(expiresPart)) return false;
	const expiresAtSeconds = Number(expiresPart);
	if (expiresAtSeconds * 1000 <= now.getTime()) return false;
	const expected = Buffer.from(signAccess({ key, expiresAtSeconds, ...subject }));
	const actual = Buffer.from(signature);
	return expected.length === actual.length && timingSafeEqual(expected, actual);
}
