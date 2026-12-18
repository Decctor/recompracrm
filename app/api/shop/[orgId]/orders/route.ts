import { validateShopOnlinePayment } from "@/lib/shop/online-payment";
import { PaymentChargePayerSchema } from "@/schemas/payment-charges";
import { buildPaymentChargePublicUrl } from "@/lib/payment-charges/tokens";
import { normalizeCouponGiftItem, roundCouponGiftCurrency } from "@/lib/coupons/gift-pricing";
import { getCashbackRedemptionRuleViolation } from "@/lib/cashback/client-position";
import { getCashbackRedemptionBlockReason } from "@/lib/cashback/redemption-policy";
import { appApiHandler } from "@/lib/app-api";
import { recomputeClientDuplicatesSafely } from "@/lib/clients/duplicates";
import { getAvailableCouponsForClient } from "@/lib/coupons/availability";
import { type TCouponCartItem, evaluateCouponAgainstCart } from "@/lib/coupons/engine";
import { hasAppliedCouponValuesDrifted, readAppliedCouponWaivedDeliveryFee, resolveAppliedCouponValues } from "@/lib/coupons/free-shipping";
import { formatPhoneAsBase } from "@/lib/formatting";
import { resolvePaymentFinancialAccounts } from "@/lib/payments";
import { resolveCatalogOrderItem, type TResolvedCatalogOrderItem } from "@/lib/products/resolve-catalog-order-item";
import { processSaleConfirmation } from "@/lib/sales/sale-processing";
import {
  admitSaleRewardRedemptions,
  buildRewardSaleItemsValues,
  buildSaleRewardDraftSnapshot,
  resolveRewardRedemptionLinesInput,
  sumAdmittedRewardsCost,
  sumAdmittedRewardsSaleValue,
  toSaleRewardRedemptionInputs,
} from "@/lib/sales/sale-reward-redemption";
import { resolveOrderFieldAnswers, selectOrderFieldsForModality } from "@/lib/custom-fields/order-fields";
import { loadOrderFields, saveSaleCustomFieldValues } from "@/lib/custom-fields/sale-values";
import { getShopCatalogProducts } from "@/lib/shop/catalog";
import { getShopAvailability } from "@/lib/shop/availability";
import { normalizeShopSettingsConfiguration, resolveShopDeliveryFee } from "@/lib/shop/config";
import { isValidCpfCnpj } from "@/lib/validation";
import type { TAppliedCoupon } from "@/schemas/coupons";
import { CreateShopOrderInputSchema, type TShopDraftMetadata } from "@/schemas/shop";
import { db } from "@/services/drizzle";
import { cashbackProgramBalances, clientLocations, clients, saleItemModifiers, saleItems, sales, shopOrderRequests } from "@/services/drizzle/schema";
import { and, count, eq } from "drizzle-orm";
import createHttpError from "http-errors";
import { type NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";

function extractOrgId(pathname: string) {
  return pathname.split("/")[3];
}

function hashShopOrderPayload(input: ReturnType<typeof CreateShopOrderInputSchema.parse>) {
  // A mesma cesta de recompensas em ordem diferente é o mesmo pedido: normaliza antes de hashear.
  const recompensas = resolveRewardRedemptionLinesInput(input);
  const normalized = {
    ...input,
    // Keep offline request hashes compatible with checkouts submitted before online payments.
    pagamento: {
      ...input.pagamento,
      online: input.pagamento.online || undefined,
      email: input.pagamento.online ? input.pagamento.email : undefined,
    },
    recompensaResgate: undefined,
    // Sem respostas, a chave sai do hash: um retry de um checkout anterior às perguntas do pedido
    // (sem o campo, que o parse completa com []) continua sendo o mesmo pedido.
    customFieldAnswers: input.customFieldAnswers?.length ? input.customFieldAnswers : undefined,
    recompensasResgate: recompensas
      ? [...recompensas]
          .map((line) => ({ recompensaId: line.recompensaId, programaId: line.programaId ?? null, quantidade: line.quantidade ?? 1 }))
          .sort((a, b) => a.recompensaId.localeCompare(b.recompensaId))
      : undefined,
  };
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

function hashPublicAccessToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function getPublicOrderNumber(saleId: string) {
  return saleId.slice(0, 8).toUpperCase();
}

const SHOP_ORDER_PUBLIC_TOKEN_CONFLICT_MESSAGE =
  "Este pedido foi alterado após uma tentativa anterior. Tente enviar novamente.";

function getShopPaymentDescription(method: ReturnType<
    typeof CreateShopOrderInputSchema.parse
  >["pagamento"]["metodo"]) {
  const labels = {
    DINHEIRO: "Dinheiro",
    PIX: "PIX",
    CARTAO_DEBITO: "Cartão de débito",
    CARTAO_CREDITO: "Cartão de crédito",
  } as const;
  return labels[method];
}

// A conta do item (variante, regras de grupo, preço das opções) é a mesma da comanda e vive em
// lib/products/resolve-catalog-order-item.ts; o catálogo da loja já chega projetado para o canal.
type CalculatedItem = TResolvedCatalogOrderItem & { chave?: string | null };

async function getOrCreateShopClient({
  orgId,
  nome,
  cpfCnpj,
  telefone,
  entregaModalidade,
}: {
  orgId: string;
  nome?: string | null;
  cpfCnpj?: string | null;
  telefone: string;
  entregaModalidade: "RETIRADA" | "ENTREGA";
}) {
  const telefoneBase = formatPhoneAsBase(telefone);
  if (!telefoneBase) throw new createHttpError.BadRequest("Telefone inválido.");
  const cpfCnpjInformado = cpfCnpj?.replace(/\D/g, "") || null;
  const identificacaoFiscalObrigatoria = entregaModalidade === "ENTREGA";

  const existingClient = await db.query.clients.findFirst({
    where: (fields, { and, eq }) => and(eq(fields.organizacaoId, orgId), eq(fields.telefoneBase, telefoneBase)),
  });
  if (existingClient) {
    if (
      !identificacaoFiscalObrigatoria ||
      isValidCpfCnpj(existingClient.cpfCnpj ?? "")
    )
      return existingClient;
    if (!cpfCnpjInformado || !isValidCpfCnpj(cpfCnpjInformado)) {
      throw new createHttpError.BadRequest("Informe um CPF ou CNPJ válido para o destinatário da entrega.");
    }

    const [updatedClient] = await db
      .update(clients)
      .set({ cpfCnpj: cpfCnpjInformado })
      .where(and(eq(clients.id, existingClient.id), eq(clients.organizacaoId, orgId)))
      .returning();
    if (!updatedClient) throw new createHttpError.InternalServerError("Erro ao atualizar a identificação fiscal do cliente.");
    return updatedClient;
  }

  if (!nome?.trim())
    throw new createHttpError.BadRequest("Nome do cliente não informado.");
  if (identificacaoFiscalObrigatoria &&
    (!cpfCnpjInformado || !isValidCpfCnpj(cpfCnpjInformado))) {
    throw new createHttpError.BadRequest("Informe um CPF ou CNPJ válido para o destinatário da entrega.");
  }

  const [inserted] = await db
    .insert(clients)
    .values({
      organizacaoId: orgId,
      nome: nome.trim(),
      cpfCnpj: identificacaoFiscalObrigatoria ? cpfCnpjInformado : null,
      telefone,
      telefoneBase,
      email: "",
      canalAquisicao: "LOJA DIGITAL",
    })
    .returning();
  if (!inserted)
    throw new createHttpError.InternalServerError("Erro ao criar cliente.");
  await recomputeClientDuplicatesSafely({
    organizacaoId: orgId,
    clienteId: inserted.id,
  });
  return inserted;
}

async function createDeliveryLocation({
  orgId,
  clientId,
  address,
}: {
  orgId: string;
  clientId: string;
  address: NonNullable<
    ReturnType<typeof CreateShopOrderInputSchema.parse>["entrega"]["endereco"]
  >;
}) {
  const existing = await db.query.clientLocations.findFirst({
    where: (fields, { and, eq }) =>
      and(
        eq(fields.organizacaoId, orgId),
        eq(fields.clienteId, clientId),
        eq(fields.localizacaoLogradouro, address.localizacaoLogradouro ?? ""),
        eq(fields.localizacaoNumero, address.localizacaoNumero ?? ""),
        eq(fields.localizacaoCidade, address.localizacaoCidade ?? ""),
      ),
  });
  if (existing) return existing;

  const [inserted] = await db
    .insert(clientLocations)
    .values({
      organizacaoId: orgId,
      clienteId: clientId,
      titulo: address.titulo || "Entrega loja digital",
      localizacaoCep: address.localizacaoCep ?? null,
      localizacaoEstado: address.localizacaoEstado ?? null,
      localizacaoCidade: address.localizacaoCidade ?? null,
      localizacaoBairro: address.localizacaoBairro ?? null,
      localizacaoLogradouro: address.localizacaoLogradouro ?? null,
      localizacaoNumero: address.localizacaoNumero ?? null,
      localizacaoComplemento: address.localizacaoComplemento ?? null,
    })
    .returning();
  if (!inserted) throw new createHttpError.InternalServerError("Erro ao criar localização de entrega.");
  return inserted;
}

async function validateCashbackRequest({
  orgId,
  clientId,
  saleSubtotal,
  requestedValue,
}: {
  orgId: string;
  clientId: string;
  saleSubtotal: number;
  requestedValue: number;
}) {
  if (requestedValue <= 0) return { programId: null };

  const program = await db.query.cashbackPrograms.findFirst({
    where: (fields, { and, eq }) =>
      and(eq(fields.organizacaoId, orgId), eq(fields.ativo, true)),
  });
  if (!program) throw new createHttpError.BadRequest("Programa de cashback não encontrado.");
  if (!program.modalidadeDescontosPermitida) throw new createHttpError.BadRequest("Resgate de cashback não permitido para esta loja.");
  const surfaceBlockReason = getCashbackRedemptionBlockReason({
    program,
    surface: "LOJA_DIGITAL",
  });
  if (surfaceBlockReason)
    throw new createHttpError.Forbidden(surfaceBlockReason);

  const balance = await db.query.cashbackProgramBalances.findFirst({
    where: and(
      eq(cashbackProgramBalances.organizacaoId, orgId),
      eq(cashbackProgramBalances.clienteId, clientId),
      eq(cashbackProgramBalances.programaId, program.id),
    ),
  });
  const available = balance?.saldoValorDisponivel ?? 0;
  if (available < requestedValue)
    throw new createHttpError.BadRequest("Saldo insuficiente.");

  const ruleViolation = getCashbackRedemptionRuleViolation({
    program,
    redemptionValue: requestedValue,
    valueBeforeCashback: saleSubtotal,
    terminology: program.terminologia,
  });
  if (ruleViolation) throw new createHttpError.BadRequest(ruleViolation);

  return { programId: program.id };
}

async function validateCouponRequest({
  orgId,
  clientId,
  appliedCoupon,
  calculatedItems,
  entregaModalidade,
  comprasAnterioresConfirmadas,
  taxaEntrega,
}: {
  orgId: string;
  clientId: string;
  appliedCoupon: TAppliedCoupon | null | undefined;
  calculatedItems: CalculatedItem[];
  entregaModalidade: "RETIRADA" | "ENTREGA";
  comprasAnterioresConfirmadas: number;
  // Taxa que o pedido pagaria sem cupom, resolvida pelo servidor: é ela que o frete grátis isenta.
  taxaEntrega: number;
}): Promise<TAppliedCoupon | null> {
  if (!appliedCoupon) return null;

  const availableCoupons = await getAvailableCouponsForClient({
    organizacaoId: orgId,
    clienteId: clientId,
    surface: "LOJA_DIGITAL",
  });
  const coupon = availableCoupons.find((item) => item.id === appliedCoupon.cupomId);
  if (!coupon) throw new createHttpError.BadRequest("Cupom não disponível para este cliente.");
  if (coupon.validacaoModo !== "AUTOMATICA") throw new createHttpError.BadRequest("Cupom de validação manual não pode ser usado na loja digital.");

  const cartItems: TCouponCartItem[] = calculatedItems.map((item, index) => ({
    chave: item.chave ?? String(index),
    valorUnitarioBase: item.valorUnitarioBase,
    valorDesconto: item.valorDesconto,
    produtoId: item.produtoId,
    produtoVarianteId: item.produtoVarianteId,
    grupo: item.grupo,
    quantidade: item.quantidade,
    valorVendaUnitario: item.valorUnitarioFinal,
  }));
  const evaluation = evaluateCouponAgainstCart({
    brinde: appliedCoupon.brinde,
    coupon,
    targets: coupon.alvos,
    cartItems,
    context: { entregaModalidade, comprasAnterioresConfirmadas, taxaEntrega },
  });
  if (!evaluation.elegivel) throw new createHttpError.BadRequest(`Cupom não elegível para este pedido: ${evaluation.motivo}`);
  // O motor é o autoritativo; o que o cliente declarou só serve para detectar carrinho desatualizado.
  const couponValues = resolveAppliedCouponValues(evaluation);
  if (hasAppliedCouponValuesDrifted(appliedCoupon, couponValues)) {
    throw new createHttpError.BadRequest("O desconto do cupom está desatualizado. Reaplique o cupom e tente novamente.");
  }

  return {
    brinde: appliedCoupon.brinde,
    cupomId: coupon.id,
    ...couponValues,
    codigo: coupon.codigo,
    titulo: coupon.titulo,
  };
}

async function getShopPaymentUrl(orgId: string, saleId: string) {
	const charge = await db.query.paymentCharges.findFirst({
		where: (fields, { and, eq }) => and(eq(fields.organizacaoId, orgId), eq(fields.vendaId, saleId), eq(fields.origem, "LOJA")),
		columns: { id: true },
	});
	return charge ? buildPaymentChargePublicUrl(charge.id) : null;
}

async function createShopOrder(request: NextRequest) {
  const orgId = extractOrgId(request.nextUrl.pathname);
  const body = await request.json();
  const input = CreateShopOrderInputSchema.parse(body);

  const [organization, settings] = await Promise.all([
    db.query.organizations.findFirst({
      where: (fields, { eq }) => eq(fields.id, orgId),
    }),
    db.query.shopSettings.findFirst({
      where: (fields, { eq }) => eq(fields.organizacaoId, orgId),
    }),
  ]);
  if (!organization)
    throw new createHttpError.NotFound("Organização não encontrada.");
  if (!settings || !settings.ativo)
    throw new createHttpError.NotFound("Loja digital indisponível.");

  const configuracoes = normalizeShopSettingsConfiguration(settings.configuracoes);
  const availability = getShopAvailability({
    ativo: settings.ativo,
    configuracoes,
  });
  if (availability.status !== "ABERTA") throw new createHttpError.BadRequest("Não estamos recebendo pedidos no momento.");
  if (
    input.entrega.modalidade === "RETIRADA" &&
    !configuracoes.atendimento.retirada.ativo
  )
    throw new createHttpError.BadRequest("Retirada não disponível.");
  if (
    input.entrega.modalidade === "ENTREGA" &&
    !configuracoes.atendimento.entrega.ativo
  )
    throw new createHttpError.BadRequest("Entrega não disponível.");

  // Perguntas do pedido (configuracoes.camposPedido): validadas antes de qualquer gravação, para
  // que uma resposta faltando recuse o pedido inteiro, nunca deixe uma venda pela metade.
  const orderFields = selectOrderFieldsForModality(
    await loadOrderFields({ organizacaoId: orgId, placements: configuracoes.camposPedido }),
    input.entrega.modalidade,
  );
  const orderFieldAnswerRows = resolveOrderFieldAnswers({ fields: orderFields, answers: input.customFieldAnswers });

  const payloadHash = hashShopOrderPayload(input);
  const publicAccessTokenHash = hashPublicAccessToken(input.publicAccessToken);
  const existingRequest = await db.query.shopOrderRequests.findFirst({
    where: (fields, { and, eq }) => and(eq(fields.organizacaoId, orgId), eq(fields.idempotencyKey, input.idempotencyKey)),
  });
  // Venda criada em uma tentativa anterior cuja confirmação falhou: retomada em vez de recriada.
  let resumeSaleId: string | null = null;
  if (existingRequest) {
    if (existingRequest.payloadHash !== payloadHash) throw new createHttpError.Conflict("A chave de idempotência já foi usada com outro pedido.");
    if (existingRequest.status === "CONCLUIDO" && existingRequest.vendaId) {
      return NextResponse.json({
        data: {
          saleId: existingRequest.vendaId,
          orderNumber: getPublicOrderNumber(existingRequest.vendaId),
          publicAccessToken: input.publicAccessToken,
					paymentUrl: await getShopPaymentUrl(orgId, existingRequest.vendaId),
        },
        message: "Pedido enviado com sucesso.",
      });
    }
    if (existingRequest.status === "ERRO" && !existingRequest.vendaId) {
      await db
        .delete(shopOrderRequests)
        .where(eq(shopOrderRequests.id, existingRequest.id));
    } else if (existingRequest.status === "ERRO" && existingRequest.vendaId) {
      // A venda foi gravada mas a confirmação falhou depois do commit. Repetir do zero criaria
      // um segundo ORCAMENTO órfão e o token público colidiria — então a retomada confirma a
      // MESMA venda. Se a confirmação da tentativa anterior chegou a virar a venda (falha só no
      // pós-commit), o pedido na prática deu certo: conclui e responde sucesso.
      const existingSale = await db.query.sales.findFirst({
        where: (fields, { and, eq }) => and(eq(fields.id, existingRequest.vendaId as string), eq(fields.organizacaoId, orgId)),
        columns: { id: true, statusVenda: true },
      });
      if (!existingSale) throw new createHttpError.Conflict("Este pedido já está sendo processado. Aguarde e tente novamente.");
      if (existingSale.statusVenda !== "ORCAMENTO") {
        await db
          .update(shopOrderRequests)
          .set({ status: "CONCLUIDO", erro: null })
          .where(eq(shopOrderRequests.id, existingRequest.id));
        return NextResponse.json({
          data: {
            saleId: existingSale.id,
            orderNumber: getPublicOrderNumber(existingSale.id),
            publicAccessToken: input.publicAccessToken,
						paymentUrl: await getShopPaymentUrl(orgId, existingSale.id),
          },
          message: "Pedido enviado com sucesso.",
        });
      }
      resumeSaleId = existingSale.id;
    } else {
      throw new createHttpError.Conflict("Este pedido já está sendo processado. Aguarde e tente novamente.");
    }
  }

  const existingPublicTokenRequest = await db.query.shopOrderRequests.findFirst({
      where: (fields, { eq }) =>
        eq(fields.publicAccessTokenHash, publicAccessTokenHash),
    });
  // Na retomada o token pertence à própria request retomada — só é conflito quando é de outra.
  if (existingPublicTokenRequest &&
    existingPublicTokenRequest.id !== existingRequest?.id) {
    throw new createHttpError.Conflict(SHOP_ORDER_PUBLIC_TOKEN_CONFLICT_MESSAGE);
  }

  const catalogProducts = await getShopCatalogProducts({
    orgId,
    configuracoes,
  });
  const catalogProductMap = new Map(catalogProducts.map((product) => [product.id, product]));
  const calculatedItems = input.itens.map((item) => {
    const product = catalogProductMap.get(item.produtoId);
    if (!product) throw new createHttpError.BadRequest("Produto não disponível na loja digital.");
    return {
      chave: item.tempId,
      ...resolveCatalogOrderItem({
      product,
      variantId: item.produtoVarianteId ?? null,
      quantity: item.quantidade,
      modifiers: item.modificadores,
    }),
    };
    }).map((item) => normalizeCouponGiftItem(item, input.cupomResgate?.brinde));
  const subtotal = calculatedItems.reduce((sum, item) => sum + item.valorTotalLiquido, 0);
  if (input.entrega.modalidade === "ENTREGA" &&
    subtotal < configuracoes.atendimento.entrega.pedidoMinimo) {
    throw new createHttpError.BadRequest("Pedido mínimo para entrega não atingido.");
  }

  const client = await getOrCreateShopClient({
    orgId,
    nome: input.cliente.nome,
    cpfCnpj: input.cliente.cpfCnpj,
    telefone: input.cliente.telefone,
    entregaModalidade: input.entrega.modalidade,
  });

  const deliveryLocation =
    input.entrega.modalidade === "ENTREGA" && input.entrega.endereco
      ? await createDeliveryLocation({
          orgId,
          clientId: client.id,
          address: input.entrega.endereco,
        })
      : null;

  const [purchaseHistory] = await db
    .select({ total: count() })
    .from(sales)
    .where(and(eq(sales.clienteId, client.id), eq(sales.organizacaoId, orgId), eq(sales.statusVenda, "CONFIRMADA")));

  // Taxa que o pedido pagaria sem cupom. Cupom e cashback incidem apenas sobre os itens, nunca
  // sobre a entrega; a exceção é o cupom de frete grátis, que isenta a taxa inteira.
  const baseDeliveryFee = resolveShopDeliveryFee({
    configuracoes,
    modalidade: input.entrega.modalidade,
    subtotalItens: subtotal,
  });
  const appliedCoupon = await validateCouponRequest({
    orgId,
    clientId: client.id,
    appliedCoupon: input.cupomResgate,
    calculatedItems,
    entregaModalidade: input.entrega.modalidade,
    comprasAnterioresConfirmadas: purchaseHistory?.total ?? 0,
    taxaEntrega: baseDeliveryFee,
  });
  const couponDiscount = appliedCoupon?.valorDesconto ?? 0;
  const saleValueBeforeCashback = Math.max(0, subtotal - couponDiscount);
  const requestedCashback = Math.min(input.cashbackResgateSolicitado, saleValueBeforeCashback);
  const { programId } = await validateCashbackRequest({
    orgId,
    clientId: client.id,
    saleSubtotal: saleValueBeforeCashback,
    requestedValue: requestedCashback,
  });
  const admittedRewards = await admitSaleRewardRedemptions({
    tx: db,
    organizacaoId: orgId,
    clienteId: client.id,
    recompensas: resolveRewardRedemptionLinesInput(input) ?? [],
    hasCoupon: !!appliedCoupon,
    cashbackResgate: requestedCashback,
    surface: "LOJA_DIGITAL",
    // Preço comercial resolvido no canal SHOP — o mesmo que a listagem de recompensas exibe.
    canal: "SHOP",
  });
  const rewardDiscount = sumAdmittedRewardsSaleValue(admittedRewards);
  const discountsTotal = couponDiscount + requestedCashback + rewardDiscount;
  // Taxa somada após os descontos. Com frete grátis o pedido nasce sem a taxa (nada de desconto
  // compensando uma cobrança): o valor isentado segue em `appliedCoupon.taxaEntregaIsenta`.
  const waivedDeliveryFee = readAppliedCouponWaivedDeliveryFee(appliedCoupon);
  const deliveryFee = waivedDeliveryFee > 0 ? 0 : baseDeliveryFee;
  const computedTotal = Math.max(0, subtotal - couponDiscount - requestedCashback) + deliveryFee;
  const totalToPay = input.cupomResgate?.brinde ? roundCouponGiftCurrency(computedTotal) : computedTotal;

	if (totalToPay > 0 && !input.pagamento.online && !configuracoes.pagamento.metodosAceitos.includes(input.pagamento.metodo)) {
    throw new createHttpError.BadRequest("Método de pagamento não disponível para esta loja.");
  }

	const online = input.pagamento.online && totalToPay > 0 ? await validateShopOnlinePayment(orgId, configuracoes.pagamento.online) : null;
	const payer = online
		? PaymentChargePayerSchema.parse({
				versao: 1,
				nome: input.cliente.nome?.trim() || client.nome,
				documento: (input.cliente.cpfCnpj || client.cpfCnpj || "").replace(/\D/g, ""),
				email: input.pagamento.email,
				telefone: formatPhoneAsBase(input.cliente.telefone),
				endereco: null,
			})
		: null;
	if (
		payer &&
		(!payer.documento ||
			payer.documento.length !== 11 ||
			!isValidCpfCnpj(payer.documento) ||
			!payer.email ||
			!payer.telefone ||
			!/^\d{10,13}$/.test(payer.telefone))
	)
		throw new createHttpError.BadRequest("Informe nome, CPF, e-mail e telefone válidos para pagar online.");

  let requestRecord: { id: string };
  if (resumeSaleId && existingRequest) {
    // Claim otimista da request em ERRO: dois retries simultâneos não podem retomar a mesma venda.
    const [claimed] = await db
      .update(shopOrderRequests)
      .set({ status: "PROCESSANDO", erro: null })
      .where(and(eq(shopOrderRequests.id, existingRequest.id), eq(shopOrderRequests.status, "ERRO")))
      .returning({ id: shopOrderRequests.id });
    if (!claimed) throw new createHttpError.Conflict("Este pedido já está sendo processado. Aguarde e tente novamente.");
    requestRecord = claimed;
  } else {
    const [inserted] = await db
      .insert(shopOrderRequests)
      .values({
        organizacaoId: orgId,
        idempotencyKey: input.idempotencyKey,
        publicAccessTokenHash,
        payloadHash,
        status: "PROCESSANDO",
      })
      .onConflictDoNothing()
      .returning({ id: shopOrderRequests.id });
    if (!inserted) throw new createHttpError.Conflict("Este pedido já está sendo processado. Aguarde e tente novamente.");
    requestRecord = inserted;
  }

  const metadata: TShopDraftMetadata = {
    origem: "SHOP",
    modo: settings.modo,
    subtotalItens: subtotal + rewardDiscount,
    cashbackResgateSolicitado: requestedCashback,
    cashbackProgramaId: programId,
    cupom: appliedCoupon,
    recompensas: admittedRewards.map((reward) => ({
      ...buildSaleRewardDraftSnapshot(reward),
      imagemCapaUrl:
        reward.prize.imagemCapaUrl ?? reward.prize.produtoImagemUrl,
    })),
    recompensa: null,
    pagamento: {
			tipo: online ? "ONLINE" : "NO_LOCAL",
			metodo: online ? online.metodos[0] : input.pagamento.metodo,
			descricao: online
				? "Pagamento online (Pix ou cartão)"
				: `${getShopPaymentDescription(input.pagamento.metodo)} na ${input.entrega.modalidade === "ENTREGA" ? "entrega" : "retirada"}`,
      observacoes: input.pagamento.observacoes ?? null,
    },
    entrega: {
      modalidade: input.entrega.modalidade,
      taxa: deliveryFee,
    },
    criadoEm: new Date().toISOString(),
  };
  const saleObservations = [input.observacoes?.trim() || null, input.pagamento.observacoes?.trim() || null].filter(Boolean).join("\n") || null;

  let saleId: string | null = resumeSaleId;
  try {
    // Na retomada a venda e seus itens já existem — só a confirmação (guardada por
    // statusVenda = ORCAMENTO em processSaleConfirmation) precisa rodar de novo.
    if (!saleId)
      saleId = await db.transaction(async (tx) => {
        const [insertedSale] = await tx
          .insert(sales)
          .values({
            organizacaoId: orgId,
            clienteId: client.id,
            idExterno: `SHOP-${input.idempotencyKey}`,
            valorTotal: totalToPay,
            descontosTotal: discountsTotal > 0 ? discountsTotal : null,
            acrescimosTotal: deliveryFee > 0 ? deliveryFee : null,
            custoTotal: calculatedItems.reduce((sum, item) => sum + item.valorCustoTotal, 0) + sumAdmittedRewardsCost(admittedRewards),
            vendedorNome: "",
            vendedorId: null,
            entregaModalidade: input.entrega.modalidade,
            entregaLocalizacaoId: deliveryLocation?.id ?? null,
            observacoes: saleObservations,
            rascunhoMetadados: { shop: metadata },
            parceiro: "",
            chave: "",
            documento: "",
            modelo: "",
            movimento: "RECEITAS",
            natureza: "SN01",
            serie: "",
            situacao: "",
            tipo: "Venda de produtos",
            canal: "SHOP",
            processamentoOrigem: "INTERNO",
            statusVenda: "ORCAMENTO",
            // emissaoFiscalAutomatica omitido (null) => herda a preferência da organização, resolvido na entrega.
          })
          .returning({ id: sales.id, idExterno: sales.idExterno });

        if (!insertedSale) throw new createHttpError.InternalServerError("Erro ao criar pedido.");

        for (const item of calculatedItems) {
          const [insertedItem] = await tx.insert(saleItems).values({
              organizacaoId: orgId,
              vendaId: insertedSale.id,
              clienteId: client.id,
              produtoId: item.produtoId,
              produtoVarianteId: item.produtoVarianteId,
              quantidade: item.quantidade,
              valorVendaUnitario: item.valorUnitarioFinal,
              valorCustoUnitario: item.valorCustoUnitario,
              valorVendaTotalBruto: item.valorTotalBruto,
              valorTotalDesconto: item.valorDesconto,
              valorVendaTotalLiquido: item.valorTotalLiquido,
              valorCustoTotal: item.valorCustoTotal,
              metadados: {
                itemChave: item.chave ?? null,
                nome: item.nome,
                codigo: item.codigo,
                imagemUrl: item.imagemUrl,
                produtoId: item.produtoId,
                produtoVarianteId: item.produtoVarianteId,
                grupo: item.grupo,
                valorUnitarioBase: item.valorUnitarioBase,
                valorModificadores: item.valorModificadores,
                modificadores: item.modificadores,
              },
            })
            .returning({ id: saleItems.id });
          if (!insertedItem) throw new createHttpError.InternalServerError("Erro ao criar item do pedido.");

          if (item.modificadores.length > 0) {
            await tx.insert(saleItemModifiers).values(
              item.modificadores.map((modifier) => ({
                itemVendaId: insertedItem.id,
                opcaoId: modifier.opcaoId,
                nome: modifier.nome,
                quantidade: modifier.quantidade,
                valorUnitario: modifier.valorUnitario,
                valorTotal: modifier.valorTotal,
              })),
            );
          }
        }

        await saveSaleCustomFieldValues({
          trx: tx,
          organizacaoId: orgId,
          vendaId: insertedSale.id,
          rows: orderFieldAnswerRows,
        });

        if (admittedRewards.length > 0) {
          await tx.insert(saleItems).values(
            buildRewardSaleItemsValues({
              organizacaoId: orgId,
              vendaId: insertedSale.id,
              clienteId: client.id,
              rewards: admittedRewards,
            }),
          );
        }

        await tx
          .update(shopOrderRequests)
          .set({ vendaId: insertedSale.id })
          .where(eq(shopOrderRequests.id, requestRecord.id));
        return insertedSale.id;
      });

    const organizationSaleDefaults =
      organization.configuracao.defaults.contabilidade.lancamentosPadrao.vendas;
    if (!organizationSaleDefaults.debitoContaId ||
      !organizationSaleDefaults.creditoContaId) {
      throw new createHttpError.InternalServerError("A organização não possui contas padrão de vendas configuradas.");
    }
    // Loja digital não tem operador para escolher conta: a resolução cai na padrão do método e
    // aplica as condições de recebimento da conta, como em qualquer outro checkout.
    const salePayments =
      totalToPay > 0
        ? await resolvePaymentFinancialAccounts({
            organization,
            payments: [
              {
								metodo: online ? (online.metodos.length === 1 ? online.metodos[0] : "A_DEFINIR") : input.pagamento.metodo,
								cobrancaRemota: online ? { integracaoId: online.integracaoId, metodosAceitos: online.metodos } : null,
                valor: totalToPay,
                efetivacaoTipo: "PENDENTE",
                dataPrevisao: new Date().toISOString(),
                observacoes: input.pagamento.observacoes ?? metadata.pagamento.descricao,
              },
            ],
          })
        : [];

    await processSaleConfirmation({
      organization,
      saleId,
      salePayments,
      saleAuthorId: null,
      saleClientId: client.id,
      saleCashbackProgramId: programId,
      saleCashbackRedemptionValue: requestedCashback,
      saleCashbackRedemptionSurface: "LOJA_DIGITAL",
      saleRewardRedemptions: toSaleRewardRedemptionInputs(admittedRewards),
      saleCouponGift: appliedCoupon?.brinde ?? null,
      saleCouponId: appliedCoupon?.cupomId ?? null,
      saleCouponDeclaredDiscountValue: appliedCoupon?.valorDesconto ?? null,
      saleCouponWaivedDeliveryFee: waivedDeliveryFee > 0 ? waivedDeliveryFee : null,
      saleCouponRedemptionSurface: appliedCoupon ? "LOJA_DIGITAL" : undefined,
      accountingEntryDebitAccountId: organizationSaleDefaults.debitoContaId,
      accountingEntryCreditAccountId: organizationSaleDefaults.creditoContaId,
			initialAttendanceStatus: online ? "AGUARDANDO_PAGAMENTO" : "NAO_INICIADO",
			shopPaymentCharge: online && payer ? { pagador: payer, dataExpiracao: new Date(Date.now() + online.validadeMinutos * 60_000) } : undefined,
      accumulateCashback: false,
    });

    await db
      .update(shopOrderRequests)
      .set({ status: "CONCLUIDO", erro: null })
      .where(eq(shopOrderRequests.id, requestRecord.id));
  } catch (error) {
    await db
      .update(shopOrderRequests)
      .set({
        status: "ERRO",
        vendaId: saleId,
        erro: error instanceof Error ? error.message : "Erro desconhecido.",
      })
      .where(eq(shopOrderRequests.id, requestRecord.id));
    throw error;
  }

  return NextResponse.json({
    data: {
      saleId: saleId!,
      orderNumber: getPublicOrderNumber(saleId!),
      publicAccessToken: input.publicAccessToken,
			paymentUrl: await getShopPaymentUrl(orgId, saleId!),
    },
    message: "Pedido enviado com sucesso.",
  });
}
export type TCreateShopOrderOutput =
  Awaited<ReturnType<typeof createShopOrder>> extends NextResponse<infer T>
    ? T
    : never;

export const POST = appApiHandler({ POST: createShopOrder });
