"use client";
import type { TGetCouponsOutputDefault } from "@/app/api/coupons/route";
import ErrorComponent from "@/components/Layouts/ErrorComponent";
import LoadingComponent from "@/components/Layouts/LoadingComponent";
import GeneralPaginationComponent from "@/components/Utils/Pagination";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { TAuthUserSession } from "@/lib/authentication/types";
import { getErrorMessage } from "@/lib/errors";
import { appRoutes } from "@/lib/navigation/routes";
import { describeCouponCalendar } from "@/lib/coupons/calendar";
import { resolveCouponStatus } from "@/lib/coupons/status";
import { formatDateAsLocale, formatToMoney } from "@/lib/formatting";
import { deleteCoupon } from "@/lib/mutations/coupons";
import { useCoupons } from "@/lib/queries/coupons";
import { cn } from "@/lib/utils";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
	BadgePercent,
	CalendarClock,
	CalendarDays,
	ChevronRight,
	EllipsisVertical,
	Globe,
	type LucideIcon,
	Plus,
	Tag,
	Ticket,
	TrendingUp,
	Trash2,
	UserRound,
	Users,
	Zap,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { toast } from "sonner";

type CouponsPageProps = {
	user: TAuthUserSession["user"];
	/** Cupons seguem `campanhas.editar`: sem ela, criar e excluir somem (a API recusa). */
	canEditCoupons: boolean;
};
export default function CouponsPage({ user: _user, canEditCoupons }: CouponsPageProps) {
	const queryClient = useQueryClient();
	const {
		data: couponsResult,
		queryKey,
		isLoading,
		isError,
		isSuccess,
		error,
		queryParams,
		updateQueryParams,
	} = useCoupons({ initialParams: { search: "" } });

	const coupons = couponsResult?.coupons;
	const couponsShowing = coupons ? coupons.length : 0;
	const couponsMatched = couponsResult?.couponsMatched || 0;
	const totalPages = couponsResult?.totalPages;

	const handleOnMutate = async () => await queryClient.cancelQueries({ queryKey });
	const handleOnSettled = async () => await queryClient.invalidateQueries({ queryKey });

	const { mutate: handleDeleteCouponMutation } = useMutation({
		mutationKey: ["delete-coupon"],
		mutationFn: deleteCoupon,
		onMutate: handleOnMutate,
		onSuccess: (data) => toast.success(data.message),
		onError: (mutationError) => toast.error(getErrorMessage(mutationError)),
		onSettled: handleOnSettled,
	});

	return (
		<div className="w-full h-full flex flex-col gap-3">
			<div className="w-full flex items-center gap-2 flex-col-reverse lg:flex-row">
				<Input
					value={queryParams.search ?? ""}
					placeholder="Pesquisar cupom..."
					onChange={(e) => updateQueryParams({ search: e.target.value, page: 1 })}
					className="grow rounded-xl"
				/>
				{canEditCoupons ? (
					<Button className="flex items-center gap-2" size="sm" asChild>
						<Link href={appRoutes.growth.newCoupon()}>
							<Plus className="w-4 h-4 min-w-4 min-h-4" />
							NOVO CUPOM
						</Link>
					</Button>
				) : null}
			</div>
			<GeneralPaginationComponent
				activePage={queryParams.page}
				queryLoading={isLoading}
				selectPage={(page) => updateQueryParams({ page })}
				totalPages={totalPages || 0}
				pageSize={queryParams.pageSize}
				onPageSizeChange={(pageSize) => updateQueryParams({ pageSize, page: 1 })}
				itemsMatchedText={couponsMatched === 1 ? "1 cupom encontrado" : `${couponsMatched} cupons encontrados`}
				itemsShowingText={`mostrando ${couponsShowing}`}
			/>
			{isLoading ? <LoadingComponent /> : null}
			{isError ? <ErrorComponent msg={getErrorMessage(error)} /> : null}
			{isSuccess ? (
				<div className="w-full flex flex-col gap-1.5">
					{coupons && coupons.length > 0 ? (
						coupons.map((coupon) => (
							<CouponCard key={coupon.id} coupon={coupon} handleDeleteClick={canEditCoupons ? (id) => handleDeleteCouponMutation({ id }) : null} />
						))
					) : (
						<p className="w-full flex items-center justify-center">Nenhum cupom encontrado</p>
					)}
				</div>
			) : null}
		</div>
	);
}

function formatCouponBenefit(coupon: TGetCouponsOutputDefault["coupons"][number]) {
	if (coupon.beneficioTipo === "DESCONTO_FIXO") return `${formatToMoney(coupon.beneficioValor ?? 0)} de desconto`;
	if (coupon.beneficioTipo === "DESCONTO_PERCENTUAL")
		return `${coupon.beneficioValor ?? 0}% de desconto${coupon.beneficioDescontoMaximo ? ` (até ${formatToMoney(coupon.beneficioDescontoMaximo)})` : ""}`;
	if (coupon.beneficioTipo === "PRECO_FIXO") return `Preço fixo de ${formatToMoney(coupon.beneficioValor ?? 0)}`;
	if (coupon.beneficioTipo === "COMPRE_X_LEVE_Y") return `Leve ${coupon.beneficioLeveQuantidade ?? 0}, pague ${coupon.beneficioCompreQuantidade ?? 0}`;
	if (coupon.beneficioTipo === "FRETE_GRATIS") return "Frete grátis";
	return "Brinde";
}

