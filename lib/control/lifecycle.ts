import type { TActivationRegression, TActivationSegment } from "@/lib/onboarding/activation";

/**
 * Mapeamento do ciclo de vida de uma organização para os quadros do Syncroniza Control.
 *
 * Puro e sem I/O: decide **o que** enviar; quem envia é `lib/control/sync.ts`. A divisão segue a
 * análise de ativação (docs/onboarding/revenue-centric-activation-analysis.md §9): o RecompraCRM
 * calcula o estado, o Control decide a conversa.
 *
 * Regras do quadro de sucesso do cliente:
 * - **Só avança.** O cartão vai para o marco mais adiantado já alcançado e nunca volta: uma
 *   regressão (número desconectado, integração expirada) é campo e alerta, não mudança de estágio.
 * - **Estágios manuais são do time.** Um cartão num estágio que não é marco daqui (NPS,
 *   acompanhamento, ou qualquer um que o time criar) não é movido.
 */

export const CONTROL_REFERENCE_PREFIX = "recompracrm:org_";

export function controlOrganizationReference(organizationId: string) {
	return `${CONTROL_REFERENCE_PREFIX}${organizationId}`;
}

/**
 * Motivo de perda (catálogo do Control) da oportunidade de uma organização excluída aqui. Achado pelo
 * título, como os quadros: o id é do Control. Sem ele no catálogo, a exclusão segue e o cartão fica.
 */
export const CONTROL_DELETED_ORGANIZATION_LOSS_REASON = "Conta excluída no RecompraCRM";

export const CONTROL_COMMERCIAL_BOARD_NAME = "Funil Comercial RecompraCRM";
export const CONTROL_COMMERCIAL_TRIAL_STAGE_NAME = "Teste grátis";
export const CONTROL_COMMERCIAL_CLOSED_STAGE_NAME = "Fechado";
export const CONTROL_COMMERCIAL_NURTURE_STAGE_NAME = "Nutrição";
export const CONTROL_SUCCESS_BOARD_NAME = "SUCESSO DO CLIENTE";

export type TControlLifecycleSnapshot = {
	organizacaoCriadaEm: Date;
	onboardingConcluidoEm: Date | null;
	cashbackConfigurado: boolean;
	campanhasPreparadas: number;
	fonteDadosDefinida: boolean;
	whatsappOficialConectado: boolean;
	/** Quando a conexão oficial ainda utilizável nasceu (reconectar reaproveita a linha). */
	whatsappOficialConectadoEm: Date | null;
	primeiraVendaEm: Date | null;
	primeiroEnvioCampanhaEm: Date | null;
	primeiroResgateEm: Date | null;
	enviosCampanhaUltimos14Dias: number;
	/** A leitura de ativação do hub (lib/onboarding/activation.ts), quando calculada. */
	ativacao: TControlActivationState | null;
	now: Date;
};

