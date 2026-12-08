import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { renderBrandAssetPng } from "@/lib/brand/render";
import { createMetaWhatsappTemplate, editMetaWhatsappTemplate, listMetaWhatsappTemplates } from "@/lib/message-templates/channels/whatsapp/meta-client";
import type { TMetaCreateTemplatePayload } from "@/lib/message-templates/channels/whatsapp/types";
import { buildSellerRankingHeaderElement, SELLER_RANKING_HEADER_HEIGHT, SELLER_RANKING_HEADER_WIDTH } from "@/lib/seller-competitions/ranking-header";
import type { TStandingViewRow } from "@/lib/seller-competitions/visibility";
import {
	SELLER_RANKING_PARAM_NAMES,
	SELLER_RANKING_TEMPLATE_BODY_TEXT,
	SELLER_RANKING_TEMPLATE_BUTTON_TEXT,
	SELLER_RANKING_TEMPLATE_BUTTON_URL,
	SELLER_RANKING_TEMPLATE_CATEGORY,
	SELLER_RANKING_TEMPLATE_FOOTER_TEXT,
	SELLER_RANKING_TEMPLATE_LANGUAGE,
	SELLER_RANKING_TEMPLATE_NAME,
} from "@/lib/seller-competitions/whatsapp-template";
import { uploadTemplateMediaToMeta } from "@/lib/whatsapp/media-upload";

// Registra o template do ranking de vendedores na WABA da plataforma.
//
// Uso:
//   npx tsx ./scripts/create-seller-ranking-template.ts --dry-run
//   npx tsx ./scripts/create-seller-ranking-template.ts
//
// Mesma WABA e mesmo app do template de acesso do operador (ver
// scripts/create-operator-access-template.ts): rode com o token do número da plataforma.
//   META_ACCESS_TOKEN=<token> META_WHATSAPP_BUSINESS_ACCOUNT_ID=1969772887157400 \
//   NEXT_PUBLIC_META_APP_ID=814720548062955 npx tsx ./scripts/create-seller-ranking-template.ts

// Amostra genérica para a revisão da Meta: nenhuma loja ou vendedor real sai daqui. Competição
// anônima, para a amostra mostrar o placeholder no lugar dos nomes.
const SAMPLE = {
	organizationName: "Loja Exemplo",
	sellerFirstName: "Maria",
	competitionTitle: "Desafio de Dezembro",
	periodLabel: "01/12 a 07/12",
	position: "2º lugar de 6",
	points: "184 pts",
	highlight: "Faltam 28 pts para subir uma posição.",
	linkCode: "AB12CD34",
};
const SAMPLE_POINTS = [212, 184, 150, 97, 60, 12];
const SAMPLE_ROWS: TStandingViewRow[] = SAMPLE_POINTS.map((pontuacao, index) => ({
	vendedorId: index === 1 ? "amostra" : null,
	nome: index === 1 ? "Maria Souza" : null,
	avatarUrl: null,
	posicao: index + 1,
	pontuacao,
	pontosParaProxima: index > 0 ? SAMPLE_POINTS[index - 1] - pontuacao : null,
	metricas: null,
	premiacaoDescricao: null,
	premiacaoValor: null,
	ehVoce: index === 1,
}));
// `exports/brand/` é gitignorado — a amostra é regenerável, não versionada.
const SAMPLE_HEADER_OUTPUT_PATH = path.join(process.cwd(), "exports", "brand", `${SELLER_RANKING_TEMPLATE_NAME}.png`);

function requireEnvironmentVariable(name: "META_ACCESS_TOKEN" | "META_WHATSAPP_BUSINESS_ACCOUNT_ID" | "NEXT_PUBLIC_META_APP_ID") {
	const value = process.env[name]?.trim();
	if (!value) throw new Error(`${name} não configurado no .env.`);
	return value;
}

async function renderSampleHeaderPng() {
	const element = await buildSellerRankingHeaderElement({
		organizationName: SAMPLE.organizationName,
		organizationLogoDataUrl: null,
		organizationPrimaryColor: null,
		organizationSecondaryColor: null,
		organizationSecondaryForeground: null,
		competitionTitle: SAMPLE.competitionTitle,
		periodLabel: SAMPLE.periodLabel,
		kind: "PARCIAL",
		rows: SAMPLE_ROWS,
	});
	return renderBrandAssetPng({ element, width: SELLER_RANKING_HEADER_WIDTH, height: SELLER_RANKING_HEADER_HEIGHT });
}

