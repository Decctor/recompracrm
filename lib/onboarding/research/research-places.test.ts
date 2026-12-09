import assert from "node:assert/strict";
import test from "node:test";
import {
	brazilianPhone,
	classifyPublicLink,
	displayName,
	formatOpeningHours,
	instagramHandleFromTitle,
	isBrazilianMobile,
	parseAnyApiMapsSearch,
	parseMapsPlace,
	parseMapsSearch,
	parseOpeningHours,
	selectPlace,
	type TPlace,
} from "./research-places";

const place = (overrides: Partial<TPlace>): TPlace => ({
	placeId: "ChIJplace0000",
	nome: "Loja",
	categorias: ["Loja de Roupa"],
	endereco: "R. Vinte, 911 - Centro, Ituiutaba - MG, 38300-074",
	telefone: null,
	site: null,
	descricao: null,
	nota: null,
	avaliacoes: null,
	horarios: null,
	latitude: null,
	longitude: null,
	fotoUrl: null,
	fechado: false,
	mapsUrl: "https://www.google.com/maps/place/?q=place_id:ChIJplace0000",
	...overrides,
});

test("Google hours: search object, place array, split shifts, inherited meridiem, closed and 24h", () => {
	const week = parseOpeningHours({
		monday: "9 AM–6:30 PM",
		tuesday: "9 AM–6:30 PM",
		wednesday: "9 AM–6:30 PM",
		thursday: "9 AM–6:30 PM",
		friday: "9 AM–6:30 PM",
		saturday: "9 AM–1 PM",
		sunday: "Closed",
	});
	assert.equal(formatOpeningHours(week!), "Segunda a sexta: 9h às 18h30. Sábado: 9h às 13h. Domingo: fechado.");
	// The place endpoint lists days from today, as an array of single-key objects.
	const place = parseOpeningHours([{ wednesday: "8 AM–6 PM" }, { sunday: "Closed" }, { monday: "8 AM–7 PM" }, { tuesday: "8 AM–7 PM" }]);
	assert.deepEqual(
		place!.map((day) => day.dia),
		["SEGUNDA", "TERCA", "QUARTA", "DOMINGO"],
	);
	assert.equal(formatOpeningHours(place!), "Segunda e terça: 8h às 19h. Quarta: 8h às 18h. Domingo: fechado.");
	assert.deepEqual(parseOpeningHours({ monday: "6–11 PM" })![0].intervalos, [{ abre: "18:00", fecha: "23:00" }]);
	assert.deepEqual(parseOpeningHours({ monday: "11–2 PM" })![0].intervalos, [{ abre: "11:00", fecha: "14:00" }]);
	assert.deepEqual(parseOpeningHours({ monday: "8 AM–12 PM, 2–6 PM" })![0].intervalos, [
		{ abre: "08:00", fecha: "12:00" },
		{ abre: "14:00", fecha: "18:00" },
	]);
	assert.equal(parseOpeningHours({ friday: "Open 24 hours" })![0].vinteQuatroHoras, true);
	// An unknown format drops the whole week rather than publish a wrong hour.
	assert.equal(parseOpeningHours({ monday: "9 AM–6 PM", tuesday: "por agendamento" }), null);
	assert.equal(parseOpeningHours(undefined), null);
});

