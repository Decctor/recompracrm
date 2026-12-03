import { PaymentChargeProviderError } from "@/lib/payment-charges/providers/errors";
import { BRADESCO_TITLE_NOT_FOUND_CODE } from "./contracts";

/** Business refusals arrive as 400/412/422 with a mainframe code; these mean "try again later". */
const TRANSIENT_MESSAGE =
	/indispon|tente novamente|tente mais tarde|DB2|erro generico|subrotina|acesso ao modulo|CBTT9100|CBCA0080|CBCA0116|CBCA0201|CBCA0230/i;
const CODE_PATTERN = /\b(CB[A-Z]{2}\d{4})\b/;

const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

/** Every error envelope the manual documents: codMensagem/mensagem (consulta), causa/mensagem
 * (baixa, alteração), status/errorMessage/errors (registro), listaErros (webhook) and codigo. */
export function readBradescoErrorBody(data: unknown): { code: string | null; message: string | null } {
	if (!data || typeof data !== "object") return { code: null, message: null };
	const body = data as Record<string, unknown>;
	const texts: string[] = [];
	for (const key of ["causa", "mensagem", "errorMessage", "message", "detail", "title"])
		if (typeof body[key] === "string") texts.push(body[key] as string);
	for (const key of ["errors", "listaErros"])
		if (Array.isArray(body[key]))
			for (const item of body[key] as unknown[]) {
				if (typeof item === "string") texts.push(item);
				else if (item && typeof item === "object") {
					const entry = item as Record<string, unknown>;
					const text = [entry.codigoErro, entry.descricaoErro, entry.code, entry.message, entry.mensagem]
						.filter((value) => typeof value === "string")
						.join(" - ");
					if (text) texts.push(text);
				}
			}
	const explicit = [body.codMensagem, body.codigo].find((value) => typeof value === "string" && CODE_PATTERN.test(value)) as string | undefined;
	const joined = normalize(texts.join(" | "));
	const code = explicit?.match(CODE_PATTERN)?.[1] ?? joined.match(CODE_PATTERN)?.[1] ?? null;
	return { code, message: joined ? joined.slice(0, 200) : null };
}

export class BradescoRequestError extends PaymentChargeProviderError {
	constructor(
		public readonly status: number,
		public readonly code: string | null = null,
		public readonly bankMessage: string | null = null,
	) {
		super(
			bankMessage ? `Bradesco recusou a operação (${status}): ${bankMessage}` : `Não foi possível consultar o Bradesco (${status}).`,
			[400, 412, 422].includes(status) && !TRANSIENT_MESSAGE.test(`${code ?? ""} ${bankMessage ?? ""}`),
		);
	}
}
/** The only authoritative "this nosso número does not exist": CBTT0552, which the manual returns
 * under 400 and the OpenAPI under 404. A bare 404 (gateway, wrong path) is never enough. */
export function isBradescoTitleNotFound(error: unknown) {
	return (
		error instanceof BradescoRequestError &&
		(error.code === BRADESCO_TITLE_NOT_FOUND_CODE || /TITULO INEXISTENTE PARA O CONTRATO/i.test(error.bankMessage ?? "")) &&
		[200, 400, 404, 412].includes(error.status)
	);
}