/** O pedaço da ativação que o Control usa: segmento, se ativou, regressão e a próxima ação. */
export type TControlActivationState = {
	segmento: TActivationSegment;
	ativado: boolean;
	regressao: TActivationRegression | null;
	proximaAcao: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export type TControlMilestone = {
	chave: string;
	/** Nome do estágio no quadro "SUCESSO DO CLIENTE", comparado sem diferenciar caixa e espaços. */
	estagio: string;
	/** Nome do evento enviado ao Control (gatilho "Evento de sistema integrado"). */
	evento: string;
	/** Título da interação na linha do tempo do cliente. */
	titulo: string;
	alcancado: (snapshot: TControlLifecycleSnapshot) => boolean;
	quando: (snapshot: TControlLifecycleSnapshot) => Date | null;
	/**
	 * O evento só sai se o marco aconteceu há no máximo estes dias (`quando`); mais antigo, ele é só
	 * registrado como entregue. Para marcos cujo estado pode ser descoberto tarde: o WhatsApp oficial
	 * ficou meses lido como "expirado" (data estimada pelo callback) em números que entregavam campanha,
	 * e corrigir a leitura não pode mandar parabéns pela conexão de agosto.
	 */
	eventoAteDias?: number;
};

/** Na ordem do quadro. A posição é o que decide "mais adiantado". */
export const CONTROL_SUCCESS_MILESTONES: TControlMilestone[] = [
	{
		chave: "boas_vindas",
		estagio: "Boas vindas",
		evento: "organizacao_criada",
		titulo: "Criou a organização no RecompraCRM",
		alcancado: () => true,
		quando: (s) => s.organizacaoCriadaEm,
	},
	{
		chave: "onboarding_concluido",
		estagio: "Onboarding: Apresentação da plataforma",
		evento: "onboarding_concluido",
		titulo: "Concluiu o onboarding",
		alcancado: (s) => s.onboardingConcluidoEm !== null,
		quando: (s) => s.onboardingConcluidoEm,
	},
	{
		chave: "configuracao_concluida",
		estagio: "Onboarding: Configuração RFM, logomarcas e campanhas",
		evento: "cashback_e_campanhas_preparados",
		titulo: "Preparou o cashback e as campanhas",
		alcancado: (s) => s.cashbackConfigurado && s.campanhasPreparadas > 0,
		quando: () => null,
	},
	{
		chave: "fonte_dados_definida",
		estagio: "Onboarding: Integração ERP ou Tablet/QRcode/PDV",
		evento: "fonte_de_vendas_definida",
		titulo: "Definiu de onde vêm as vendas",
		alcancado: (s) => s.fonteDadosDefinida,
		quando: () => null,
	},
	{
		chave: "whatsapp_conectado",
		estagio: "WhatsApp oficial conectado",
		evento: "whatsapp_oficial_conectado",
		titulo: "Conectou o WhatsApp oficial",
		alcancado: (s) => s.whatsappOficialConectado,
		quando: (s) => s.whatsappOficialConectadoEm,
		eventoAteDias: 7,
	},
	{
		chave: "primeira_venda",
		estagio: "Primeira venda",
		evento: "primeira_venda",
		titulo: "Registrou a primeira venda",
		alcancado: (s) => s.primeiraVendaEm !== null,
		quando: (s) => s.primeiraVendaEm,
	},
	{
		// O marco de ativação: é o comportamento que separa quem fica de quem some (análise §2).
		chave: "primeira_campanha",
		estagio: "Primeira Campanha realizada",
		evento: "primeira_campanha_enviada",
		titulo: "Primeira mensagem de campanha entregue",
		alcancado: (s) => s.primeiroEnvioCampanhaEm !== null,
		quando: (s) => s.primeiroEnvioCampanhaEm,
	},
	{
		chave: "primeiro_resgate",
		estagio: "Primeiro Cashback/giftback resgatado",
		evento: "primeiro_resgate_cashback",
		titulo: "Primeiro cliente resgatou cashback",
		alcancado: (s) => s.primeiroResgateEm !== null,
		quando: (s) => s.primeiroResgateEm,
	},
	{
		chave: "primeiro_mes",
		estagio: "Primeiro mês de Uso",
		evento: "primeiro_mes_de_uso",
		titulo: "Completou um mês com campanhas enviando",
		alcancado: (s) => s.now.getTime() - s.organizacaoCriadaEm.getTime() >= 30 * DAY_MS && s.enviosCampanhaUltimos14Dias > 0,
		quando: () => null,
	},
];

export function normalizeStageName(name: string) {
	return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

function milestoneIndexByStage(stageName: string | null | undefined) {
	if (!stageName) return -1;
	const normalized = normalizeStageName(stageName);
	return CONTROL_SUCCESS_MILESTONES.findIndex((milestone) => normalizeStageName(milestone.estagio) === normalized);
}

export type TControlLifecyclePlan = {
	/** Marcos alcançados ainda não entregues — cada um vira evento e interação, uma única vez. */
	novosMarcos: TControlMilestone[];
	/** Estágio-alvo no quadro de sucesso: o marco mais adiantado alcançado que existe no quadro. */
	estagioAlvo: string | null;
};

export function planControlLifecycleSync({
	snapshot,
	marcosEnviados,
	estagiosDoQuadro,
}: {
	snapshot: TControlLifecycleSnapshot;
	marcosEnviados: readonly string[];
	/** Nomes dos estágios que existem hoje no quadro de sucesso. Um marco sem estágio lá não move o cartão. */
	estagiosDoQuadro: readonly string[];
}): TControlLifecyclePlan {
	const sent = new Set(marcosEnviados);
	const available = new Set(estagiosDoQuadro.map(normalizeStageName));
	const reached = CONTROL_SUCCESS_MILESTONES.filter((milestone) => milestone.alcancado(snapshot));
	const target = [...reached].reverse().find((milestone) => available.has(normalizeStageName(milestone.estagio)));
	return {
		novosMarcos: reached.filter((milestone) => !sent.has(milestone.chave)),
		estagioAlvo: target?.estagio ?? null,
	};
}

/**
 * Mover para `estagioAlvo` a partir de `estagioAtual` (null = fora do quadro)? Só para frente, e
 * nunca a partir de um estágio que não é marco daqui.
 */
export function shouldMoveSuccessStage({ estagioAtual, estagioAlvo }: { estagioAtual: string | null; estagioAlvo: string | null }) {
	if (!estagioAlvo) return false;
	const targetIndex = milestoneIndexByStage(estagioAlvo);
	if (targetIndex < 0) return false;
	if (estagioAtual === null) return true;
	const currentIndex = milestoneIndexByStage(estagioAtual);
	if (currentIndex < 0) return false;
	return targetIndex > currentIndex;
}

const SILENT_BACKFILL_MIN_AGE_MS = 2 * DAY_MS;

/** O evento de um marco novo ainda deve sair? Falso para os que têm `eventoAteDias` e ficaram para trás. */
export function isMilestoneEventDue({ milestone, snapshot }: { milestone: TControlMilestone; snapshot: TControlLifecycleSnapshot }) {
	if (milestone.eventoAteDias === undefined) return true;
	const at = milestone.quando(snapshot);
	if (!at) return true;
	return snapshot.now.getTime() - at.getTime() <= milestone.eventoAteDias * DAY_MS;
}

/**
 * Primeira sincronização de uma organização que já existia: os marcos alcançados no passado são só
 * registrados como entregues, sem evento — um workflow de parabéns dispararia com meses de atraso.
 *
 * "Primeira" é nenhum marco registrado ainda, não "sem linha de estado": uma primeira tentativa que
 * falhou deixa uma linha só com o erro, e a retentativa tem de continuar silenciosa.
 */
export function shouldBackfillSilently({
	marcosEnviados,
	organizacaoCriadaEm,
	now,
}: {
	marcosEnviados: readonly string[];
	organizacaoCriadaEm: Date;
	now: Date;
}) {
	const milestoneKeys = new Set(CONTROL_SUCCESS_MILESTONES.map((milestone) => milestone.chave));
	if (marcosEnviados.some((key) => milestoneKeys.has(key))) return false;
	return now.getTime() - organizacaoCriadaEm.getTime() > SILENT_BACKFILL_MIN_AGE_MS;
}

export type TControlCustomFieldValues = Record<string, string | number | boolean | null>;

/**
 * Campos personalizados da oportunidade no Control. Só vão os que existem lá (`chavesDisponiveis`):
 * uma chave desconhecida faz o Control recusar o PATCH inteiro. Para ligar um campo, basta criá-lo no
 * Control com a chave daqui.
 */
export function buildControlCustomFields({
	valores,
	chavesDisponiveis,
}: {
	valores: TControlCustomFieldValues;
	chavesDisponiveis: readonly string[];
}): TControlCustomFieldValues {
	const available = new Set(chavesDisponiveis);
	// Texto vazio também fica de fora: o Control recusa um campo TEXTO vazio, e a recusa derruba o PATCH inteiro.
	return Object.fromEntries(
		Object.entries(valores).filter(
			([key, value]) => available.has(key) && value !== null && value !== undefined && !(typeof value === "string" && value.trim() === ""),
		),
	);
}

// ------------------------------------------------------------------ aviso de fim do teste

/** Status do Stripe em que a organização já paga: o aviso de fim do teste não faz sentido. */
const PAYING_STRIPE_STATUSES = new Set(["active", "trialing", "past_due", "unpaid"]);

type TAccountStandingInput = {
	stripeSubscriptionStatus: string | null;
	/**
	 * O acesso segue sem depender do teste por algo que o status do Stripe não mostra: cobrança
	 * manual paga, isenção ou cortesia (`hasAccessBeyondTrial`, em @/config).
	 */
	accessBeyondTrial?: boolean;
	/**
	 * A decisão de acesso diz que a loja ainda entra (`resolveOrganizationSubscriptionAccess().active`),
	 * o que inclui os 15 dias de carência depois do teste. Quem ainda entra ainda pode ativar e assinar.
	 */
	accessActive?: boolean;
};

function isPayingOrGranted({ stripeSubscriptionStatus, accessBeyondTrial }: TAccountStandingInput) {
	if (accessBeyondTrial) return true;
	return !!stripeSubscriptionStatus && PAYING_STRIPE_STATUSES.has(stripeSubscriptionStatus);
}
const TRIAL_ENDING_NOTICE_DAYS = 3;

/**
 * Aviso de serviço "seu teste termina em 3 dias", enviado como evento (`teste_terminando`) para o
 * workflow do Control. Não é marco: não move o cartão. Vai uma vez por data de fim de teste — se o
 * teste for estendido, a nova data gera um novo aviso.
 *
 * Devolve a chave do aviso (`teste_terminando:<yyyy-mm-dd>`) quando ele é devido agora, ou null.
 */
export function resolveTrialEndingNotice({
	periodoTesteFim,
	stripeSubscriptionStatus,
	accessBeyondTrial,
	now,
}: TAccountStandingInput & {
	periodoTesteFim: Date | null;
	now: Date;
}): { chave: string; evento: "teste_terminando"; fimDoTeste: string } | null {
	if (!periodoTesteFim) return null;
	if (isPayingOrGranted({ stripeSubscriptionStatus, accessBeyondTrial })) return null;
	const remainingMs = periodoTesteFim.getTime() - now.getTime();
	if (remainingMs <= 0 || remainingMs > TRIAL_ENDING_NOTICE_DAYS * DAY_MS) return null;
	const fimDoTeste = periodoTesteFim.toISOString().slice(0, 10);
	return { chave: `teste_terminando:${fimDoTeste}`, evento: "teste_terminando", fimDoTeste };
}

// ------------------------------------------------------------------ avisos de "parado"

const WHATSAPP_PENDING_AFTER_DAYS = 1;
const SELLING_WITHOUT_CAMPAIGN_AFTER_DAYS = 5;

export type TControlStuckNotice = { chave: string; evento: "whatsapp_pendente" | "vendendo_sem_campanha" };

/**
 * Conta viva: em teste (ou na carência dele), com assinatura pagante (Stripe ou cobrança manual) ou
 * com acesso concedido. Uma conta bloqueada não recebe empurrão.
 */
export function isAccountLive({
	periodoTesteFim,
	stripeSubscriptionStatus,
	accessBeyondTrial,
	accessActive,
	now,
}: TAccountStandingInput & {
	periodoTesteFim: Date | null;
	now: Date;
}) {
	if (isPayingOrGranted({ stripeSubscriptionStatus, accessBeyondTrial })) return true;
	if (accessActive) return true;
	return periodoTesteFim !== null && periodoTesteFim.getTime() > now.getTime();
}

/**
 * Avisos de "parado", pelo **estado de agora**, não pela entrada num estágio: um cartão posto no
 * quadro pelo backfill, ou uma loja que vendeu antes de conectar o WhatsApp, nunca entra no estágio
 * que dispararia o empurrão. Cada aviso vai uma vez por organização (`aviso:<evento>`), também no
 * backfill silencioso, porque é sobre a situação atual. Não são marcos: não movem o cartão.
 *
 * - `whatsapp_pendente`: onboarding concluído há 1 dia ou mais, campanhas preparadas, WhatsApp oficial
 *   não conectado e nenhuma campanha entregue até hoje (quem já entrega por outra conexão tem canal).
 * - `vendendo_sem_campanha`: primeira venda há 5 dias ou mais, WhatsApp conectado e nenhuma campanha
 *   entregue. Sem WhatsApp, o aviso certo é o anterior: a campanha não tem por onde sair.
 */
export function resolveStuckNotices({
	snapshot,
	periodoTesteFim,
	stripeSubscriptionStatus,
	accessBeyondTrial,
	accessActive,
}: TAccountStandingInput & {
	snapshot: TControlLifecycleSnapshot;
	periodoTesteFim: Date | null;
}): TControlStuckNotice[] {
	const { now } = snapshot;
	if (!isAccountLive({ periodoTesteFim, stripeSubscriptionStatus, accessBeyondTrial, accessActive, now })) return [];
	const notices: TControlStuckNotice[] = [];
	const daysSince = (date: Date) => (now.getTime() - date.getTime()) / DAY_MS;
	if (
		snapshot.onboardingConcluidoEm &&
		!snapshot.whatsappOficialConectado &&
		// Uma campanha já entregue prova um canal que funciona (conexão de outro tipo): o aviso seria falso.
		snapshot.primeiroEnvioCampanhaEm === null &&
		// A mensagem diz que as campanhas estão prontas e só falta o WhatsApp.
		snapshot.campanhasPreparadas > 0 &&
		daysSince(snapshot.onboardingConcluidoEm) >= WHATSAPP_PENDING_AFTER_DAYS
	) {
		notices.push({ chave: "aviso:whatsapp_pendente", evento: "whatsapp_pendente" });
	}
	if (
		snapshot.primeiraVendaEm &&
		snapshot.whatsappOficialConectado &&
		snapshot.primeiroEnvioCampanhaEm === null &&
		daysSince(snapshot.primeiraVendaEm) >= SELLING_WITHOUT_CAMPAIGN_AFTER_DAYS
	) {
		notices.push({ chave: "aviso:vendendo_sem_campanha", evento: "vendendo_sem_campanha" });
	}
	return notices;
}

// ------------------------------------------------------------------ avisos por episódio

const ONBOARDING_STALLED_AFTER_DAYS = 1;
const PAYING_WITHOUT_USE_AFTER_DAYS = 14;

export type TControlEpisodeEvent = "onboarding_parado" | "canal_whatsapp_perdido" | "campanhas_pararam" | "erp_sem_venda" | "pagante_sem_uso";

export type TControlEpisodeNotice = {
	/** `aviso:<evento>` para o que acontece uma vez; `aviso:<evento>:<desde>` para cada episódio de regressão. */
	chave: string;
	evento: TControlEpisodeEvent;
	/** Início do episódio (última entrega ou venda antes da parada), quando houver. */
	desde: Date | null;
};

const REGRESSION_EVENT: Record<TActivationRegression["motivo"], TControlEpisodeEvent> = {
	CANAL_PERDIDO: "canal_whatsapp_perdido",
	SEM_ENVIO: "campanhas_pararam",
	SEM_VENDA: "erp_sem_venda",
};

/**
 * Avisos que o Control precisa para conversar no momento certo, lidos do estado de agora:
 *
 * - `onboarding_parado`: a organização existe há 1 dia ou mais e o onboarding não foi concluído.
 *   Uma vez por organização. Substitui o "retomar" de 24h dentro do workflow de boas-vindas, que
 *   mandava a mensagem também para quem já tinha concluído.
 * - Regressão (`canal_whatsapp_perdido`, `campanhas_pararam`, `erp_sem_venda`): a mesma leitura do
 *   hub (`resolveActivation().regressao`). Um aviso por episódio: a chave leva a data em que o uso
 *   parou, então voltar a usar e parar de novo gera outro.
 * - `pagante_sem_uso`: paga (não isenta) há 14 dias ou mais do cadastro e não ativou. Uma vez.
 *
 * Só para conta viva — uma conta bloqueada não tem o que retomar. Não movem o cartão.
 */
export function resolveEpisodeNotices({
	snapshot,
	accountLive,
	situacaoComercial,
	isento,
}: {
	snapshot: TControlLifecycleSnapshot;
	accountLive: boolean;
	situacaoComercial: TCommercialStanding;
	isento: boolean;
}): TControlEpisodeNotice[] {
	if (!accountLive) return [];
	const { now, ativacao } = snapshot;
	const ageDays = (now.getTime() - snapshot.organizacaoCriadaEm.getTime()) / DAY_MS;
	const notices: TControlEpisodeNotice[] = [];

	if (snapshot.onboardingConcluidoEm === null && ageDays >= ONBOARDING_STALLED_AFTER_DAYS) {
		notices.push({ chave: "aviso:onboarding_parado", evento: "onboarding_parado", desde: snapshot.organizacaoCriadaEm });
	}

	if (ativacao?.regressao) {
		const { motivo, desde } = ativacao.regressao;
		const evento = REGRESSION_EVENT[motivo];
		notices.push({ chave: `aviso:${evento}:${desde ? desde.toISOString().slice(0, 10) : "sem-data"}`, evento, desde });
	}

	if (situacaoComercial === "FECHADO" && !isento && ativacao && !ativacao.ativado && ageDays >= PAYING_WITHOUT_USE_AFTER_DAYS) {
		notices.push({ chave: "aviso:pagante_sem_uso", evento: "pagante_sem_uso", desde: null });
	}

	return notices;
}

// ------------------------------------------------------------------ funil comercial

/**
 * Onde a organização está na venda, pela decisão de acesso:
 * - `FECHADO`: paga (Stripe, cobrança manual em dia ou na carência, past_due na carência) ou isenta.
 *   Cobrança manual é negócio fechado mesmo durante uma cortesia: o boleto foi combinado com o time.
 * - `EXPIRADO`: sem acesso — teste e carência vencidos, sem assinatura.
 * - `EM_TESTE`: o resto com acesso (teste, carência do teste, cortesia, cobrança provisória).
 */
export type TCommercialStanding = "FECHADO" | "EM_TESTE" | "EXPIRADO";

export type TCommercialAccessReason =
	| "ISENTO"
	| "PAGO"
	| "CORTESIA"
	| "PROVISORIO"
	| "GRACE_PAST_DUE"
	| "GRACE_COBRANCA_MANUAL"
	| "TRIAL"
	| "TRIAL_GRACE"
	| "BLOQUEADO";

const CLOSED_ACCESS_REASONS = new Set<TCommercialAccessReason>(["ISENTO", "PAGO", "GRACE_PAST_DUE", "GRACE_COBRANCA_MANUAL"]);

export function resolveCommercialStanding({
	accessActive,
	accessReason,
	cobrancaManual,
}: {
	accessActive: boolean;
	accessReason: TCommercialAccessReason;
	cobrancaManual: boolean;
}): TCommercialStanding {
	if (!accessActive) return "EXPIRADO";
	if (CLOSED_ACCESS_REASONS.has(accessReason) || cobrancaManual) return "FECHADO";
	return "EM_TESTE";
}

/** Chave em `marcosEnviados` que guarda a última situação comercial já levada ao Control. */
export const COMMERCIAL_STANDING_KEY_PREFIX = "comercial:";

export function commercialStandingKey(standing: TCommercialStanding) {
	return `${COMMERCIAL_STANDING_KEY_PREFIX}${standing}`;
}

/**
 * Para onde mover o cartão no "Funil Comercial RecompraCRM", a partir do estágio atual (null = fora
 * do quadro, não mexe). O funil é do time comercial, então a automação só faz as passagens óbvias:
 *
 * - Pagou: o cartão não se move. "Fechado" é o estágio final, e o Control só leva uma oportunidade
 *   até ele pelo fluxo de nova venda ("uma automação não fecha negócio"): a API recusa o movimento.
 *   Quem fecha é o time, avisado por `assinatura_ativa` (`resolveClosedStandingNotice`); a venda
 *   registrada marca o ganho e move o cartão. De "Fechado" nunca sai.
 * - Teste e carência vencidos sem assinatura: "Teste grátis" → "Nutrição". Um cartão em
 *   "Negociação" (ou qualquer estágio que o time escolheu) fica onde está.
 * - Voltou a ter teste (prorrogação, cortesia): "Nutrição" → "Teste grátis".
 */
export function resolveCommercialStageMove({
	situacao,
	estagioAtual,
}: {
	situacao: TCommercialStanding;
	estagioAtual: string | null;
}): string | null {
	if (estagioAtual === null) return null;
	const current = normalizeStageName(estagioAtual);
	const is = (name: string) => current === normalizeStageName(name);
	if (is(CONTROL_COMMERCIAL_CLOSED_STAGE_NAME)) return null;
	if (situacao === "FECHADO") return null;
	if (situacao === "EXPIRADO" && is(CONTROL_COMMERCIAL_TRIAL_STAGE_NAME)) return CONTROL_COMMERCIAL_NURTURE_STAGE_NAME;
	if (situacao === "EM_TESTE" && is(CONTROL_COMMERCIAL_NURTURE_STAGE_NAME)) return CONTROL_COMMERCIAL_TRIAL_STAGE_NAME;
	return null;
}

/** A última situação comercial levada ao Control, lida de `marcosEnviados` (null antes da primeira). */
export function previousCommercialStanding(marcosEnviados: Iterable<string>): TCommercialStanding | null {
	for (const key of marcosEnviados) {
		if (!key.startsWith(COMMERCIAL_STANDING_KEY_PREFIX)) continue;
		const standing = key.slice(COMMERCIAL_STANDING_KEY_PREFIX.length);
		if (standing === "FECHADO" || standing === "EM_TESTE" || standing === "EXPIRADO") return standing;
	}
	return null;
}

/**
 * Aviso de negócio fechado: a conta passou a pagar e o cartão está em outro estágio que não
 * "Fechado". O Control só fecha pela venda, então o evento é para um workflow abrir a tarefa
 * "registrar a venda" para o time. Uma vez por entrada em `FECHADO` (a chave leva o dia; sair e
 * voltar a pagar é outro aviso). Isenção não tem venda a registrar, e cartão que já está em "Fechado"
 * (venda registrada) não precisa de nada.
 */
export function resolveClosedStandingNotice({
	situacaoComercial,
	accessReason,
	estagioAtual,
	now,
}: {
	situacaoComercial: TCommercialStanding;
	accessReason: TCommercialAccessReason;
	estagioAtual: string | null;
	now: Date;
}): { chave: string; evento: "assinatura_ativa" } | null {
	if (situacaoComercial !== "FECHADO" || accessReason === "ISENTO") return null;
	if (estagioAtual !== null && normalizeStageName(estagioAtual) === normalizeStageName(CONTROL_COMMERCIAL_CLOSED_STAGE_NAME)) return null;
	return { chave: `aviso:assinatura_ativa:${now.toISOString().slice(0, 10)}`, evento: "assinatura_ativa" };
}

export type TControlSubscriptionNotice = {
	chave: string;
	evento: "pagamento_falhando" | "assinatura_cancelada";
	/** Início da carência (pagamento falhando) ou a situação que a conta deixou para trás (cancelada). */
	desde: Date | null;
};

/**
 * Avisos de retenção, para o Control abrir a tarefa de CS enquanto ainda dá para salvar a conta:
 *
 * - `pagamento_falhando`: a conta está na carência de uma cobrança que falhou — `past_due` no
 *   Stripe (desde a mudança de status) ou cobrança manual vencida (desde o fim do período pago).
 *   Uma vez por episódio: a chave leva a data em que a carência começou, então pagar e falhar de
 *   novo é outro aviso.
 * - `assinatura_cancelada`: a conta era pagante (última situação levada ao Control = FECHADO) e
 *   deixou de ser — cancelou, ou a carência acabou sem pagamento. Depende da situação anterior, por
 *   isso nunca dispara na primeira sincronização; a chave leva o dia, e pagar e sair de novo é outro.
 */
export function resolveSubscriptionNotices({
	accessReason,
	situacaoAnterior,
	situacaoComercial,
	stripeSubscriptionStatusUltimaAlteracao,
	assinaturaManualPagoFim,
	now,
}: {
	accessReason: TCommercialAccessReason;
	situacaoAnterior: TCommercialStanding | null;
	situacaoComercial: TCommercialStanding;
	stripeSubscriptionStatusUltimaAlteracao: Date | null;
	assinaturaManualPagoFim: Date | null;
	now: Date;
}): TControlSubscriptionNotice[] {
	const notices: TControlSubscriptionNotice[] = [];
	const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : "sem-data");

	if (accessReason === "GRACE_PAST_DUE" || accessReason === "GRACE_COBRANCA_MANUAL") {
		const desde = accessReason === "GRACE_PAST_DUE" ? stripeSubscriptionStatusUltimaAlteracao : assinaturaManualPagoFim;
		notices.push({ chave: `aviso:pagamento_falhando:${day(desde)}`, evento: "pagamento_falhando", desde });
	}
	if (situacaoAnterior === "FECHADO" && situacaoComercial !== "FECHADO") {
		notices.push({ chave: `aviso:assinatura_cancelada:${day(now)}`, evento: "assinatura_cancelada", desde: null });
	}
	return notices;
}

// ------------------------------------------------------------------ NPS

/** Intervalo entre duas pesquisas de NPS para a mesma loja. */
export const PERIODIC_NPS_INTERVAL_DAYS = 90;

/**
 * Registro de que a loja recebeu o NPS do primeiro mês: o workflow 9 do Control envia o `rcrm_nps`
 * quando chega o evento `primeiro_mes_de_uso`, então a data é a do evento. Um `primeiro_mes`
 * registrado pelo backfill silencioso não tem esta chave — a loja nunca recebeu NPS.
 */
export function firstMonthNpsKey(now: Date) {
	return `nps_primeiro_mes:${now.toISOString().slice(0, 10)}`;
}

const NPS_SENT_KEY_PATTERN = /^(?:nps_primeiro_mes|aviso:nps_periodico):(\d{4}-\d{2}-\d{2})$/;

/** O NPS mais recente que a loja recebeu (primeiro mês ou periódico), pelas chaves entregues. */
export function lastNpsSentAt(marcosEnviados: Iterable<string>): Date | null {
	let latest: string | null = null;
	for (const key of marcosEnviados) {
		const day = NPS_SENT_KEY_PATTERN.exec(key)?.[1];
		if (day && (latest === null || day > latest)) latest = day;
	}
	return latest ? new Date(`${latest}T00:00:00.000Z`) : null;
}

export type TControlNpsNotice = { chave: string; evento: "nps_periodico"; ultimoNps: Date | null };

/**
 * `nps_periodico`: pesquisa de NPS a cada 90 dias para quem já usa. Sai para conta viva que passou do
 * marco "primeiro mês" (um mês com campanha enviando) quando o último NPS tem 90 dias ou mais — ou
 * quando ela nunca recebeu um, que é o caso das lojas cujo primeiro mês foi registrado em silêncio.
 * A chave leva o dia do envio, e a data dela é o que conta o próximo intervalo. Não move o cartão.
 */
export function resolvePeriodicNpsNotice({
	marcosEnviados,
	accountLive,
	now,
}: {
	marcosEnviados: readonly string[];
	accountLive: boolean;
	now: Date;
}): TControlNpsNotice | null {
	if (!accountLive) return null;
	if (!marcosEnviados.includes("primeiro_mes")) return null;
	const ultimoNps = lastNpsSentAt(marcosEnviados);
	if (ultimoNps && now.getTime() - ultimoNps.getTime() < PERIODIC_NPS_INTERVAL_DAYS * DAY_MS) return null;
	return { chave: `aviso:nps_periodico:${now.toISOString().slice(0, 10)}`, evento: "nps_periodico", ultimoNps };
}