function buildTemplatePayload(headerHandle: string): TMetaCreateTemplatePayload {
	return {
		name: SELLER_RANKING_TEMPLATE_NAME,
		category: SELLER_RANKING_TEMPLATE_CATEGORY,
		language: SELLER_RANKING_TEMPLATE_LANGUAGE,
		parameter_format: "named",
		components: [
			{ type: "HEADER", format: "IMAGE", example: { header_handle: [headerHandle] } },
			{
				type: "BODY",
				text: SELLER_RANKING_TEMPLATE_BODY_TEXT,
				example: {
					body_text_named_params: [
						{ param_name: SELLER_RANKING_PARAM_NAMES.vendedorNome, example: SAMPLE.sellerFirstName },
						{ param_name: SELLER_RANKING_PARAM_NAMES.tipoRanking, example: "parcial" },
						{ param_name: SELLER_RANKING_PARAM_NAMES.competicaoTitulo, example: SAMPLE.competitionTitle },
						{ param_name: SELLER_RANKING_PARAM_NAMES.organizacaoNome, example: SAMPLE.organizationName },
						{ param_name: SELLER_RANKING_PARAM_NAMES.periodo, example: SAMPLE.periodLabel },
						{ param_name: SELLER_RANKING_PARAM_NAMES.posicao, example: SAMPLE.position },
						{ param_name: SELLER_RANKING_PARAM_NAMES.pontos, example: SAMPLE.points },
						{ param_name: SELLER_RANKING_PARAM_NAMES.destaque, example: SAMPLE.highlight },
					],
				},
			},
			{ type: "FOOTER", text: SELLER_RANKING_TEMPLATE_FOOTER_TEXT },
			{
				type: "BUTTONS",
				buttons: [
					{
						type: "URL",
						text: SELLER_RANKING_TEMPLATE_BUTTON_TEXT,
						url: SELLER_RANKING_TEMPLATE_BUTTON_URL,
						example: [SELLER_RANKING_TEMPLATE_BUTTON_URL.replace("{{1}}", SAMPLE.linkCode)],
					},
				],
			},
		],
	};
}

async function main() {
	const isDryRun = process.argv.includes("--dry-run");

	const headerPngBuffer = await renderSampleHeaderPng();
	await mkdir(path.dirname(SAMPLE_HEADER_OUTPUT_PATH), { recursive: true });
	await writeFile(SAMPLE_HEADER_OUTPUT_PATH, headerPngBuffer);
	console.log(`[INFO] Amostra do cabeçalho salva em: ${SAMPLE_HEADER_OUTPUT_PATH}`);

	if (isDryRun) {
		console.log("[DRY-RUN] Nenhuma chamada à Meta foi feita. Payload que seria enviado:");
		console.log(JSON.stringify(buildTemplatePayload("<header_handle:pendente>"), null, 2));
		return;
	}

	const accessToken = requireEnvironmentVariable("META_ACCESS_TOKEN");
	const whatsappBusinessAccountId = requireEnvironmentVariable("META_WHATSAPP_BUSINESS_ACCOUNT_ID");
	const appId = requireEnvironmentVariable("NEXT_PUBLIC_META_APP_ID");

	const existingTemplates = await listMetaWhatsappTemplates({
		accessToken,
		whatsappBusinessAccountId,
		fields: ["id", "name", "status", "category", "language", "parameter_format", "components", "rejected_reason"],
	});
	const existing = existingTemplates.find(
		(template) => template.name === SELLER_RANKING_TEMPLATE_NAME && template.language === SELLER_RANKING_TEMPLATE_LANGUAGE,
	);
	// Recusado: edita o mesmo template. Aprovado ou em análise: não mexe.
	if (existing && existing.status !== "REJECTED") {
		console.log(JSON.stringify({ created: false, reason: "Template já existe.", template: existing }, null, 2));
		return;
	}

	const { headerHandle } = await uploadTemplateMediaToMeta({
		appId,
		accessToken,
		fileBuffer: headerPngBuffer,
		fileName: `${SELLER_RANKING_TEMPLATE_NAME}.png`,
		fileType: "image/png",
	});
	if (existing) {
		const { name: _name, language: _language, parameter_format: _parameterFormat, ...editPayload } = buildTemplatePayload(headerHandle);
		const edited = await editMetaWhatsappTemplate({ accessToken, templateId: existing.id, payload: editPayload });
		console.log(JSON.stringify({ edited: true, templateId: existing.id, result: edited }, null, 2));
		return;
	}

	const created = await createMetaWhatsappTemplate({ accessToken, whatsappBusinessAccountId, payload: buildTemplatePayload(headerHandle) });
	console.log(JSON.stringify({ created: true, template: created }, null, 2));
}

void main().catch((error) => {
	console.error("[CREATE_SELLER_RANKING_TEMPLATE_ERROR]", error instanceof Error ? error.message : error);
	process.exit(1);
});
