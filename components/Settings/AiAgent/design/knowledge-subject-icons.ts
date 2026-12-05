import type { TAiKnowledgeSubjectEnum } from "@/schemas/enums";
import {
	BagIcon,
	BookIcon,
	BriefcaseIcon,
	CalendarIcon,
	CardIcon,
	CartIcon,
	CatalogIcon,
	CoinsIcon,
	ClockIcon,
	ExchangeIcon,
	ForkKnifeIcon,
	LeafIcon,
	NoteIcon,
	PackageClockIcon,
	PawIcon,
	PeopleIcon,
	PercentIcon,
	PhoneIcon,
	PillIcon,
	PinIcon,
	ReceiptIcon,
	RulerIcon,
	ScaleIcon,
	ShieldIcon,
	StockIcon,
	StoreIcon,
	type TAgentIcon,
	TruckIcon,
	WalletIcon,
	WrenchIcon,
} from "./icons";

/** Ícone de cada assunto do catálogo. "Outro assunto" fica com o livro, o ícone do conhecimento inteiro. */
export const KNOWLEDGE_SUBJECT_ICONS: Record<TAiKnowledgeSubjectEnum, TAgentIcon> = {
	HORARIO: ClockIcon,
	LOCALIZACAO: PinIcon,
	CONTATO: PhoneIcon,
	SOBRE_A_LOJA: StoreIcon,
	PAGAMENTO: CardIcon,
	CREDIARIO: WalletIcon,
	ATACADO: StockIcon,
	PROMOCOES: PercentIcon,
	FIDELIDADE: CoinsIcon,
	NOTA_FISCAL: ReceiptIcon,
	ENTREGA: TruckIcon,
	RETIRADA: BagIcon,
	PEDIDOS_ONLINE: CartIcon,
	ENCOMENDAS: PackageClockIcon,
	TROCAS_E_DEVOLUCOES: ExchangeIcon,
	GARANTIA: ShieldIcon,
	INSTALACAO_E_MONTAGEM: WrenchIcon,
	PRODUTOS: CatalogIcon,
	TAMANHOS_E_MEDIDAS: RulerIcon,
	CUIDADOS_E_USO: NoteIcon,
	CARDAPIO: ForkKnifeIcon,
	ALERGENICOS_E_DIETAS: LeafIcon,
	MEDICAMENTOS: PillIcon,
	SERVICOS_PET: PawIcon,
	AGENDAMENTO: CalendarIcon,
	SERVICOS: BriefcaseIcon,
	POLITICAS: ScaleIcon,
	TRABALHE_CONOSCO: PeopleIcon,
	OUTRO: BookIcon,
};

/**
 * Palpite pelo título enquanto o bloco não tem assunto (acabou de ser escrito ou o texto mudou e
 * o servidor ainda vai classificar). Só uma prévia: no save quem decide é o Jev.
 */
const SUBJECT_GUESSES: Array<{ pattern: RegExp; assunto: TAiKnowledgeSubjectEnum }> = [
	{ pattern: /hor[áa]rio|funcionamento|expediente|feriado/i, assunto: "HORARIO" },
	{ pattern: /endere[çc]o|localiza|como chegar|estacionamento/i, assunto: "LOCALIZACAO" },
	{ pattern: /credi[áa]rio|carn[êe]|a prazo/i, assunto: "CREDIARIO" },
	{ pattern: /pagamento|pix|cart[ãa]o|parcel|boleto/i, assunto: "PAGAMENTO" },
	{ pattern: /retirada|retirar|buscar na loja/i, assunto: "RETIRADA" },
	{ pattern: /entrega|frete|envio/i, assunto: "ENTREGA" },
	{ pattern: /troca|devolu|reembolso/i, assunto: "TROCAS_E_DEVOLUCOES" },
	{ pattern: /garantia|assist[êe]ncia/i, assunto: "GARANTIA" },
	{ pattern: /cashback|pontos|fidelidade/i, assunto: "FIDELIDADE" },
	{ pattern: /promo|desconto|oferta|black|liquida/i, assunto: "PROMOCOES" },
	{ pattern: /agend|reserva/i, assunto: "AGENDAMENTO" },
	{ pattern: /card[áa]pio|prato|sabor/i, assunto: "CARDAPIO" },
	{ pattern: /tamanho|medida|numera/i, assunto: "TAMANHOS_E_MEDIDAS" },
	{ pattern: /encomenda|sob medida/i, assunto: "ENCOMENDAS" },
	{ pattern: /nota fiscal|\bnf\b/i, assunto: "NOTA_FISCAL" },
];

export function guessKnowledgeSubject(titulo: string): TAiKnowledgeSubjectEnum | null {
	return SUBJECT_GUESSES.find((guess) => guess.pattern.test(titulo))?.assunto ?? null;
}

/** Assunto que a tela mostra: o salvo, ou o palpite pelo título enquanto não há um. */
export function resolveShownKnowledgeSubject(block: { titulo: string; assunto?: TAiKnowledgeSubjectEnum | null }): TAiKnowledgeSubjectEnum {
	return block.assunto ?? guessKnowledgeSubject(block.titulo) ?? "OUTRO";
}
