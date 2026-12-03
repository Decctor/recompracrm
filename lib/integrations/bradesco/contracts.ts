/** Contract of Bradesco's "Cobrança com QR Code" (hybrid boleto) API, from the official manual
 * 1.0.6 (2026-11-06) and the product's OpenAPI files on developers.bradesco.com.br.
 * Hybrid amounts are cents without separators and percentages carry five decimals; never use the
 * conventional-boleto CNAB formatting here. What the manual leaves open is marked TODO(bank).
 */
export const BRADESCO_HOSTS = {
	SANDBOX: "https://openapisandbox.prebanco.com.br",
	PRODUCAO: "https://openapi.bradesco.com.br",
} as const;
export type TBradescoEnvironment = keyof typeof BRADESCO_HOSTS;
const SHARED_PATHS = {
	token: "/auth/server-mtls/v2/token",
	register: "/boleto-hibrido/cobranca-registro/v1/gerarBoleto",
	query: "/boleto-hibrido/cobranca-consulta-titulo/v1/consultar",
	cancel: "/boleto/cobranca-baixa/v1/baixar",
} as const;
/** Alteration and webhook registration live on different paths per environment (manual 1.0.6). */
export const BRADESCO_PATHS = {
	SANDBOX: { ...SHARED_PATHS, alter: "/boleto/cobranca-altera/v1/alterar", webhook: "/boleto/cobranca-webhook/v1/cadastrar" },
	PRODUCAO: { ...SHARED_PATHS, alter: "/boleto-hibrido/cobranca-alteracao/v1/alteraBoletoConsulta", webhook: "/boleto/cobranca-webhook/v1/executar" },
} as const satisfies Record<TBradescoEnvironment, Record<string, string>>;

/** Fixed "codUsuario" values: registration uses APISERVIC, alteration uses OPENAPI. */
export const BRADESCO_REGISTER_USER = "APISERVIC";
export const BRADESCO_ALTER_USER = "OPENAPI";
/** Title species "02" = DM (duplicata mercantil), the manual's own example for retail sales. */
export const BRADESCO_TITLE_SPECIES = "02";
/** Bank's longest accepted webhook URL ("urlEnvio", 100 characters). */
export const BRADESCO_WEBHOOK_URL_MAX_LENGTH = 100;

/** Title status table ("codStatus"). 13 is how the bank first reports a Pix payment too, so only
 * 51 identifies the channel; 61/62 are boleto settlements after the nightly processing. */
export const BRADESCO_PAID_STATUSES = new Set([13, 51, 61, 62]);
export const BRADESCO_PIX_PAID_STATUS = 51;
export const BRADESCO_WRITE_OFF_ON_REQUEST = 57;
export const BRADESCO_LAPSED_STATUS = 53;
/** Still payable or under a bank instruction (protest, negativation, write-off requested). */
export const BRADESCO_OPEN_STATUSES = new Set([
	...Array.from({ length: 12 }, (_, index) => index + 1),
	...Array.from({ length: 22 }, (_, index) => index + 14),
	99,
]);

/** Mainframe message codes ("codMensagem" / "causa"). */
export const BRADESCO_SUCCESS_CODE = "CBTT0000";
export const BRADESCO_TITLE_NOT_FOUND_CODE = "CBTT0552";
export const BRADESCO_WEBHOOK_ALREADY_REGISTERED_CODE = "CBCA0226";

export const digits = (value: string) => value.replace(/\D/g, "");
export function hybridCents(value: number) {
	if (!Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(Math.round(value * 100))) throw new Error("Valor do boleto inválido.");
	return Math.round(value * 100);
}
export function bankPercentage(value: number) {
	if (!Number.isFinite(value) || value < 0 || value >= 100) throw new Error("Percentual inválido.");
	return value.toFixed(5);
}
export const bankText = (value: string, length: number) =>
	value
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^a-zA-Z0-9 ]/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.toUpperCase()
		.slice(0, length);
/** CPF → 9-digit root, branch 0, 2 check digits; CNPJ → 8-digit root, 4-digit branch, 2 check digits. */
export function splitDocument(value: string) {
	const document = digits(value);
	if (document.length === 11) return { raiz: document.slice(0, 9), filial: "0", digito: document.slice(9) };
	if (document.length === 14) return { raiz: document.slice(0, 8), filial: document.slice(8, 12), digito: document.slice(12) };
	throw new Error("CPF ou CNPJ inválido.");
}
function saoPauloDateParts(value: Date) {
	if (!Number.isFinite(value.getTime())) throw new Error("Data inválida.");
	const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(
		value,
	);
	const part = (type: string) => parts.find((item) => item.type === type)!.value;
	return { day: part("day"), month: part("month"), year: part("year") };
}
/** "DD.MM.AAAA", the registration layout. Calendar day in São Paulo. */
export function bankDottedDate(value: Date) {
	const { day, month, year } = saoPauloDateParts(value);
	return `${day}.${month}.${year}`;
}
/** DDMMAAAA as a number, the alteration layout (the mainframe zero-pads it). */
export function bankNumericDate(value: Date) {
	const { day, month, year } = saoPauloDateParts(value);
	return Number(`${day}${month}${year}`);
}
/** Bank dates come as "DD/MM/AAAA", "DD.MM.AAAA" or "DDMMAAAA"; empty and zero mean none. */
export function parseBankDate(value: unknown) {
	const text = typeof value === "number" ? String(value).padStart(8, "0") : typeof value === "string" ? value.trim() : "";
	const match = /^(\d{2})[./]?(\d{2})[./]?(\d{4})$/.exec(text);
	if (!match || match[3] === "0000") return null;
	const date = new Date(`${match[3]}-${match[2]}-${match[1]}T12:00:00.000Z`);
	return Number.isFinite(date.getTime()) && date.getUTCDate() === Number(match[1]) ? date.toISOString() : null;
}
/** The 18-digit negotiation is AAAA + 0000000 + CCCCCCC; query, write-off and alteration take
 * agency + account (11 digits). Anything else is not a negotiation this API can address. */
export function negotiationParts(value: string) {
	if (!/^\d{4}0{7}\d{7}$/.test(value)) throw new Error("Negociação deve seguir o formato agência (4) + 7 zeros + conta (7).");
	return { negociacao: value, contaProduto: Number(`${value.slice(0, 4)}${value.slice(11)}`) };
}
export function productId(carteira: string) {
	const value = Number(digits(carteira));
	if (!Number.isInteger(value) || value < 1 || value > 99) throw new Error("Carteira inválida.");
	return value;
}
export function providerNumber(value: number) {
	if (!Number.isSafeInteger(value) || value < 1 || String(value).length > 11) throw new Error("Nosso número excede 11 dígitos.");
	return String(value);
}
export function isBradescoMaintenance(now = new Date()) {
	const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", hourCycle: "h23" }).format(now));
	return hour < 3;
}
export function certificateWarning(expiresAt: string, now = new Date()) {
	const days = Math.ceil((new Date(expiresAt).getTime() - now.getTime()) / 86_400_000);
	return days <= 30
		? days <= 0
			? "Certificado A1 vencido. Renove para emitir e consultar boletos."
			: `Certificado A1 vence em ${days} dias. Providencie a renovação.`
		: null;
}
export function bradescoPollingDate(dueDate: Date | null, now = new Date()) {
	const nearDue = dueDate !== null && Math.abs(dueDate.getTime() - now.getTime()) <= 2 * 86_400_000;
	return new Date(now.getTime() + (nearDue ? 15 : 60) * 60_000);
}