test("published links: Instagram handle, WhatsApp number, hubs, menus, social and sites", () => {
	assert.deepEqual(classifyPublicLink("https://www.instagram.com/ummaisumhomem?utm_source=ig_web_button_share_sheet&igsh=ZDN"), {
		tipo: "INSTAGRAM",
		usuario: "ummaisumhomem",
		url: "https://www.instagram.com/ummaisumhomem/",
	});
	assert.equal(classifyPublicLink("https://www.instagram.com/invites/contact/?i=1bif76yh9wxra"), null);
	assert.equal(classifyPublicLink("https://www.instagram.com/p/Dfmg62XEkVQ/"), null);
	assert.deepEqual(classifyPublicLink("https://api.whatsapp.com/send?phone=5534996865184"), {
		tipo: "WHATSAPP",
		numero: "5534996865184",
		url: "https://wa.me/5534996865184",
	});
	assert.equal(classifyPublicLink("https://wa.me/5534997791699?text=Ol%C3%A1")?.tipo, "WHATSAPP");
	assert.equal(classifyPublicLink("https://chat.whatsapp.com/IdVgFbUg7ChF0mZXX1zE6w"), null);
	assert.equal(classifyPublicLink("https://beacons.ai/naruanna.store")?.tipo, "AGREGADOR");
	assert.equal(classifyPublicLink("http://app.izfood.com.br/rota_da_pizza")?.tipo, "CARDAPIO");
	assert.equal(classifyPublicLink("https://www.youtube.com/@lojasarcoiris")?.tipo, "REDE_SOCIAL");
	assert.deepEqual(classifyPublicLink("http://lojaseduardo.com.br/"), { tipo: "SITE", url: "https://lojaseduardo.com.br/" });
	assert.equal(classifyPublicLink("https://localhost/x"), null);
});

test("Brazilian phones: E.164 only when unambiguous; mobiles flagged as possible WhatsApp", () => {
	assert.equal(brazilianPhone("(34) 99889-7272"), "5534998897272");
	assert.equal(brazilianPhone("(34) 3262-1699"), "553432621699");
	assert.equal(brazilianPhone("+55 34 99889-7272"), "5534998897272");
	assert.equal(brazilianPhone("99889-7272"), null);
	assert.equal(isBrazilianMobile("5534998897272"), true);
	assert.equal(isBrazilianMobile("553432621699"), false);
});

test("display names drop Google SEO titles and the trailing city", () => {
	assert.equal(displayName("Um + 1 Homem | Loja Masculina Ituiutaba | Alfaiataria | Ternos", "Um + 1 Homem", "Ituiutaba"), "Um + 1 Homem");
	assert.equal(displayName("Naruanna Store | Loja de Roupa Feminina em Ituiutaba", "Naruanna", "Ituiutaba"), "Naruanna Store");
	assert.equal(displayName("Lojas Eduardo - Ituiutaba", "Lojas Eduardo", "Ituiutaba"), "Lojas Eduardo");
	assert.equal(displayName("Zaya Fittness - Ituiutaba - MG", "Zaya", "Ituiutaba"), "Zaya Fittness");
	assert.equal(displayName("MK Pizzaria Ituiutaba", "MK Pizzaria", "Ituiutaba"), "MK Pizzaria");
	assert.equal(displayName("Pizzaria Favorita", "Pizzaria Favorita", "Ituiutaba"), "Pizzaria Favorita");
	assert.equal(instagramHandleFromTitle("@naruanna.store | Atendimento, Acompanhe as novidades | Beacons"), "naruanna.store");
	assert.equal(instagramHandleFromTitle("Lojas Eduardo | Calçados"), null);
});

test("place selection: one exact name in the city is chosen; branches and strangers are not", () => {
	const eduardo = place({ placeId: "ChIJeduardo01", nome: "Lojas Eduardo - Ituiutaba" });
	const other = place({ placeId: "ChIJeduardo02", nome: "Lojas Eduardo - Uberlândia", endereco: "Av. Rondon, 1 - Uberlândia - MG" });
	const closed = place({ placeId: "ChIJeduardo03", nome: "Lojas Eduardo", fechado: true });
	const selection = selectPlace([other, closed, eduardo], "Lojas Eduardo", "Ituiutaba");
	assert.equal(selection.motivo, "UNICO");
	assert.equal(selection.lugar?.placeId, "ChIJeduardo01");

	const branches = selectPlace(
		[place({ placeId: "ChIJdrogaria1", nome: "Drogaria Ideal Centro" }), place({ placeId: "ChIJdrogaria2", nome: "Drogaria Ideal Natal" })],
		"Drogaria Ideal",
		"Ituiutaba",
	);
	assert.equal(branches.motivo, "AMBIGUO");
	assert.equal(branches.lugar, null);
	assert.equal(branches.candidatos.length, 2);

	assert.equal(selectPlace([place({ nome: "Pizzaria Favorita" })], "Rota da Pizza", "Ituiutaba").motivo, "NENHUM");

	// Sharing only a trade word is not a candidate (what Maps returned for Farteza in Ituiutaba).
	const espetinhos = place({ placeId: "ChIJespeto001", nome: "IP Alimentos e Espetinhos" });
	assert.equal(selectPlace([espetinhos], "Farteza Alimentos", "Ituiutaba").motivo, "NENHUM");
	// A name made only of trade words still matches on them.
	const casa = place({ placeId: "ChIJcasa00001", nome: "Casa & Construção" });
	assert.equal(selectPlace([casa], "Casa e Construção", "Ituiutaba").lugar?.placeId, "ChIJcasa00001");
});