function capitalize(text: string) {
	return text.charAt(0).toUpperCase() + text.slice(1);
}

const STATUS_CHIP_VARIANT = {
	success: "success",
	warning: "warning",
	info: "info",
	danger: "destructive",
	neutral: "muted",
} as const;

/** Um item da linha de metadados: ícone + texto em caixa normal, para a linha ler como frase. */
function CouponMeta({ icon: Icon, children, className }: { icon: LucideIcon; children: ReactNode; className?: string }) {
	return (
		<span className={cn("flex min-w-0 items-center gap-1.5", className)}>
			<Icon className="h-3.5 w-3.5 shrink-0" />
			<span className="truncate">{children}</span>
		</span>
	);
}

function CouponCard({
	coupon,
	handleDeleteClick,
}: {
	coupon: TGetCouponsOutputDefault["coupons"][number];
	handleDeleteClick: ((id: string) => void) | null;
}) {
	const activeAudiences = coupon.audiencias ?? [];
	const calendarDescription = describeCouponCalendar(coupon.condicaoCalendario);
	const status = resolveCouponStatus(coupon, new Date());
	const period = coupon.vigenciaFim ? `Válido até ${formatDateAsLocale(coupon.vigenciaFim)}` : "Sem expiração";

	return (
		<div className={cn("bg-card border-border flex w-full flex-col gap-2.5 rounded-xl border px-3.5 py-3 shadow-2xs", status.key === "INATIVO" && "opacity-70")}>
			<div className="flex w-full flex-col gap-2 md:flex-row md:items-start md:justify-between">
				<div className="flex min-w-0 flex-col gap-1.5">
					<div className="flex flex-wrap items-center gap-2">
						<span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
							<Ticket className="h-4 w-4" />
						</span>
						<h3 className="text-sm font-bold tracking-tight">{coupon.titulo}</h3>
						<Chip.Root variant="secondary" size="xs" shape="md">
							<Chip.Label weight="bold" caps>
								{coupon.codigo}
							</Chip.Label>
						</Chip.Root>
						<Chip.Root variant={STATUS_CHIP_VARIANT[status.tone]} size="xs" shape="pill" title={status.hint}>
							<Chip.Label weight="semibold" caps>
								{status.label}
							</Chip.Label>
						</Chip.Root>
					</div>
					<div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
						<CouponMeta icon={BadgePercent} className="font-medium text-foreground">
							{formatCouponBenefit(coupon)}
						</CouponMeta>
						{activeAudiences.length > 0 ? (
							<CouponMeta icon={activeAudiences[0]?.clienteTagId ? Tag : Users}>
								{activeAudiences.map((audience) => audience.clienteTag?.titulo ?? audience.segmentacaoRFM).join(", ")}
							</CouponMeta>
						) : (
							<CouponMeta icon={coupon.escopo === "GLOBAL" ? Globe : UserRound}>
								{coupon.escopo === "GLOBAL" ? "Qualquer cliente" : "Clientes específicos"}
							</CouponMeta>
						)}
						<CouponMeta icon={CalendarClock}>{period}</CouponMeta>
						{calendarDescription ? (
							<CouponMeta icon={CalendarDays} className={cn(status.key === "FORA_DO_DIA" && "text-warning-surface-foreground")}>
								{capitalize(calendarDescription)}
							</CouponMeta>
						) : null}
						<CouponMeta icon={Zap}>{coupon.validacaoModo === "AUTOMATICA" ? "Validação automática" : "Validação manual"}</CouponMeta>
					</div>
				</div>
				<div className="flex shrink-0 items-center gap-1.5 self-end md:self-start">
					<Chip.Root variant="info" size="sm" shape="md" className="tabular-nums">
						<Chip.Icon>
							<TrendingUp />
						</Chip.Icon>
						<Chip.Label weight="bold">
							{coupon.resgatesUtilizados} {coupon.resgatesUtilizados === 1 ? "resgate" : "resgates"}
						</Chip.Label>
					</Chip.Root>
					<Button variant="outline" className="flex items-center gap-1.5" size="sm" asChild>
						<Link href={appRoutes.growth.coupon(coupon.id)}>
							DETALHES
							<ChevronRight className="h-3.5 w-3.5" />
						</Link>
					</Button>
					{handleDeleteClick ? (
						<DropdownMenu>
							<DropdownMenuTrigger
								render={
									<Button variant="ghost" size="icon-sm" aria-label={`Mais ações do cupom ${coupon.codigo}`}>
										<EllipsisVertical />
									</Button>
								}
							/>
							<DropdownMenuContent align="end" className="w-auto">
								<DropdownMenuItem variant="destructive" onClick={() => handleDeleteClick(coupon.id)}>
									<Trash2 />
									Excluir cupom
								</DropdownMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					) : null}
				</div>
			</div>
		</div>
	);
}
