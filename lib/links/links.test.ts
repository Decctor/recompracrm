import assert from "node:assert/strict";
import test from "node:test";
import { LinkDestinationSchema } from "@/schemas/links";
import { LINK_CODE_ALPHABET, LINK_CODE_LENGTH, generateLinkCode, normalizeLinkCode } from "./codes";
import { buildLinkTargetUrl, buildPublicLinkUrl } from "./registry";

test("código: 10 caracteres do alfabeto sem ambíguos", () => {
	for (let index = 0; index < 200; index++) {
		const code = generateLinkCode();
		assert.equal(code.length, LINK_CODE_LENGTH);
		for (const character of code) assert.ok(LINK_CODE_ALPHABET.includes(character), `caractere fora do alfabeto: ${character}`);
	}
	for (const ambiguous of ["0", "o", "1", "l", "i"]) assert.ok(!LINK_CODE_ALPHABET.includes(ambiguous));
});

test("código: bytes acima do maior múltiplo do alfabeto são descartados (sem viés)", () => {
	// 31 * 8 = 248: os bytes 248..255 não podem virar caractere.
	let call = 0;
	const code = generateLinkCode(() => {
		call++;
		return call === 1 ? new Uint8Array(20).fill(255) : new Uint8Array(20).fill(0);
	});
	assert.equal(code, LINK_CODE_ALPHABET[0].repeat(LINK_CODE_LENGTH));
});

test("normalização: aceita caixa e espaços de quem digitou, recusa o resto", () => {
	assert.equal(normalizeLinkCode("  AB3XK9MQ2P "), "ab3xk9mq2p");
	assert.equal(normalizeLinkCode("ab3xk9mq2"), null);
	assert.equal(normalizeLinkCode("ab3xk9mq20"), null);
	assert.equal(normalizeLinkCode(null), null);
});

test("perfil do cliente: monta a rota do clube no modo celular, na origem de quem resolve", () => {
	const destino = LinkDestinationSchema.parse({ tipo: "PERFIL_CLIENTE", clienteId: "cli-1" });
	assert.equal(
		buildLinkTargetUrl({ organizacaoId: "org-1", destino, origin: "http://localhost:3005" }),
		"http://localhost:3005/point-of-interaction/org-1/client-profile/cli-1?mode=mobile",
	);
	assert.equal(buildLinkTargetUrl({ organizacaoId: null, destino, origin: "https://x" }), null);
});

test("whatsapp: só telefone brasileiro válido vira wa.me", () => {
	const valid = LinkDestinationSchema.parse({ tipo: "WHATSAPP_CLIENTE", telefone: "(64) 99999-1234" });
	assert.equal(buildLinkTargetUrl({ organizacaoId: null, destino: valid, origin: "https://x" }), "https://wa.me/5564999991234");
	const invalid = LinkDestinationSchema.parse({ tipo: "WHATSAPP_CLIENTE", telefone: "123" });
	assert.equal(buildLinkTargetUrl({ organizacaoId: null, destino: invalid, origin: "https://x" }), null);
});

test("destino desconhecido não passa pelo schema", () => {
	assert.equal(LinkDestinationSchema.safeParse({ tipo: "OUTRO", id: "x" }).success, false);
});

test("URL pública: /redirects?link= na origem, sem barra duplicada", () => {
	assert.equal(
		buildPublicLinkUrl({ codigo: "ab3xk9mq2p", origin: "https://www.recompracrm.com.br/" }),
		"https://www.recompracrm.com.br/redirects?link=ab3xk9mq2p",
	);
});

test("RANKING_VENDEDOR abre a página do vendedor pelo próprio código", () => {
	const destino = LinkDestinationSchema.parse({ tipo: "RANKING_VENDEDOR", competicaoId: "comp-1", vendedorId: "vend-1" });
	assert.equal(
		buildLinkTargetUrl({ organizacaoId: "org-1", destino, origin: "https://recompracrm.com.br", codigo: "AB12CD34" }),
		"https://recompracrm.com.br/seller-ranking/AB12CD34",
	);
	assert.equal(buildLinkTargetUrl({ organizacaoId: "org-1", destino, origin: "https://recompracrm.com.br" }), null);
});
