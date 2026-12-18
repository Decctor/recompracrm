import type { TMessageTemplateContent } from "@/schemas/message-templates";
import type { TCampaignEntity, TCampaignSegmentationEntity } from "@/services/drizzle/schema";
import { formatToMoney } from "@/lib/formatting";

// Registra apenas o que será exibido ao aprovador. Nunca guarda handles, tokens ou exemplos de variáveis.
export function describeAgentMessage(content: TMessageTemplateContent) {
	const header = content.cabecalho;
	const title = header?.tipo === "TEXTO" ? header.conteudoTexto : header && header.tipo !== "NENHUM" ? `[${header.tipo.replaceAll("_", " ")}]` : null;
	return {
		mensagem: [title, content.corpo.conteudo, content.rodape].filter(Boolean).join("\n\n"),
		botoes: content.botoes.map((button) => {
			if (button.tipo === "URL") return `${button.texto} · ${button.url}`;
			if (button.tipo === "TELEFONE") return `${button.texto} · ${button.telefone}`;
			if (button.tipo === "URL_PRESET") return `${button.texto} · ${button.preset === "CLIENT_CLUB_LINK" ? "Clube" : "Perfil do cliente"}`;
			return button.texto;
		}),
	};
}

export function describeAgentCampaign(campaign: TCampaignEntity & { segmentacoes: TCampaignSegmentationEntity[] }) {
	const date = campaign.gatilhoUsoUnicoDataReferencia ?? campaign.gatilhoPromocaoDataReferencia ?? campaign.gatilhoPesquisaDataReferencia;
	const cashback = campaign.cashbackGeracaoValor;
	const details: Record<string, string> = {
		Gatilho: campaign.gatilhoTipo.replaceAll("-", " "),
		Segmentações: campaign.segmentacoes.map((item) => item.segmentacao).join(", ") || "Sem restrição por segmento",
		Envio: [date?.split("-").reverse().join("/"), campaign.execucaoAgendadaBloco.replaceAll("_", " ")].filter(Boolean).join(" · "),
		"Limite semanal da campanha": campaign.limiteEnviosSemanais?.toString() ?? "Segue o limite da empresa",
	};
	if (campaign.descricao) details.Descrição = campaign.descricao;
	if (campaign.cashbackGeracaoAtivo && cashback != null) {
		details.Cashback = campaign.cashbackGeracaoTipo === "PERCENTUAL" ? `${cashback.toLocaleString("pt-BR")}%` : formatToMoney(cashback);
	}
	if (campaign.cupomGeracaoAtivo) details.Cupom = "Gera um cupom individual por cliente";
	return details;
}
