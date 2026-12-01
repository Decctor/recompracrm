import { findClientIdByDocument } from "@/lib/clients/document-identity";
import { formatPhoneAsBase } from "@/lib/formatting";
import { isValidCpfCnpj } from "@/lib/validation";
import type { TPoiIdentificationKeyEnum } from "@/schemas/enums";
import type { DBTransaction } from "@/services/drizzle";
import createHttpError from "http-errors";

/**
 * Confere a identidade de um cliente novo cadastrado pelo ponto de interação (autocadastro no
 * totem/celular e lançamento pelo painel) e devolve os campos de contato prontos para gravar.
 *
 * O telefone é obrigatório nos dois modos: é por ele que campanhas, pós-venda e avisos de saldo
 * chegam ao cliente. O que muda com a chave é a unicidade:
 * - TELEFONE: um telefone já cadastrado barra o cadastro, como sempre.
 * - CPF_CNPJ: o documento é obrigatório e é ele que barra. O telefone repetido NÃO barra — a loja
 *   que identifica por CPF faz isso justamente porque família e telefone fixo dividem número.
 */
export async function resolvePoiNewClientIdentity({
	trx,
	organizacaoId,
	chave,
	telefone,
	cpfCnpj,
}: {
	trx: DBTransaction;
	organizacaoId: string;
	chave: TPoiIdentificationKeyEnum;
	telefone: string | null | undefined;
	cpfCnpj: string | null | undefined;
}): Promise<{ telefone: string; telefoneBase: string; cpfCnpj: string | null }> {
	const telefoneBase = formatPhoneAsBase(telefone ?? "");
	if (!telefone || !telefoneBase) throw new createHttpError.BadRequest("Telefone inválido.");

	const documento = cpfCnpj?.trim() || null;
	if (documento && !isValidCpfCnpj(documento)) throw new createHttpError.BadRequest("CPF/CNPJ inválido.");

	if (chave === "CPF_CNPJ") {
		if (!documento) throw new createHttpError.BadRequest("CPF/CNPJ não informado.");
		const existingClientId = await findClientIdByDocument({ trx, organizacaoId, documento });
		if (existingClientId) throw new createHttpError.BadRequest("Um cadastro já existe para este CPF/CNPJ.");
	} else {
		const existingClientForPhone = await trx.query.clients.findFirst({
			where: (fields, { and, eq }) => and(eq(fields.telefoneBase, telefoneBase), eq(fields.organizacaoId, organizacaoId)),
			columns: { id: true },
		});
		if (existingClientForPhone) throw new createHttpError.BadRequest("Um cadastro já existe para este telefone.");
	}

	return { telefone, telefoneBase, cpfCnpj: documento };
}
