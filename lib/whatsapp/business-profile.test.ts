import assert from "node:assert/strict";
import test from "node:test";

import { buildMetaBusinessProfilePayload, mapMetaBusinessProfile, WhatsappBusinessProfileSchema } from "./business-profile";

test("lê o perfil da Meta com padrões para campos ausentes", () => {
	const profile = mapMetaBusinessProfile({
		about: "Atendemos de seg a sáb",
		websites: ["https://loja.com.br", "", "https://a.com", "https://b.com"],
		vertical: "RETAIL",
		profile_picture_url: "https://pps.whatsapp.net/x.jpg",
	});
	assert.equal(profile.sobre, "Atendemos de seg a sáb");
	assert.equal(profile.descricao, "");
	assert.deepEqual(profile.sites, ["https://loja.com.br", "https://a.com"]);
	assert.equal(profile.categoria, "RETAIL");
	assert.equal(profile.fotoUrl, "https://pps.whatsapp.net/x.jpg");
});

test("categoria desconhecida da Meta vira indefinida em vez de quebrar a tela", () => {
	assert.equal(mapMetaBusinessProfile({ vertical: "ALCOHOL" }).categoria, "UNDEFINED");
	assert.equal(mapMetaBusinessProfile(null).categoria, "UNDEFINED");
});

test("o recado vazio e a categoria indefinida não vão para a Meta", () => {
	const payload = buildMetaBusinessProfilePayload({
		sobre: "",
		descricao: "",
		endereco: "Rua A, 1",
		email: "",
		sites: ["https://loja.com.br"],
		categoria: "UNDEFINED",
	});
	assert.equal("about" in payload, false);
	assert.equal("vertical" in payload, false);
	assert.equal(payload.description, "");
	assert.deepEqual(payload.websites, ["https://loja.com.br"]);
	assert.equal(payload.messaging_product, "whatsapp");
});

test("valida limites, e-mail e sites como a Meta", () => {
	const base = { sobre: "Oi", descricao: "", endereco: "", email: "", sites: [], categoria: "OTHER" as const };
	assert.equal(WhatsappBusinessProfileSchema.safeParse(base).success, true);
	assert.equal(WhatsappBusinessProfileSchema.safeParse({ ...base, sobre: "x".repeat(140) }).success, false);
	assert.equal(WhatsappBusinessProfileSchema.safeParse({ ...base, email: "loja@" }).success, false);
	assert.equal(WhatsappBusinessProfileSchema.safeParse({ ...base, sites: ["loja.com.br"] }).success, false);
	assert.equal(WhatsappBusinessProfileSchema.safeParse({ ...base, sites: ["https://a.com", "https://b.com", "https://c.com"] }).success, false);
});
