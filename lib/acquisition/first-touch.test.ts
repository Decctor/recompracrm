import assert from "node:assert/strict";
import test from "node:test";
import { captureAcquisitionTouch, parseAcquisitionTouch, resolveStoredAcquisitionTouch, serializeAcquisitionTouch } from "./first-touch";

const NOW = new Date("2026-12-18T12:00:00.000Z");
const SITE = "https://www.recompracrm.com.br";

function touch(path: string, referrer: string | null = null) {
	const result = captureAcquisitionTouch({ url: `${SITE}${path}`, referrer, now: NOW });
	assert.ok(result);
	return result;
}

test("clique pago: gclid e mídia paga vencem a origem declarada", () => {
	assert.equal(touch("/?gclid=abc").canal, "PAGO_GOOGLE");
	assert.equal(touch("/?gbraid=abc").canal, "PAGO_GOOGLE");
	assert.equal(touch("/?utm_source=google&utm_medium=cpc&utm_campaign=marca").canal, "PAGO_GOOGLE");
	assert.equal(touch("/?utm_source=instagram&utm_medium=paid_social").canal, "PAGO_META");
	assert.equal(touch("/?utm_source=x&utm_medium=cpc&fbclid=1").canal, "PAGO_META");
	assert.equal(touch("/?utm_source=linkedin&utm_medium=cpc").canal, "PAGO_OUTRO");
	assert.equal(touch("/?utm_source=google&utm_medium=cpc&ref=parc1").canal, "PAGO_GOOGLE");
});

test("fbclid sozinho é social: o Meta o põe em todo link que sai do Facebook e do Instagram", () => {
	assert.equal(touch("/?fbclid=IwAR123").canal, "SOCIAL");
	assert.equal(touch("/?fbclid=IwAR123").fbclid, "IwAR123");
});

test("origem declarada: ChatGPT, busca, social e campanha sem domínio conhecido", () => {
	assert.equal(touch("/?utm_source=chatgpt.com").canal, "IA");
	assert.equal(touch("/?utm_source=chatgpt").canal, "IA");
	assert.equal(touch("/?utm_source=google&utm_medium=organic").canal, "BUSCA_ORGANICA");
	assert.equal(touch("/?utm_source=instagram&utm_medium=bio").canal, "SOCIAL");
	assert.equal(touch("/?utm_source=ig").canal, "SOCIAL");
	assert.equal(touch("/?utm_source=newsletter&utm_medium=email&utm_campaign=dez").canal, "CAMPANHA");
	assert.equal(touch("/?ref=parc1").canal, "PARCEIRO");
	assert.equal(touch("/?ref=parc1").parceiro, "PARC1");
});

test("referenciador sem UTM: IA antes de busca, o próprio site e voltas de login não contam", () => {
	assert.equal(touch("/", "https://gemini.google.com/app").canal, "IA");
	assert.equal(touch("/", "https://www.perplexity.ai/search?q=crm").canal, "IA");
	assert.equal(touch("/", "https://www.google.com.br/").canal, "BUSCA_ORGANICA");
	assert.equal(touch("/", "https://www.bing.com/").canal, "BUSCA_ORGANICA");
	assert.equal(touch("/", "https://l.instagram.com/").canal, "SOCIAL");
	assert.equal(touch("/", "https://lm.facebook.com/").canal, "SOCIAL");
	const blog = touch("/", "https://blog.varejo.com.br/post");
	assert.equal(blog.canal, "REFERENCIA");
	assert.equal(blog.referenciador, "blog.varejo.com.br");
	assert.equal(touch("/", "https://www.recompracrm.com.br/pricing").canal, "DIRETO");
	assert.equal(touch("/", "https://app.recompracrm.com.br/").referenciador, null);
	assert.equal(touch("/", "https://accounts.google.com/").canal, "DIRETO");
	assert.equal(touch("/", "https://checkout.stripe.com/c/pay").canal, "DIRETO");
	assert.equal(touch("/", "").canal, "DIRETO");
});

test("o toque guarda a página de entrada sem query e corta valores longos", () => {
	const result = touch(`/features/cashback?utm_campaign=${"x".repeat(500)}&gclid=1`);
	assert.equal(result.paginaEntrada, "/features/cashback");
	assert.equal(result.campanha?.length, 200);
	assert.equal(result.primeiroAcessoEm, NOW.toISOString());
	assert.equal(captureAcquisitionTouch({ url: "não é url", referrer: null, now: NOW }), null);
});

test("primeiro toque vence; só um direto é trocado por um com origem", () => {
	const direct = touch("/");
	const paid = touch("/?gclid=1");
	const social = touch("/", "https://instagram.com/");
	assert.equal(resolveStoredAcquisitionTouch({ stored: null, current: direct }), direct);
	assert.equal(resolveStoredAcquisitionTouch({ stored: direct, current: paid }), paid);
	assert.equal(resolveStoredAcquisitionTouch({ stored: direct, current: touch("/pricing") }), null);
	assert.equal(resolveStoredAcquisitionTouch({ stored: paid, current: social }), null);
	assert.equal(resolveStoredAcquisitionTouch({ stored: paid, current: null }), null);
});

test("cookie: ida e volta, codificado ou não; lixo vira null", () => {
	const paid = touch("/?utm_source=google&utm_medium=cpc&utm_campaign=marca&gclid=1");
	const serialized = serializeAcquisitionTouch(paid);
	assert.deepEqual(parseAcquisitionTouch(serialized), paid);
	assert.deepEqual(parseAcquisitionTouch(decodeURIComponent(serialized)), paid);
	assert.equal(parseAcquisitionTouch(null), null);
	assert.equal(parseAcquisitionTouch("abc"), null);
	assert.equal(parseAcquisitionTouch(encodeURIComponent(JSON.stringify({ canal: "INVENTADO", primeiroAcessoEm: NOW.toISOString() }))), null);
	assert.equal(parseAcquisitionTouch(encodeURIComponent(JSON.stringify({ ...paid, primeiroAcessoEm: "ontem" }))), null);
});
