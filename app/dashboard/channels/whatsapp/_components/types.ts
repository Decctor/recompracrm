import type { TGetWhatsappChannelOverviewOutput } from "@/app/api/whatsapp-connections/overview/route";
import type { TGetWhatsappConnectionsOutput } from "@/app/api/whatsapp-connections/route";
import type { TWhatsappChannelStatus } from "@/lib/whatsapp/channel-status";

export type TWhatsappConnectionRow = TGetWhatsappConnectionsOutput["data"][number];
export type TWhatsappPhoneRow = TWhatsappConnectionRow["telefones"][number];
export type TWhatsappChannelPhone = TWhatsappChannelStatus["telefones"][number];
export type TWhatsappOverviewPhone = TGetWhatsappChannelOverviewOutput["data"]["telefones"][number];

/** Um número oficial com tudo o que a página sabe dele: a linha, a conexão, os passos e o uso. */
export type TWhatsappNumberView = {
	phone: TWhatsappPhoneRow;
	connection: TWhatsappConnectionRow;
	/** Quantos números a conexão (o acesso à conta na Meta) tem — desconectar leva todos. */
	numerosNaConexao: number;
	status: TWhatsappChannelPhone | null;
	overview: TWhatsappOverviewPhone | null;
};

export type TWhatsappPagePermissions = {
	/** empresa.editar: conectar, editar o perfil, pedir sincronização. */
	canEdit: boolean;
	/** integracoes.gerenciar: IA por número, desativar, desconectar. */
	canManage: boolean;
	hasHub: boolean;
	hasAiAgent: boolean;
	canViewConversations: boolean;
};
