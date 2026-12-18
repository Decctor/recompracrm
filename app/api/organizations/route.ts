import { syncControlLifecycleSafely } from "@/lib/control/sync";
import { waitUntil } from "@vercel/functions";
import {
	DEFAULT_ORGANIZATION_CONFIGURATION_DEFAULTS,
	DEFAULT_ORGANIZATION_CONFIGURATION_PREFERENCES,
	DEFAULT_ORGANIZATION_CONFIGURATION_RESOURCES,
	DEFAULT_ORGANIZATION_OWNER_PERMISSIONS,
	DEFAULT_ORGANIZATION_RFM_CONFIG,
	FREE_TRIAL_ADDONS,
	FREE_TRIAL_DURATION_DAYS,
	type TSubscriptionBasePlanKey,
} from "@/config";
import {
	buildOrganizationAccountingDefaults,
	buildOrganizationPaymentMethodDefaults,
	RecompraCRMDefaultAccountCharts,
	RecompraCRMDefaultFinancialAccounts,
	type TOnboardingAccountChartNode,
	type TOnboardingFinancialAccountNode,
} from "@/config/onboarding";
import { captureServerEvent } from "@/lib/analytics/posthog-server";
import { appApiHandler } from "@/lib/app-api";
import { getCurrentSessionUncached } from "@/lib/authentication/session";
import { getDealWithAvailableLicense, linkOrganizationToDeal } from "@/lib/deals";
import { resolveSubscriptionEntitlements } from "@/lib/subscriptions/entitlements";
import { getDefaultFinancialAccountConfiguration } from "@/lib/finances/financial-account-configuration";
import type { TAuthUserSession } from "@/lib/authentication/types";
import {
	OrganizationConfigurationSchema,
	OrganizationDefaultsSchema,
	OrganizationSchema,
	OrganizationSlugCreateInputSchema,
} from "@/schemas/organizations";
import { db } from "@/services/drizzle";
import {
	authSessions,
	accountsCharts,
	financialAccounts,
	organizationMembers,
	organizations,
	platformPartnerReferrals,
	sellers,
	utils,
} from "@/services/drizzle/schema";
import { eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { generateOrganizationPoiQrCodes } from "@/lib/organizations/poi-qr-codes";
import { isValidOrganizationSlug, ORGANIZATION_SLUG_INVALID_MESSAGE } from "@/lib/organizations/slug";
import { generateOperatorPassword } from "@/lib/sellers/operator-access/password-generator";
import { getUniqueOrganizationSlug, isOrganizationSlugTaken } from "@/lib/organizations/slug-server";
import { type NextRequest, NextResponse } from "next/server";
import z from "zod";
import { getActivePlatformPartnerByCode, normalizeIndicadorCodigo } from "@/lib/platform-partnerships/attribution";
import { PLATFORM_PARTNER_COOKIE_NAME } from "@/lib/platform-partnerships/constants";
import { ACQUISITION_COOKIE_NAME, parseAcquisitionTouch } from "@/lib/acquisition/first-touch";
import type { TOrganizationAcquisition } from "@/schemas/acquisition";

export const CreateOrganizationInputSchema = z.object({
	organization: OrganizationSchema.omit({
		dataInsercao: true,
		autorId: true,
		configuracao: true,
		poiQrCodeKioskDataUrl: true,
		poiQrCodeMobileDataUrl: true,
		poiConfirmacaoValorObrigatoria: true,
		dataOnboardingConclusao: true,
	}).extend({
		// O endereço da loja é opcional no cadastro: sem um válido, o servidor gera a partir do nome.
		slug: OrganizationSlugCreateInputSchema,
	}),
	// Toda organização nasce em período de teste; a assinatura paga é contratada depois, pelo
	// checkout (app/api/integrations/stripe/generate-checkout). O valor só escolhe o plano-base do teste.
	subscription: z.enum(["FREE-TRIAL", "FREE-TRIAL-ERP"]).optional().nullable(),
	indicadorCodigo: z.string({ invalid_type_error: "Tipo invalido para o codigo de indicacao." }).optional().nullable(),
});

export type TCreateOrganizationInputSchema = z.infer<typeof CreateOrganizationInputSchema>;

async function seedDefaultAccountCharts({
	tx,
	organizationId,
	nodes,
	parentId = null,
	accountIdsByKey,
}: {
	tx: Parameters<Parameters<typeof db.transaction>[0]>[0];
	organizationId: string;
	nodes: TOnboardingAccountChartNode[];
	parentId?: string | null;
	accountIdsByKey: Map<string, string>;
}) {
	for (const node of nodes) {
		const [createdAccount] = await tx
			.insert(accountsCharts)
			.values({
				organizacaoId: organizationId,
				nome: node.nome,
				codigo: node.codigo,
				natureza: node.natureza,
				idContaPai: parentId,
			})
			.returning({ id: accountsCharts.id });

		const createdAccountId = createdAccount?.id;
		if (!createdAccountId) throw new createHttpError.InternalServerError("Oops, houve um erro desconhecido ao criar plano de contas.");

		accountIdsByKey.set(node.key, createdAccountId);

		if (node.children?.length) {
			await seedDefaultAccountCharts({
				tx,
				organizationId,
				nodes: node.children,
				parentId: createdAccountId,
				accountIdsByKey,
			});
		}
	}
}

async function seedDefaultFinancialAccounts({
	tx,
	organizationId,
	nodes,
	accountIdsByKey,
	financialAccountIdsByKey,
}: {
	tx: Parameters<Parameters<typeof db.transaction>[0]>[0];
	organizationId: string;
	nodes: TOnboardingFinancialAccountNode[];
	accountIdsByKey: Map<string, string>;
	financialAccountIdsByKey: Map<string, string>;
}) {
	for (const node of nodes) {
		const [createdFinancialAccount] = await tx
			.insert(financialAccounts)
			.values({
				organizacaoId: organizationId,
				nome: node.nome,
				descricao: node.descricao,
				tipo: node.tipo,
				moeda: node.moeda,
				ativo: node.ativo,
				contaContabilId: node.contaContabilKey ? (accountIdsByKey.get(node.contaContabilKey) ?? null) : null,
				saldoInicial: node.saldoInicial,
				dataSaldoInicial: new Date(),
				configuracao: getDefaultFinancialAccountConfiguration(node.tipo),
			})
			.returning({ id: financialAccounts.id });

		const createdFinancialAccountId = createdFinancialAccount?.id;
		if (!createdFinancialAccountId) {
			throw new createHttpError.InternalServerError("Oops, houve um erro desconhecido ao criar conta financeira.");
		}

		financialAccountIdsByKey.set(node.key, createdFinancialAccountId);
	}
}

async function getOrganization({ session }: { session: TAuthUserSession }) {
	const userOrgId = session.membership?.organizacao.id;
	if (!userOrgId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const organization = await db.query.organizations.findFirst({
		where: (fields, { eq }) => eq(fields.id, userOrgId),
		with: {
			autor: {
				columns: {
					id: true,
					nome: true,
					avatarUrl: true,
				},
			},
			membros: {
				with: {
					usuario: {
						columns: {
							id: true,
							nome: true,
							avatarUrl: true,
						},
					},
				},
			},
		},
	});
	if (!organization) throw new createHttpError.NotFound("Organização não encontrada.");
	return {
		data: organization,
		message: "Organização encontrada com sucesso.",
	};
}
export type TGetOrganizationOutput = Awaited<ReturnType<typeof getOrganization>>;

async function getOrganizationRoute(_request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");

	const result = await getOrganization({ session: session });
	return NextResponse.json(result);
}
export const GET = appApiHandler({
	GET: getOrganizationRoute,
});
// This route must be called at the end of the onboarding process
async function createOrganization({
	input,
	session,
	indicadorOrigem,
	aquisicao,
}: {
	input: TCreateOrganizationInputSchema;
	session: TAuthUserSession;
	indicadorOrigem?: "MANUAL" | "BACKEND_COOKIE";
	// Primeiro toque do navegador de quem cria a organização (cookie `recompra_aquisicao`).
	aquisicao?: TOrganizationAcquisition | null;
}) {
	const { organization, subscription } = input;
	const sessionUser = session.user;
	const indicadorCodigo = input.indicadorCodigo ? normalizeIndicadorCodigo(input.indicadorCodigo) : null;
	const indicadorPartner = indicadorCodigo ? await getActivePlatformPartnerByCode(indicadorCodigo) : null;
	if (indicadorCodigo && !indicadorPartner) throw new createHttpError.BadRequest("Codigo de indicacao invalido.");

	console.log("[INFO] [CREATE_ORGANIZATION] Starting the organization onboarding conclusion process:", JSON.stringify(input, null, 2));

	// Endereço público da loja: usa o escolhido no onboarding como base e resolve
	// colisões com sufixo — a unicidade é garantida aqui, não no cliente.
	const organizationSlug = await getUniqueOrganizationSlug({ base: organization.slug || organization.nome });

	// Pré-Stripe: grava apenas dados locais em uma transação curta.
	const { createdOrgId: insertedOrgId, organizationDefaults } = await db.transaction(async (tx) => {
		// 1. Insert organization first
		const [createdOrgResponse] = await tx
			.insert(organizations)
			.values({
				...organization,
				slug: organizationSlug,
				configuracao: {
					recursos: DEFAULT_ORGANIZATION_CONFIGURATION_RESOURCES,
					preferencias: DEFAULT_ORGANIZATION_CONFIGURATION_PREFERENCES,
					defaults: DEFAULT_ORGANIZATION_CONFIGURATION_DEFAULTS,
				},
				// Registro de vendas do POI é config explícita (D8). Org nova nasce sem integração,
				// então o POI registra — mesmo comportamento de antes, agora como dado.
				poiConfiguracao: organization.poiConfiguracao ?? { vendas: { registroAtivo: true } },
				autorId: sessionUser.id,
				aquisicao: aquisicao ?? null,
			})
			.returning({ id: organizations.id });

		const createdOrgId = createdOrgResponse?.id;
		if (!createdOrgId) throw new createHttpError.InternalServerError("Oops, houve um erro desconhecido ao criar organização.");

		console.log("[INFO] [CREATE_ORGANIZATION] Organization created successfully with ID:", createdOrgId);
		const organizationPoiQrCodes = await generateOrganizationPoiQrCodes({ orgId: createdOrgId });

		await tx
			.update(organizations)
			.set({
				...organizationPoiQrCodes,
			})
			.where(eq(organizations.id, createdOrgId));

		const accountIdsByKey = new Map<string, string>();
		await seedDefaultAccountCharts({
			tx,
			organizationId: createdOrgId,
			nodes: RecompraCRMDefaultAccountCharts,
			accountIdsByKey,
		});

		const financialAccountIdsByKey = new Map<string, string>();
		await seedDefaultFinancialAccounts({
			tx,
			organizationId: createdOrgId,
			nodes: RecompraCRMDefaultFinancialAccounts,
			accountIdsByKey,
			financialAccountIdsByKey,
		});

		const organizationDefaults = {
			contabilidade: buildOrganizationAccountingDefaults(accountIdsByKey),
			pagamentos: buildOrganizationPaymentMethodDefaults(financialAccountIdsByKey),
		};
		await tx
			.update(organizations)
			.set({
				configuracao: {
					recursos: DEFAULT_ORGANIZATION_CONFIGURATION_RESOURCES,
					preferencias: DEFAULT_ORGANIZATION_CONFIGURATION_PREFERENCES,
					defaults: organizationDefaults,
				},
			})
			.where(eq(organizations.id, createdOrgId));

		// 2. Inserting the organization member
		await tx.insert(organizationMembers).values({
			usuarioId: sessionUser.id,
			organizacaoId: createdOrgId,
			permissoes: DEFAULT_ORGANIZATION_OWNER_PERMISSIONS,
		});

		if (indicadorPartner && indicadorCodigo) {
			await tx.insert(platformPartnerReferrals).values({
				partnerId: indicadorPartner.id,
				organizacaoId: createdOrgId,
				usuarioId: sessionUser.id,
				codigoUsado: indicadorCodigo,
				origem: indicadorOrigem ?? "MANUAL",
				status: "ORGANIZACAO_CRIADA",
				dataCaptura: null,
				metadata: {
					source: "ORGANIZATION_ONBOARDING",
				},
			});
		}

		// 3. Inserting org default seller
		await tx.insert(sellers).values({
			organizacaoId: createdOrgId,
			ativo: true,
			nome: sessionUser.nome,
			identificador: sessionUser.nome,
			telefone: sessionUser.telefone,
			email: sessionUser.email,
			avatarUrl: sessionUser.avatarUrl,
			senhaOperador: await generateOperatorPassword({ executor: tx, organizacaoId: createdOrgId }),
		});
		// 4. Inserting org default RFM Config to avoid "blank canvas" paralysis
		await tx.insert(utils).values({
			organizacaoId: createdOrgId,
			identificador: "CONFIG_RFM",
			valor: DEFAULT_ORGANIZATION_RFM_CONFIG,
		});

		// The default cashback program and campaigns are no longer seeded here — they are
		// configured explicitly by the dedicated onboarding stages (cashback-config and
		// campaigns-config), which also seed the per-org message templates the campaigns reference.

		// Define organização ativa logo após criação local para evitar sessão órfã em falhas externas.
		await tx
			.update(authSessions)
			.set({
				organizacaoAtivaId: createdOrgId,
			})
			.where(eq(authSessions.id, session.session.id));

		return {
			createdOrgId,
			organizationDefaults,
		};
	});

	// 6. Process subscription
	// Deal (multi-licença): se o usuário é obtentor de um deal ATIVO com licença disponível,
	// a organização nasce vinculada ao deal — sem trial e sem checkout próprio. O claim por
	// email (deals criados antes do comprador ter conta) acontece dentro desta checagem.
	const availableDealLicense = await getDealWithAvailableLicense({ userId: sessionUser.id, email: sessionUser.email });

	try {
		await captureServerEvent({
			distinctId: sessionUser.id,
			event: "onboarding_organization_created",
			properties: {
				organization_id: insertedOrgId,
				subscription: availableDealLicense ? `DEAL-${availableDealLicense.deal.planoBase}` : (subscription ?? "FREE-TRIAL"),
			},
		});
	} catch (error) {
		console.error("[WARN] [CREATE_ORGANIZATION] Falha ao capturar evento onboarding_organization_created:", error);
	}

	if (availableDealLicense) {
		const { deal, licencasUtilizadas } = availableDealLicense;
		console.log("[INFO] [CREATE_ORGANIZATION] Deal license available. Linking organization to deal.", {
			organizationId: insertedOrgId,
			dealId: deal.id,
			licencasUtilizadas,
			quantidadeLicencas: deal.quantidadeLicencas,
		});
		await linkOrganizationToDeal({ organizationId: insertedOrgId, deal });

		return {
			data: {
				insertedId: insertedOrgId,
				redirectTo: "/dashboard",
			},
			message: `Organização criada com sucesso! Licença ${licencasUtilizadas + 1} de ${deal.quantidadeLicencas} do seu plano utilizada.`,
		};
	}

	console.log("[INFO] [CREATE_ORGANIZATION] Free trial selected. Defining free trial period.");
	const periodoTesteInicio = new Date();
	const periodoTesteFim = new Date();
	periodoTesteFim.setDate(periodoTesteFim.getDate() + FREE_TRIAL_DURATION_DAYS);

	// O teste abre o plano-base escolhido com os adicionais de teste (FREE_TRIAL_ADDONS). O que
	// fica depois dele é o que o lojista contratar: o webhook reescreve os recursos a partir dos
	// itens da assinatura.
	const trialPlan: TSubscriptionBasePlanKey = subscription === "FREE-TRIAL-ERP" ? "CRM_ERP" : "CRM";
	const freeTrialConfig = resolveSubscriptionEntitlements({ basePlan: trialPlan, addons: FREE_TRIAL_ADDONS });
	await db.transaction(async (tx) => {
		await tx
			.update(organizations)
			.set({
				configuracao: {
					recursos: freeTrialConfig,
					preferencias: {
						...DEFAULT_ORGANIZATION_CONFIGURATION_PREFERENCES,
						rastreamentoEstoque: freeTrialConfig.erp.acesso === true,
					},
					defaults: organizationDefaults,
				},
				periodoTesteInicio,
				periodoTesteFim,
				assinaturaPlano: trialPlan,
				assinaturaAdicionais: FREE_TRIAL_ADDONS,
			})
			.where(eq(organizations.id, insertedOrgId));
	});

	console.log("[INFO] [CREATE_ORGANIZATION] Free trial period defined successfully.");

	// Founder notification, owner welcome message and the `onboarding_completed` event are
	// fired by the onboarding completion endpoint (POST /api/organizations/onboarding), not here —
	// the org is created at stage 1 but the onboarding is only "done" once the user concludes it.

	return {
		data: {
			insertedId: insertedOrgId,
			redirectTo: "/dashboard",
		},
		message: "Organização criada com sucesso! Período de teste iniciado.",
	};
}

export type TCreateOrganizationOutput = Awaited<ReturnType<typeof createOrganization>>;

async function createOrganizationRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");

	const payload = await request.json();
	const rawIndicadorCodigo = typeof payload?.indicadorCodigo === "string" && payload.indicadorCodigo.trim() ? payload.indicadorCodigo : null;
	const cookieIndicadorCodigo = request.cookies.get(PLATFORM_PARTNER_COOKIE_NAME)?.value ?? null;
	const indicadorCodigo = rawIndicadorCodigo ?? cookieIndicadorCodigo;
	const indicadorOrigem = rawIndicadorCodigo ? "MANUAL" : cookieIndicadorCodigo ? "BACKEND_COOKIE" : undefined;
	const input = CreateOrganizationInputSchema.parse({
		...payload,
		indicadorCodigo,
	});

	const aquisicao = parseAcquisitionTouch(request.cookies.get(ACQUISITION_COOKIE_NAME)?.value);

	const result = await createOrganization({ input, session: session, indicadorOrigem, aquisicao });
	// A organização nasce no Control (Funil Comercial + Sucesso do Cliente) depois da resposta.
	waitUntil(syncControlLifecycleSafely(result.data.insertedId));

	return NextResponse.json(result);
}

const UpdateOrganizationConfigSchema = z
	.object({
		preferencias: OrganizationConfigurationSchema.shape.preferencias.partial().optional(),
		defaults: OrganizationDefaultsSchema.partial().optional(),
	})
	.optional();

/**
 * O que a própria loja pode gravar na sua organização. Lista explícita, não `omit`: uma coluna nova
 * nasce fora daqui. Assinatura, adicionais, consultoria, integrações (tokens incluídos) e fiscal têm
 * rota e regra próprias — a de admin, o webhook do Stripe, a de cada integração, a do fiscal — e
 * gravá-los por aqui pularia a validação e a permissão de cada uma.
 */
const OrganizationStoreEditableSchema = OrganizationSchema.pick({
	nome: true,
	cnpj: true,
	slug: true,
	logoUrl: true,
	telefone: true,
	email: true,
	localizacaoCep: true,
	localizacaoEstado: true,
	localizacaoCidade: true,
	localizacaoBairro: true,
	localizacaoLogradouro: true,
	localizacaoNumero: true,
	localizacaoComplemento: true,
	atuacaoNicho: true,
	atuacaoCanais: true,
	tamanhoBaseClientes: true,
	plataformasUtilizadas: true,
	dadosViaPDI: true,
	origemDadosPadrao: true,
	corPrimaria: true,
	corPrimariaForeground: true,
	corSecundaria: true,
	corSecundariaForeground: true,
	poiConfirmacaoValorObrigatoria: true,
	poiConfiguracao: true,
});

const UpdateOrganizationInputSchema = z.object({
	// Opcional: uma seção de configurações que só edita `configuracao` não tem por que enviar um
	// objeto vazio de campos raiz só para satisfazer o schema.
	organization: OrganizationStoreEditableSchema.partial().optional(),
	configuracao: UpdateOrganizationConfigSchema,
});
export type TUpdateOrganizationInput = z.infer<typeof UpdateOrganizationInputSchema>;

async function updateOrganization({ input, session }: { input: TUpdateOrganizationInput; session: TAuthUserSession }) {
	const userOrgId = session.membership?.organizacao.id;
	if (!userOrgId) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	const { organization, configuracao } = input;
	console.log("[INFO] [UPDATE_ORGANIZATION] Updating organization:", JSON.stringify(organization, null, 2));

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let updatePayload: Record<string, any> = { ...organization };

	// Endereço da loja: normaliza, valida (formato + reservados) e garante unicidade.
	// `null` não limpa o slug — remover o endereço não é uma operação suportada aqui.
	if (organization?.slug === null) {
		delete updatePayload.slug;
	} else if (typeof organization?.slug === "string") {
		const normalizedSlug = organization.slug.trim().toLowerCase();
		if (!isValidOrganizationSlug(normalizedSlug)) throw new createHttpError.BadRequest(ORGANIZATION_SLUG_INVALID_MESSAGE);
		if (await isOrganizationSlugTaken({ slug: normalizedSlug, excludeOrgId: userOrgId })) {
			throw new createHttpError.Conflict("Este endereço já está em uso por outra organização.");
		}
		updatePayload.slug = normalizedSlug;
	}

	if (configuracao) {
		const currentOrg = await db.query.organizations.findFirst({
			where: eq(organizations.id, userOrgId),
			columns: { configuracao: true },
		});
		if (!currentOrg) throw new createHttpError.NotFound("Organização não encontrada.");

		const currentConfig = currentOrg.configuracao;
		const mergedConfig = {
			...currentConfig,
			preferencias: configuracao.preferencias ? { ...currentConfig.preferencias, ...configuracao.preferencias } : currentConfig.preferencias,
			defaults: configuracao.defaults
				? {
						contabilidade: configuracao.defaults.contabilidade
							? { ...currentConfig.defaults.contabilidade, ...configuracao.defaults.contabilidade }
							: currentConfig.defaults.contabilidade,
						pagamentos: configuracao.defaults.pagamentos
							? { ...currentConfig.defaults.pagamentos, ...configuracao.defaults.pagamentos }
							: currentConfig.defaults.pagamentos,
					}
				: currentConfig.defaults,
		};
		updatePayload = { ...updatePayload, configuracao: mergedConfig };
	}

	// Sem nada para gravar o UPDATE sairia sem SET e estouraria no driver.
	if (Object.keys(updatePayload).length === 0) throw new createHttpError.BadRequest("Nenhum dado informado para atualizar a organização.");

	const updatedOrganization = await db
		.update(organizations)
		.set(updatePayload)
		.where(eq(organizations.id, userOrgId))
		.returning({ id: organizations.id });

	const updatedOrganizationId = updatedOrganization[0]?.id;
	if (!updatedOrganizationId) throw new createHttpError.InternalServerError("Oops, houve um erro desconhecido ao atualizar organização.");

	return {
		data: {
			updatedId: updatedOrganizationId,
		},
		message: "Organização atualizada com sucesso.",
	};
}
export type TUpdateOrganizationOutput = Awaited<ReturnType<typeof updateOrganization>>;

async function updateOrganizationRoute(request: NextRequest) {
	const session = await getCurrentSessionUncached();
	if (!session) throw new createHttpError.Unauthorized("Você não está autenticado.");
	if (!session.membership) throw new createHttpError.Unauthorized("Você precisa estar vinculado a uma organização para acessar esse recurso.");
	// A tela esconde o "salvar" de quem não edita a empresa; a regra vale aqui, onde não dá para pular.
	if (!session.membership.permissoes.empresa.editar) throw new createHttpError.Forbidden("Você não possui permissão para editar a empresa.");

	const payload = await request.json();
	const input = UpdateOrganizationInputSchema.parse(payload);

	const result = await updateOrganization({ input, session: session });

	return NextResponse.json(result);
}
export const POST = appApiHandler({
	POST: createOrganizationRoute,
});
export const PUT = appApiHandler({
	PUT: updateOrganizationRoute,
});
