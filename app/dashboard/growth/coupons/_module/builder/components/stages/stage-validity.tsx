"use client";

import CouponValidityAndLimitsBlock from "@/components/Modals/Coupons/Blocks/ValidityAndLimits";
import { useBuilderCoupon } from "../builder-provider";

export default function StageValidity() {
	const { state, updateCoupon } = useBuilderCoupon();
	return (
		<div className="flex w-full flex-col gap-4">
			{/* O cabeçalho da etapa já dá o título; a moldura do modal repetiria "vigência, limites e resgate". */}
			<CouponValidityAndLimitsBlock
				embedded
				coupon={state.coupon}
				updateCoupon={updateCoupon}
				couponTargets={state.couponTargets}
				audiencesCount={state.couponAudiences.filter((audience) => !audience.deletar).length}
			/>
		</div>
	);
}
