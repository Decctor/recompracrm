/*
 * As telas do cadastro incorporado da Meta (Embedded Signup com coexistência), na ordem em que a
 * pessoa as vê. A janela é da Meta e não temos como mostrar dentro dela onde clicar; então mostramos
 * antes, tela por tela, com o que fazer e o que costuma dar errado.
 *
 * `onTimeline` marca as oito que entram na linha do tempo da página; a introdução e o "Pronto" só
 * aparecem no passo a passo completo. Sequência conferida em docs/onboarding/whatsapp-connection-activation.md.
 */

export type TMetaSignupSurface = "COMPUTADOR" | "CELULAR";

export type TMetaSignupScreen =
	| "ENTRAR"
	| "INTRODUCAO"
	| "PORTFOLIO"
	| "APP_EXISTENTE"
	| "NUMERO"
	| "CODIGO"
	| "MENSAGEM_META"
	| "DIGITAR_CODIGO"
	| "REVISAR"
	| "PRONTO";

export type TMetaSignupStep = {
	tela: TMetaSignupScreen;
	surface: TMetaSignupSurface;
	/** Nome curto, para a lista e a linha do tempo. */
	curto: string;
	/** Uma linha embaixo do nome na linha do tempo. */
	resumo: string;
	titulo: string;
	dica: string;
	seDerErrado: string;
	onTimeline: boolean;
	/** Passo em que a escolha errada é a mais comum: a linha do tempo o destaca. */
	destaque?: boolean;
};

export const META_SIGNUP_STEPS: TMetaSignupStep[] = [
	{
		tela: "ENTRAR",
		surface: "COMPUTADOR",
		curto: "Entrar com o Facebook",
		resumo: "Perfil de quem administra a empresa",
		titulo: "Use o Facebook de quem manda na empresa",
		dica: "A janela abre em cima desta página. Entre com o perfil que administra o portfólio da loja na Meta: é ele que autoriza o RecompraCRM.",
		seDerErrado: "A janela não abriu? Libere pop-ups para o RecompraCRM no navegador e clique em Conectar de novo.",
		onTimeline: true,
	},
	{
		tela: "INTRODUCAO",
		surface: "COMPUTADOR",
		curto: "Conectar ao RecompraCRM",
		resumo: "Resumo do que será compartilhado",
		titulo: "A Meta explica o que vai ser compartilhado",
		dica: "É só um resumo. Nada é enviado aos seus clientes nesta etapa. Clique em Começar.",
		seDerErrado: "Fechou sem querer? Nada foi salvo. Volte e clique em Conectar com a Meta.",
		onTimeline: false,
	},
	{
		tela: "PORTFOLIO",
		surface: "COMPUTADOR",
		curto: "Escolher o portfólio",
		resumo: "O da loja, ou crie um novo",
		titulo: "Escolha o portfólio da empresa",
		dica:
			"Se a loja já anuncia no Instagram ou no Facebook, o portfólio já existe: selecione-o. Senão, crie um com o nome da loja. Ele não muda depois.",
		seDerErrado: "O portfólio não aparece na lista? Seu perfil não tem controle total sobre ele. Peça ao administrador para fazer esta etapa.",
		onTimeline: true,
	},
	{
		tela: "APP_EXISTENTE",
		surface: "COMPUTADOR",
		curto: "Conectar app existente",
		resumo: "Marque esta opção, não “criar nova”",
		titulo: "Escolha conectar o app que você já usa",
		dica: "Marque a primeira opção. Assim o número segue funcionando no celular e no RecompraCRM ao mesmo tempo, com contatos e conversas.",
		seDerErrado: "A opção não aparece? O app está desatualizado ou o país do número não é aceito. Atualize o WhatsApp Business e tente de novo.",
		onTimeline: true,
		destaque: true,
	},
	{
		tela: "NUMERO",
		surface: "COMPUTADOR",
		curto: "Digitar o número",
		resumo: "O mesmo do app, com DDD",
		titulo: "Digite o número que está no app",
		dica: "O mesmo número do WhatsApp Business da loja, com DDD. A Meta manda uma mensagem para ele no próximo passo.",
		seDerErrado: "Número já usado em outra plataforma? Desconecte-o lá primeiro: um número fica em uma plataforma por vez.",
		onTimeline: true,
	},
	{
		tela: "CODIGO",
		surface: "COMPUTADOR",
		curto: "Código na tela",
		resumo: "Deixe aberta e pegue o celular",
		titulo: "Deixe esta tela aberta",
		dica: "O código aparece aqui. Pegue o celular sem fechar a janela: você vai digitar esse código no app.",
		seDerErrado: "O código expirou depois de 10 minutos? Clique em Voltar e em Avançar para gerar outro.",
		onTimeline: true,
	},
	{
		tela: "MENSAGEM_META",
		surface: "CELULAR",
		curto: "Abrir a mensagem da Meta",
		resumo: "Toque em Conectar e compartilhe o histórico",
		titulo: "No celular, abra a mensagem do Facebook Business",
		dica:
			"Ela chega como uma conversa no app WhatsApp Business. Toque em Conectar e escolha compartilhar as conversas: elas entram nas Conversas do RecompraCRM.",
		seDerErrado: "A mensagem não chegou? Confira se o app está aberto, com o número certo e conectado à internet.",
		onTimeline: true,
	},
	{
		tela: "DIGITAR_CODIGO",
		surface: "CELULAR",
		curto: "Digitar o código",
		resumo: "O do computador, ou o QR code",
		titulo: "Digite o código do computador",
		dica: "Ou escaneie o QR code, se a Meta mostrar um. Depois disso, o resto acontece de volta no computador.",
		seDerErrado: "Código recusado? Confira se é o da tela aberta agora: um código antigo não vale.",
		onTimeline: true,
	},
	{
		tela: "REVISAR",
		surface: "COMPUTADOR",
		curto: "Revisar e concluir",
		resumo: "Você volta para cá sozinho",
		titulo: "Confira o nome e confirme",
		dica: "O nome de exibição é o que o cliente vê no topo da conversa. Você pode pedir para mudar depois, por esta página.",
		seDerErrado: "Erro ao confirmar? Normalmente é permissão no portfólio. Tente com o perfil do dono da empresa.",
		onTimeline: true,
	},
	{
		tela: "PRONTO",
		surface: "COMPUTADOR",
		curto: "Pronto",
		resumo: "De volta ao RecompraCRM",
		titulo: "Você volta para o RecompraCRM",
		dica: "A janela fecha sozinha e esta página mostra o número conectado, a importação dos contatos e o teste de pagamento.",
		seDerErrado: "Voltou com erro? A página explica o motivo e mostra o botão para tentar de novo.",
		onTimeline: false,
	},
];

export const META_SIGNUP_TIMELINE = META_SIGNUP_STEPS.map((step, index) => ({ ...step, index })).filter((step) => step.onTimeline);