test("place selection: the phone the store gave settles branches and odd Google titles", () => {
	const centro = place({ placeId: "ChIJdrogaria1", nome: "Drogaria Ideal Centro", telefone: "(34) 3268-2829" });
	const natal = place({ placeId: "ChIJdrogaria2", nome: "Drogaria Ideal Natal", telefone: "(34) 3261-0000" });
	const byPhone = selectPlace([natal, centro], "Drogaria Ideal", "Ituiutaba", { telefone: "34 32682829" });
	assert.equal(byPhone.motivo, "UNICO");
	assert.equal(byPhone.lugar?.placeId, "ChIJdrogaria1");
	assert.equal(byPhone.candidatos[0].placeId, "ChIJdrogaria1");

	// The Google title shares no word with the typed name, but the number is the store's.
	const seo = place({ placeId: "ChIJseo000001", nome: "Pães e Doces Centro | Padaria em Ituiutaba", telefone: "+55 34 99912-0251" });
	assert.equal(selectPlace([seo], "Farteza", "Ituiutaba", { telefone: "(34) 99912-0251" }).lugar?.placeId, "ChIJseo000001");

	// Same number in another city is not the store (a chain's central line).
	const elsewhere = place({ placeId: "ChIJelse00001", nome: "Farteza", telefone: "(34) 99912-0251", endereco: "R. Um, 1 - Centro, Uberlândia - MG, 38400-000" });
	assert.equal(selectPlace([elsewhere], "Farteza", "Ituiutaba", { telefone: "(34) 99912-0251" }).motivo, "NENHUM");
});

test("place selection: namesakes in other states never count as the store", () => {
	// What Google returned for "Farteza Alimentos" around Ituiutaba: wholesalers in Ceará and Santa Catarina.
	const fortaleza = place({ placeId: "ChIJfartura01", nome: "Distribuidora de Alimentos Fartura SA", endereco: "R. Adelaíde Paulino, 100 - Paupina, Fortaleza - CE, 60873-830" });
	const sc = place({ placeId: "ChIJfartura02", nome: "Fartura foods", endereco: "R. Manoel João Delfino, São João do Itaperiú - SC, 88395-000" });
	assert.equal(selectPlace([fortaleza, sc], "Farteza Alimentos", "Ituiutaba", { estado: "MG" }).motivo, "NENHUM");

	// A city name that exists in two states: the UF decides.
	const pr = place({ placeId: "ChIJbomjesus1", nome: "Mercado Central", endereco: "R. Dois, 2 - Centro, Bom Jesus - PI, 64900-000" });
	const rs = place({ placeId: "ChIJbomjesus2", nome: "Mercado Central", endereco: "R. Três, 3 - Centro, Bom Jesus - RS, 95290-000" });
	assert.equal(selectPlace([pr, rs], "Mercado Central", "Bom Jesus", { estado: "RS" }).lugar?.placeId, "ChIJbomjesus2");
	assert.equal(selectPlace([pr, rs], "Mercado Central", "Bom Jesus").motivo, "AMBIGUO", "without the UF both look right");
});

