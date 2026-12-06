/**
 * Definição única do template de acesso do operador no WhatsApp.
 *
 * Compartilhado entre o script que registra o template na Meta e o código que envia: nome, idioma e
 * nomes de parâmetro precisam bater, e o texto aprovado não muda depois — só é substituído por outro
 * template.
 *
 * Categoria utilidade: a mensagem é sobre a conta do próprio destinatário (o acesso de operador que a
 * loja acabou de configurar para ele) e não tem intenção promocional. A senha é fixa e serve ao
 * registro no ponto de interação, não é um código de uso único para verificar identidade — que a Meta
 * reserva aos templates de autenticação.
 */
export const OPERATOR_ACCESS_TEMPLATE_NAME = "recompracrm_operator_access";
export const OPERATOR_ACCESS_TEMPLATE_LANGUAGE = "pt_BR";

export const OPERATOR_ACCESS_PARAM_NAMES = {
	operadorNome: "operador_nome",
	organizacaoNome: "organizacao_nome",
	senhaOperador: "senha_operador",
} as const;

/** O ponto de interação pede exatamente 5 dígitos (`OPERATOR_PASSWORD_LENGTH`). */
export const OPERATOR_ACCESS_PASSWORD_PATTERN = /^\d{5}$/;

/**
 * A Meta rejeita corpo que comece ou termine em variável, então a frase final é texto fixo.
 * "em *{{organizacao_nome}}*" em vez de "na/no": o nome da loja não diz o gênero.
 */
export const OPERATOR_ACCESS_TEMPLATE_BODY_TEXT = `Olá, {{${OPERATOR_ACCESS_PARAM_NAMES.operadorNome}}}! Seu acesso de operador em *{{${OPERATOR_ACCESS_PARAM_NAMES.organizacaoNome}}}* foi configurado.

Sua senha de operador é *{{${OPERATOR_ACCESS_PARAM_NAMES.senhaOperador}}}*. Digite essa senha no ponto de interação da loja para registrar transações e resgates de cashback dos clientes.

A senha é pessoal: tudo o que for registrado com ela fica no seu nome. Se você não reconhece este cadastro, avise o responsável pela loja.`;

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
