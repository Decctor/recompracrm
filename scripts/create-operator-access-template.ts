import "dotenv/config";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { renderBrandAssetPng } from "@/lib/brand/render";
import { createMetaWhatsappTemplate, listMetaWhatsappTemplates } from "@/lib/message-templates/channels/whatsapp/meta-client";
import type { TMetaCreateTemplatePayload } from "@/lib/message-templates/channels/whatsapp/types";
import { buildOperatorAccessHeaderElement, OPERATOR_ACCESS_HEADER_HEIGHT, OPERATOR_ACCESS_HEADER_WIDTH } from "@/lib/sellers/operator-access/header";
import {
	OPERATOR_ACCESS_PARAM_NAMES,
	OPERATOR_ACCESS_TEMPLATE_BODY_TEXT,
	OPERATOR_ACCESS_TEMPLATE_FOOTER_TEXT,
	OPERATOR_ACCESS_TEMPLATE_LANGUAGE,
	OPERATOR_ACCESS_TEMPLATE_NAME,
} from "@/lib/sellers/operator-access/template";
import { uploadTemplateMediaToMeta } from "@/lib/whatsapp/media-upload";

// Registra o template de acesso do operador na WABA da plataforma.
//
// Uso:
//   npx tsx ./scripts/create-operator-access-template.ts --dry-run
//   npx tsx ./scripts/create-operator-access-template.ts                       (utilidade)
//   npx tsx ./scripts/create-operator-access-template.ts --category marketing  (se a Meta recusar utilidade)

// Amostra genérica para a revisão da Meta: nenhuma loja ou senha real sai daqui.
const SAMPLE = {
	organizationName: "Loja Exemplo",
	operatorName: "Maria Souza",
	operatorFirstName: "Maria",
	password: "48213",
};
// `exports/brand/` é gitignorado — a amostra é regenerável, não versionada.
const SAMPLE_HEADER_OUTPUT_PATH = path.join(process.cwd(), "exports", "brand", `${OPERATOR_ACCESS_TEMPLATE_NAME}.png`);

function requireEnvironmentVariable(name: "META_ACCESS_TOKEN" | "META_WHATSAPP_BUSINESS_ACCOUNT_ID" | "NEXT_PUBLIC_META_APP_ID") {
	const value = process.env[name]?.trim();
	if (!value) throw new Error(`${name} não configurado no .env.`);
	return value;
}

function readCategory(): TMetaCreateTemplatePayload["category"] {
	const index = process.argv.indexOf("--category");
	const value = index >= 0 ? process.argv[index + 1] : "utility";
	if (value !== "utility" && value !== "marketing") throw new Error(`Categoria inválida: ${value}. Use utility ou marketing.`);
	return value;
}

async function renderSampleHeaderPng() {
	const element = await buildOperatorAccessHeaderElement({
		organizationName: SAMPLE.organizationName,
		organizationLogoDataUrl: null,
		organizationPrimaryColor: null,
		organizationSecondaryColor: null,
		organizationSecondaryForeground: null,
		operatorName: SAMPLE.operatorName,
		password: SAMPLE.password,
	});
	return renderBrandAssetPng({ element, width: OPERATOR_ACCESS_HEADER_WIDTH, height: OPERATOR_ACCESS_HEADER_HEIGHT });
}

function buildTemplatePayload(headerHandle: string, category: TMetaCreateTemplatePayload["category"]): TMetaCreateTemplatePayload {
	return {
		name: OPERATOR_ACCESS_TEMPLATE_NAME,
		category,
		language: OPERATOR_ACCESS_TEMPLATE_LANGUAGE,
		parameter_format: "named",
		components: [
			{ type: "HEADER", format: "IMAGE", example: { header_handle: [headerHandle] } },
			{
				type: "BODY",
				text: OPERATOR_ACCESS_TEMPLATE_BODY_TEXT,
				example: {
					body_text_named_params: [
						{ param_name: OPERATOR_ACCESS_PARAM_NAMES.operadorNome, example: SAMPLE.operatorFirstName },
						{ param_name: OPERATOR_ACCESS_PARAM_NAMES.organizacaoNome, example: SAMPLE.organizationName },
						{ param_name: OPERATOR_ACCESS_PARAM_NAMES.senhaOperador, example: SAMPLE.password },
					],
				},
			},
			{ type: "FOOTER", text: OPERATOR_ACCESS_TEMPLATE_FOOTER_TEXT },
		],
	};
}

async function main() {
	const isDryRun = process.argv.includes("--dry-run");
	const category = readCategory();

	const headerPngBuffer = await renderSampleHeaderPng();
	await mkdir(path.dirname(SAMPLE_HEADER_OUTPUT_PATH), { recursive: true });
	await writeFile(SAMPLE_HEADER_OUTPUT_PATH, headerPngBuffer);
	console.log(`[INFO] Amostra do cabeçalho salva em: ${SAMPLE_HEADER_OUTPUT_PATH}`);

	if (isDryRun) {
		console.log("[DRY-RUN] Nenhuma chamada à Meta foi feita. Payload que seria enviado:");
		console.log(JSON.stringify(buildTemplatePayload("<header_handle:pendente>", category), null, 2));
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
		(template) => template.name === OPERATOR_ACCESS_TEMPLATE_NAME && template.language === OPERATOR_ACCESS_TEMPLATE_LANGUAGE,
	);
	if (existing) {
		console.log(JSON.stringify({ created: false, reason: "Template já existe.", template: existing }, null, 2));
		return;
	}

	const { headerHandle } = await uploadTemplateMediaToMeta({
		appId,
		accessToken,
		fileBuffer: headerPngBuffer,
		fileName: `${OPERATOR_ACCESS_TEMPLATE_NAME}.png`,
		fileType: "image/png",
	});
	const created = await createMetaWhatsappTemplate({
		accessToken,
		whatsappBusinessAccountId,
		payload: buildTemplatePayload(headerHandle, category),
	});
	console.log(JSON.stringify({ created: true, template: created }, null, 2));
}

void main().catch((error) => {
	console.error("[CREATE_OPERATOR_ACCESS_TEMPLATE_ERROR]", error instanceof Error ? error.message : error);
	process.exit(1);
});
