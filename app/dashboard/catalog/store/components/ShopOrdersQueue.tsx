"use client";

import { useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CancelConfirmedSaleDialog } from "@/components/Modals/Sales/CancelConfirmedSaleDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatToMoney, formatToPhone } from "@/lib/formatting";
import { useShopOrders } from "@/lib/queries/shop";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Loader2, Package, RefreshCw, ShoppingBag, Truck } from "lucide-react";

export default function ShopOrdersQueue() {
	const [awaiting, setAwaiting] = useState(false);
	const [cancelId, setCancelId] = useState<string | null>(null);
	const { data, isLoading, isRefetching, refetch, updateParams } = useShopOrders({ status: "CONFIRMADA", statusAtendimento: "NAO_INICIADO" });

	const cancelOrder = data?.orders.find((order) => order.id === cancelId);
	return (
		<Card>
			<CardHeader className="flex flex-row items-center justify-between">
				<div>
					<CardTitle className="text-base flex items-center gap-2">
						<ShoppingBag className="w-4 h-4" />
						Pedidos recebidos
					</CardTitle>
					<CardDescription>{awaiting ? "Pedidos retidos até a confirmação do pagamento" : "Pedidos confirmados aguardando início"}</CardDescription>
				</div>
				<Button variant="ghost" size="icon" onClick={() => refetch()} disabled={isRefetching}>
					<RefreshCw className={`w-4 h-4 ${isRefetching ? "animate-spin" : ""}`} />
				</Button>
			</CardHeader>

			<CardContent>
				<Tabs
					value={awaiting ? "awaiting" : "received"}
					onValueChange={(value) => {
						setAwaiting(value === "awaiting");
						updateParams({ statusAtendimento: value === "awaiting" ? "AGUARDANDO_PAGAMENTO" : "NAO_INICIADO", page: 1 });
					}}
				>
					<TabsList className="mb-4">
						<TabsTrigger value="received">Recebidos</TabsTrigger>
						<TabsTrigger value="awaiting">Aguardando pagamento</TabsTrigger>
					</TabsList>
				</Tabs>
				{cancelOrder ? (
					<CancelConfirmedSaleDialog
						saleId={cancelOrder.id}
						idExterno={cancelOrder.idExterno}
						valorTotal={cancelOrder.valorTotal}
						clienteNome={cancelOrder.cliente?.nome}
						hasCashPayment={false}
						exigeCancelamentoFiscal={false}
						closeModal={() => setCancelId(null)}
						onSuccess={() => {
							void refetch();
						}}
					/>
				) : null}
				{isLoading ? (
					<div className="flex items-center justify-center py-8">
						<Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
					</div>
				) : !data?.orders || data.orders.length === 0 ? (
					<div className="flex flex-col items-center justify-center py-8 text-center">
						<ShoppingBag className="w-10 h-10 text-muted-foreground/50 mb-2" />
						<p className="text-sm text-muted-foreground">Nenhum pedido pendente.</p>
					</div>
				) : (
					<ScrollArea className="h-[300px]">
						<div className="flex flex-col gap-3 pr-4">
							{data.orders.map((order) => (
								<div key={order.id} className="flex flex-col gap-2 p-3 rounded-xl border bg-card hover:bg-accent/50 transition-colors">
									<div className="flex items-center justify-between">
										<span className="font-bold text-sm">{order.idExterno}</span>
										<Badge variant="outline" className="text-xs gap-1">
											{order.entregaModalidade === "RETIRADA" ? (
												<>
													<Package className="w-3 h-3" />
													Retirada
												</>
											) : (
												<>
													<Truck className="w-3 h-3" />
													Entrega
												</>
											)}
										</Badge>
									</div>

									<div className="flex items-center justify-between text-sm">
										<div className="flex flex-col">
											<span className="font-medium">{order.cliente?.nome || "Cliente"}</span>
											<span className="text-xs text-muted-foreground">{order.cliente?.telefone ? formatToPhone(order.cliente.telefone) : "-"}</span>
										</div>
										<span className="font-bold text-primary">{formatToMoney(order.valorTotal)}</span>
									</div>

									<div className="flex items-center justify-between">
										<span className="text-xs text-muted-foreground">
											{order.criadoEm
												? formatDistanceToNow(new Date(order.criadoEm), {
														addSuffix: true,
														locale: ptBR,
													})
												: "Pedido recente"}
										</span>
										<Badge variant="secondary" className="text-xs">
											{awaiting ? "Aguardando pagamento" : "Não iniciado"}
										</Badge>
									</div>
									{awaiting ? (
										<div className="flex items-center justify-between gap-3 text-xs">
											<span className="text-muted-foreground">
												{order.cobrancas[0]?.dataExpiracao
													? `Prazo: ${Math.max(0, Math.ceil((new Date(order.cobrancas[0].dataExpiracao).getTime() - new Date(data.checkedAt).getTime()) / 60_000))} min`
													: "Aguardando conciliação"}
											</span>
											<Button variant="outline" size="sm" onClick={() => setCancelId(order.id)}>
												Cancelar pedido
											</Button>
										</div>
									) : null}
								</div>
							))}
						</div>
					</ScrollArea>
				)}
			</CardContent>
		</Card>
	);
}