test("Maps parsing keeps business facts and never reviewer data", () => {
	const raw = {
		place_results: {
			title: "Lojas Eduardo - Ituiutaba",
			place_id: "ChIJcyvqJeExopQRApYoFtr506g",
			type: ["Sporting goods store"],
			address: "R. Vinte, 911 - Centro, Ituiutaba - MG, 38300-074",
			phone: "(34) 3262-1699",
			website: "http://lojaseduardo.com.br/",
			description: "Desde 1999.",
			rating: 4.7,
			reviews: 465,
			hours: [{ monday: "8 AM–7 PM" }],
			gps_coordinates: { latitude: -18.97, longitude: -49.46 },
			user_reviews: { most_relevant: [{ username: "Cliente Real", description: "Atendimento do Fulano" }] },
		},
	};
	const parsed = parseMapsPlace(raw)!;
	assert.equal(parsed.nome, "Lojas Eduardo - Ituiutaba");
	assert.equal(parsed.horarios![0].intervalos[0].fecha, "19:00");
	assert.equal(parsed.mapsUrl, "https://www.google.com/maps/place/?q=place_id:ChIJcyvqJeExopQRApYoFtr506g");
	assert.doesNotMatch(JSON.stringify(parsed), /Cliente Real|Fulano/);
	// A search that resolves to one place returns `place_results`, not a list.
	assert.equal(parseMapsSearch(raw).length, 1);
	assert.equal(parseMapsSearch({ local_results: [{ title: "Sem id" }] }).length, 0);
});

test("AnyAPI and SerpApi answers become the same place as Litescrape's (Trezz, 09/12/2026)", () => {
	// AnyAPI /maps.search, trimmed from the real answer.
	const [anyapi] = parseAnyApiMapsSearch({
		found: true,
		data: {
			items: [
				{
					placeId: "ChIJ7eS-MQAfrAcRWMFpVWJ4dMw",
					name: "TREZZ",
					category: "Joalheria",
					categories: ["Joalheria"],
					address: "R. Otacílio Nepomuceno, 600 - Catolé, Campina Grande - PB, 58410-653, Brasil",
					latitude: -7.2333101,
					longitude: -35.8739475,
					phone: "+55 83 99942-0353",
					website: "https://www.usetrezz.com/",
					reviewCount: 0,
					hours: [
						{ day: "quarta-feira", hours: "Fechado" },
						{ day: "sábado", hours: "08:00–19:00" },
						{ day: "domingo", hours: "08:00–19:00" },
					],
					permanentlyClosed: false,
				},
			],
		},
	});
	assert.equal(anyapi.placeId, "ChIJ7eS-MQAfrAcRWMFpVWJ4dMw");
	assert.deepEqual(anyapi.categorias, ["Joalheria"]);
	assert.equal(anyapi.site, "https://www.usetrezz.com/");
	assert.equal(anyapi.mapsUrl, "https://www.google.com/maps/place/?q=place_id:ChIJ7eS-MQAfrAcRWMFpVWJ4dMw");
	assert.equal(anyapi.dataId, null);
	assert.equal(formatOpeningHours(anyapi.horarios!), "Quarta: fechado. Sábado e domingo: 8h às 19h.");
	// The phone the owner typed recognises the store, in any spelling.
	const selection = selectPlace([anyapi], "Trezz", "Campina Grande", { estado: "PB", telefone: "(83) 99942-0353" });
	assert.equal(selection.motivo, "UNICO");
	assert.deepEqual(parseAnyApiMapsSearch({ found: false }), []);
	assert.deepEqual(parseAnyApiMapsSearch({ found: true, data: {} }), []);

	// SerpApi resolves a single match to `place_results`, with Portuguese day keys ("terça_feira").
	const [serp] = parseMapsSearch({
		place_results: {
			title: "TREZZ",
			place_id: "ChIJ7eS-MQAfrAcRWMFpVWJ4dMw",
			data_id: "0x7ac1f0031bee4ed:0xcc7478625569c158",
			type: ["Joalheria"],
			address: "R. Otacílio Nepomuceno, 600 - Catolé, Campina Grande - PB, 58410-653",
			phone: "(83) 99942-0353",
			website: "https://www.usetrezz.com/",
			hours: [{ terça_feira: "Fechado" }, { sábado: "08:00–19:00" }, { domingo: "08:00–19:00" }],
		},
	});
	assert.equal(serp.placeId, anyapi.placeId);
	assert.equal(serp.dataId, "0x7ac1f0031bee4ed:0xcc7478625569c158");
	assert.equal(formatOpeningHours(serp.horarios!), "Terça: fechado. Sábado e domingo: 8h às 19h.");
});
