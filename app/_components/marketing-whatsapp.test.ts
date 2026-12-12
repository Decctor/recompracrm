import assert from "node:assert/strict";
import test from "node:test";
import { getMarketingWhatsAppHref } from "./marketing-whatsapp";

function messageFor(path: string) {
	const link = new URL(getMarketingWhatsAppHref(path));
	assert.equal(link.origin, "https://wa.me");
	return link.searchParams.get("text") ?? "";
}

test("a mensagem corresponde ao assunto da página", () => {
	assert.match(messageFor("/pricing"), /planos/);
	assert.match(messageFor("/erp/estoque"), /estoque/);
	assert.match(messageFor("/tools/cashback-calculator"), /calculadora de cashback/);
	assert.match(messageFor("/help"), /suporte/);
});

test("páginas da mesma seção levam a origem exata sem buscas, parâmetros ou fragmentos", () => {
	const message = messageFor("/integrations/bling/?utm_source=campanha&q=privado#cta");
	assert.equal(message, messageFor("/integrations/bling"));
	assert.match(message, /integração/);
	assert.ok(message.endsWith("https://www.recompracrm.com.br/integrations/bling"));
	assert.notEqual(message, messageFor("/integrations/nuvem-shop"));
});

test("uma nova página de marketing já leva a origem mesmo sem texto específico", () => {
	assert.ok(messageFor("/novidade").endsWith("https://www.recompracrm.com.br/novidade"));
});
