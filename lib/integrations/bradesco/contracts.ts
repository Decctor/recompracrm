/** Candidate bank layout, isolated here until the official hybrid manual is homologated.
 * Never use conventional-boleto decimal currency formatting for the hybrid API.
 * Production host, negotiation conversion, field names, zero-filled optional layout and
 * response codes must be confirmed with the company's bank manager before enabling production.
 */
export const BRADESCO_HOSTS = {
	SANDBOX: "https://openapisandbox.prebanco.com.br",
	PRODUCAO: null, // TODO(bank): obtain the official mTLS production host; fail closed meanwhile.
} as const;
export const BRADESCO_PATHS = {
	token: "/auth/server-mtls/v2/token",
	register: "/boleto-hibrido/cobranca-registro/v1/gerarBoleto",
	query: "/boleto-hibrido/cobranca-consulta-titulo/v1/consultar",
	cancel: "/boleto/cobranca-baixa/v1/baixar",
	alter: "/boleto-hibrido/cobranca-alteracao/v1/alteraBoletoConsulta",
} as const;
export const digits = (value: string) => value.replace(/\D/g, "");
export function hybridCents(value: number) {
	if (!Number.isFinite(value) || value <= 0 || !Number.isSafeInteger(Math.round(value * 100))) throw new Error("Valor do boleto inválido.");
	return Math.round(value * 100);
}
export function bankPercentage(value: number) {
	if (!Number.isFinite(value) || value < 0 || value > 100) throw new Error("Percentual inválido.");
	return value.toFixed(5);
}
export const bankText = (value: string, length: number) =>
	value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-zA-Z0-9 ]/g, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, length);
export function splitDocument(value: string) {
	const document = digits(value);
	if (document.length === 11) return { raiz: document.slice(0, 9), filial: "0000", digito: document.slice(9) };
	if (document.length === 14) return { raiz: document.slice(0, 8), filial: document.slice(8, 12), digito: document.slice(12) };
	throw new Error("CPF ou CNPJ inválido.");
}
export function bankDate(value: Date) {
	if (!Number.isFinite(value.getTime())) throw new Error("Vencimento inválido.");
	return `${String(value.getUTCDate()).padStart(2, "0")}${String(value.getUTCMonth() + 1).padStart(2, "0")}${value.getUTCFullYear()}`;
}
export function negotiationForQuery(value: string) {
	if (!/^\d{18}$/.test(value)) throw new Error("Negociação inválida.");
	return value.slice(-11); // TODO(bank): confirm the 18 -> 11 digit conversion for this contract.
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
