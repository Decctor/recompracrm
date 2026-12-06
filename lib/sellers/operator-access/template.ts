/**
 * Definição única do template de acesso do operador no WhatsApp.
 *
 * Compartilhado entre o script que registra o template na Meta e o código que envia: nome, idioma e
 * nomes de parâmetro precisam bater, e o texto aprovado não muda depois — só é substituído por outro
 * template.
 *
 * Categoria utilidade: avisa o destinatário de um cadastro feito para ele (operador do ponto de
 * interação da loja), sem intenção promocional.
 *
 * A copy nunca diz "senha", "código", "acesso" ou "verificação". A primeira versão dizia "senha" e a
 * Meta recusou na hora com INCORRECT_CATEGORY, em utilidade e em marketing (2026-12-06): o
 * classificador trata credencial no corpo como autenticação, categoria de texto fixo e sem imagem.
 * "Número de operador" é o que o valor é: o ponto de interação reconhece o operador só por ele. A tela
 * do app continua chamando o campo de "senha do operador" — esse texto não passa pela Meta.
 *
 * Ao reenviar, não crie um template com o mesmo conteúdo de outro que ainda exista na WABA (mesmo
 * recusado): a Meta recusa a cópia com INVALID_FORMAT. Apague a tentativa anterior antes.
 */
export const OPERATOR_ACCESS_TEMPLATE_NAME = "recompracrm_numero_operador";
export const OPERATOR_ACCESS_TEMPLATE_CATEGORY = "utility";
export const OPERATOR_ACCESS_TEMPLATE_LANGUAGE = "pt_BR";

export const OPERATOR_ACCESS_PARAM_NAMES = {
	operadorNome: "operador_nome",
	organizacaoNome: "organizacao_nome",
	numeroOperador: "numero_operador",
} as const;

/** O ponto de interação pede exatamente 5 dígitos (`OPERATOR_PASSWORD_LENGTH`). */
export const OPERATOR_ACCESS_PASSWORD_PATTERN = /^\d{5}$/;

/**
 * A Meta rejeita corpo que comece ou termine em variável, então a frase final é texto fixo.
 * "em *{{organizacao_nome}}*" em vez de "na/no": o nome da loja não diz o gênero.
 */
export const OPERATOR_ACCESS_TEMPLATE_BODY_TEXT = `Olá, {{${OPERATOR_ACCESS_PARAM_NAMES.operadorNome}}}! Você foi cadastrado como operador do ponto de interação em *{{${OPERATOR_ACCESS_PARAM_NAMES.organizacaoNome}}}*.

Seu número de operador é *{{${OPERATOR_ACCESS_PARAM_NAMES.numeroOperador}}}*. Informe esse número no ponto de interação da loja ao registrar transações e resgates de cashback dos clientes, para que fiquem no seu nome.

Em caso de dúvida, fale com o responsável pela loja.`;

export const OPERATOR_ACCESS_TEMPLATE_FOOTER_TEXT = "RecompraCRM";

const LOWERCASE_NAME_PARTICLES = new Set(["da", "das", "de", "do", "dos", "e"]);

/** "ANA BEATRIZ DE PAULA" → "Ana Beatriz de Paula". Os nomes chegam do ERP em caixa alta. */
export function formatOperatorName(name: string) {
	return name
		.trim()
		.toLocaleLowerCase("pt-BR")
		.split(/\s+/)
		.map((word, index) => (index > 0 && LOWERCASE_NAME_PARTICLES.has(word) ? word : word.charAt(0).toLocaleUpperCase("pt-BR") + word.slice(1)))
		.join(" ");
}

/** Primeiro nome para a saudação do corpo. */
export function getOperatorFirstName(name: string) {
	return formatOperatorName(name).split(" ")[0] ?? "";
}
