import type { TLinkContext } from "@/schemas/links";
import { buildPublicLinkUrl } from "./registry";
import { getOrCreateLink } from "./service";

/**
 * O link do clube de um cliente: sempre o mesmo código para o mesmo cliente (chave de reuso =
 * id do cliente), seja ele gerado pelo QR do totem, pelo celular ou por uma mensagem.
 */
export async function getClientClubLink({
	organizacaoId,
	clienteId,
	origem,
	origin,
}: {
	organizacaoId: string;
	clienteId: string;
	origem: TLinkContext["origem"];
	origin: string;
}) {
	const link = await getOrCreateLink({
		organizacaoId,
		destino: { tipo: "PERFIL_CLIENTE", clienteId },
		chaveReuso: clienteId,
		contexto: { origem },
	});
	return { codigo: link.codigo, url: buildPublicLinkUrl({ codigo: link.codigo, origin }) };
}
