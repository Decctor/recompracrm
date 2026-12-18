"use client";

import { Chip, type ChipSize } from "@/components/ui/chip";
import type { TCouponStatus, TCouponStatusKey } from "@/lib/coupons/status";
import { cn } from "@/lib/utils";
import { CalendarClock, CalendarOff, CheckCircle2, CircleOff, CircleX } from "lucide-react";

const COUPON_STATUS_CHIP_VARIANT: Record<TCouponStatus["tone"], "success" | "warning" | "info" | "destructive" | "muted"> = {
	success: "success",
	warning: "warning",
	info: "info",
	danger: "destructive",
	neutral: "muted",
};

function renderCouponStatusIcon(key: TCouponStatusKey) {
	switch (key) {
		case "ATIVO":
			return <CheckCircle2 />;
		case "AGENDADO":
			return <CalendarClock />;
		case "FORA_DO_DIA":
			return <CalendarOff />;
		case "EXPIRADO":
			return <CircleX />;
		case "INATIVO":
			return <CircleOff />;
	}
}

export function CouponStatusChip({ status, size = "md", className }: { status: TCouponStatus; size?: ChipSize; className?: string }) {
	return (
		<Chip.Root
			variant={COUPON_STATUS_CHIP_VARIANT[status.tone]}
			size={size}
			shape="xl"
			title={status.hint}
			className={cn(size === "sm" && "py-1", className)}
		>
			<Chip.Icon>{renderCouponStatusIcon(status.key)}</Chip.Icon>
			<Chip.Label weight="bold" caps>
				{status.label}
			</Chip.Label>
		</Chip.Root>
	);
}
