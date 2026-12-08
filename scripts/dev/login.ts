/**
 * npm run dev:login -- <email> [--org=<id>] [--next=/dashboard/growth/coupons] [--hours=12]
 *
 * Só para desenvolvimento. Cria uma sessão real para o usuário no banco do `.env` e imprime a URL de
 * `/auth/dev-login`, que grava o cookie no navegador do `next dev` (localhost) e redireciona.
 *
 * A sessão é marcada (`usuarioAgente = "dev-login"`) para ser fácil de achar. Ela nasce com
 * `--hours` de validade, mas a validação de sessão a renova por 30 dias no primeiro uso: apague as
 * sessões `dev-login` ao terminar. `--org` escolhe a organização ativa entre as
 * do usuário; sem ela, vale a primeira associação, como no login normal.
 */
import "dotenv/config";
import { encodeHexLowerCase } from "@oslojs/encoding";
import { sha256 } from "@oslojs/crypto/sha2";
import { generateSessionToken } from "@/lib/authentication/session";
import { connection, db } from "@/services/drizzle";
import { authSessions } from "@/services/drizzle/schema";

export const DEV_LOGIN_USER_AGENT = "dev-login";

function parseArgs(argv: string[]) {
	const options: Record<string, string> = {};
	const positionals: string[] = [];
	for (const arg of argv) {
		const match = /^--([^=]+)=(.*)$/.exec(arg);
		if (match) options[match[1]] = match[2];
		else positionals.push(arg);
	}
	return { options, positionals };
}

export async function createDevLogin({ email, organizationId, next = "/dashboard", hours = 12 }: { email: string; organizationId?: string; next?: string; hours?: number }) {
	const user = await db.query.users.findFirst({ where: (fields, { eq }) => eq(fields.email, email), columns: { id: true, nome: true, email: true } });
	if (!user) throw new Error(`Usuário ${email} não encontrado.`);

	const memberships = await db.query.organizationMembers.findMany({
		where: (fields, { eq }) => eq(fields.usuarioId, user.id),
		columns: { organizacaoId: true },
	});
	const activeOrganizationId = organizationId ?? memberships[0]?.organizacaoId ?? null;
	if (organizationId && !memberships.some((membership) => membership.organizacaoId === organizationId)) {
		throw new Error(`O usuário ${email} não é membro da organização ${organizationId}.`);
	}

	const token = await generateSessionToken();
	const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);
	await db.insert(authSessions).values({
		id: encodeHexLowerCase(sha256(new TextEncoder().encode(token))),
		usuarioId: user.id,
		usuarioAgente: DEV_LOGIN_USER_AGENT,
		usuarioDispositivo: null,
		usuarioEnderecoIp: null,
		usuarioNavegador: null,
		organizacaoAtivaId: activeOrganizationId,
		dataExpiracao: expiresAt,
	});

	const loginUrl = new URL("/auth/dev-login", process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000");
	loginUrl.searchParams.set("token", token);
	loginUrl.searchParams.set("next", next);
	return { user, activeOrganizationId, expiresAt, loginUrl: loginUrl.href };
}

if (require.main === module) {
	const { options, positionals } = parseArgs(process.argv.slice(2));
	const email = positionals[0] ?? process.env.DEV_LOGIN_EMAIL;
	if (!email) {
		console.error("Uso: npm run dev:login -- <email> [--org=<id>] [--next=/caminho] [--hours=12] (ou DEV_LOGIN_EMAIL no .env.local)");
		process.exit(1);
	}
	createDevLogin({ email, organizationId: options.org, next: options.next, hours: options.hours ? Number(options.hours) : undefined })
		.then((login) => {
			console.log(`[dev-login] Sessão de ${login.user.nome} <${login.user.email}> até ${login.expiresAt.toLocaleString("pt-BR")}.`);
			console.log(`[dev-login] Organização ativa: ${login.activeOrganizationId ?? "nenhuma"}`);
			console.log(`[dev-login] Abra no next dev: ${login.loginUrl}`);
		})
		.catch((error) => {
			console.error(error instanceof Error ? error.message : error);
			process.exitCode = 1;
		})
		.finally(() => connection.end());
}
