import { whatsapp } from "./landing/links";

const PAGE_MESSAGES: Record<string, string> = {
	"/": "Quero entender como o RecompraCRM pode fazer meus clientes voltarem à loja.",
	"/pricing": "Estou comparando os planos do RecompraCRM. Podem me ajudar a escolher?",
	"/partnerships": "Quero saber como funciona o programa de parcerias do RecompraCRM.",
	"/erp": "Quero conhecer o ERP do RecompraCRM para a minha loja.",
	"/erp/estoque": "Quero entender como controlar o estoque da minha loja pelo RecompraCRM.",
	"/erp/financeiro": "Tenho uma dúvida sobre a gestão financeira no ERP do RecompraCRM.",
	"/erp/pdv": "Quero ver como funciona o ponto de venda do RecompraCRM.",
	"/erp/cardapio-digital": "Quero saber como montar meu cardápio digital no RecompraCRM.",
	"/solutions/crm-para-varejo": "Quero entender como usar um CRM no dia a dia da minha loja.",
	"/solutions/programa-de-fidelidade": "Quero criar um programa de fidelidade para a minha loja. Por onde começo?",
	"/tools/cashback-calculator": "Vi a calculadora de cashback e quero ajuda para definir o percentual da minha loja.",
	"/tools/whatsapp-cost": "Vi o estimador de custos do WhatsApp e tenho uma dúvida sobre o preço das campanhas.",
	"/integrations": "Quero saber se o RecompraCRM se conecta ao sistema que uso na minha loja.",
	"/segments": "Gostaria de saber como o RecompraCRM funciona no meu segmento.",
	"/cases": "Vi os cases do RecompraCRM e quero conhecer exemplos de lojas parecidas com a minha.",
	"/blog": "Vim pelo blog do RecompraCRM e quero conversar sobre como fidelizar meus clientes.",
	"/glossary": "Encontrei o glossário do RecompraCRM e quero tirar uma dúvida.",
	"/help": "Vim pela Central de Ajuda e preciso de suporte com o RecompraCRM.",
};

const DETAIL_MESSAGES: Record<string, string> = {
	features: "Quero saber como usar esse recurso do RecompraCRM na minha loja.",
	integrations: "Quero saber como ativar esta integração com o RecompraCRM.",
	segments: "Vi a página do meu segmento e quero conversar sobre como aplicar essas ideias na minha loja.",
	cases: "Vi este case e quero entender como conseguir resultados parecidos na minha loja.",
	blog: "Li este artigo do RecompraCRM e quero saber como colocar essas ideias em prática.",
	glossary: "Vi este termo no glossário do RecompraCRM e queria entender melhor o que ele significa.",
	help: "Estou seguindo este tutorial do RecompraCRM e preciso de ajuda.",
};

export function getMarketingWhatsAppHref(pathname: string) {
	// Só a rota pública identifica a origem. Parâmetros de campanha, buscas e fragmentos ficam de fora.
	const path = pathname.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
	const message = PAGE_MESSAGES[path] ?? DETAIL_MESSAGES[path.split("/")[1]] ?? "Tenho uma dúvida sobre o RecompraCRM.";
	return whatsapp(`Olá! ${message}\n\nhttps://www.recompracrm.com.br${path}`);
}
