/**
 * Ícones duotone do agente de IA, tirados do canvas "Agente de IA — página dedicada".
 *
 * Mesma grade do lucide (24×24, traço 1,75, pontas redondas) com a forma preenchida a 16% da cor:
 * o ícone lê como o lucide ao lado do resto do app e ainda ganha peso dentro do quadrado de tom
 * (`AgentIconTile`). A cor vem de `currentColor`, então o tom é do contêiner, nunca do ícone.
 */
import type { SVGProps } from "react";

const SOFT = { fill: "currentColor", fillOpacity: 0.16 } as const;
const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export type TAgentIconProps = Omit<SVGProps<SVGSVGElement>, "children"> & { size?: number };

function make(displayName: string, body: React.ReactNode) {
	function Icon({ size = 20, ...props }: TAgentIconProps) {
		return (
			<svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...props}>
				{body}
			</svg>
		);
	}
	Icon.displayName = displayName;
	return Icon;
}

export type TAgentIcon = ReturnType<typeof make>;

export const ToolboxIcon = make(
	"ToolboxIcon",
	<>
		<rect x="3" y="8" width="18" height="11.5" rx="2.5" {...SOFT} />
		<rect x="3" y="8" width="18" height="11.5" rx="2.5" {...STROKE} />
		<path d="M9 8V6.5A1.5 1.5 0 0 1 10.5 5h3A1.5 1.5 0 0 1 15 6.5V8M3 13h7.5M13.5 13H21" {...STROKE} />
		<rect x="10.5" y="11.2" width="3" height="3.6" rx="1" fill="currentColor" />
	</>,
);
export const CatalogIcon = make(
	"CatalogIcon",
	<>
		<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z" {...SOFT} />
		<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9zM4 7.5 12 12l8-4.5M12 12v9" {...STROKE} />
		<path d="m7.6 5.4 8 4.6" {...STROKE} />
	</>,
);
export const PriceTagIcon = make(
	"PriceTagIcon",
	<>
		<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.2 6.2a1.5 1.5 0 0 1-2.1 0z" {...SOFT} />
		<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.5 1.5 0 0 1 0 2.1l-6.2 6.2a1.5 1.5 0 0 1-2.1 0z" {...STROKE} />
		<circle cx="8" cy="8" r="1.5" fill="currentColor" />
	</>,
);
export const StockIcon = make(
	"StockIcon",
	<>
		<path d="M12 3.5 21 8l-9 4.5L3 8z" {...SOFT} />
		<path d="M12 3.5 21 8l-9 4.5L3 8zM3 12l9 4.5 9-4.5M3 16l9 4.5 9-4.5" {...STROKE} />
	</>,
);
export const QuoteIcon = make(
	"QuoteIcon",
	<>
		<path d="M6.5 3h7.5l4.5 4.5v12A1.5 1.5 0 0 1 17 21H6.5A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3z" {...SOFT} />
		<path
			d="M6.5 3h7.5l4.5 4.5v12A1.5 1.5 0 0 1 17 21H6.5A1.5 1.5 0 0 1 5 19.5v-15A1.5 1.5 0 0 1 6.5 3zM14 3v4.5h4.5M8.5 12h7M8.5 15.5h4"
			{...STROKE}
		/>
	</>,
);
export const ReceiptIcon = make(
	"ReceiptIcon",
	<>
		<path d="M5.5 3.5h13v17l-2.2-1.3-2.2 1.3-2.1-1.3-2.1 1.3-2.2-1.3-2.2 1.3z" {...SOFT} />
		<path d="M5.5 3.5h13v17l-2.2-1.3-2.2 1.3-2.1-1.3-2.1 1.3-2.2-1.3-2.2 1.3zM9 8h6M9 11.5h6M9 15h3.5" {...STROKE} />
	</>,
);
export const CoinsIcon = make(
	"CoinsIcon",
	<>
		<circle cx="9.5" cy="9.5" r="6" {...SOFT} />
		<circle cx="9.5" cy="9.5" r="6" {...STROKE} />
		<path d="M16.8 10.4a6 6 0 1 1-6.4 6.4M9.5 7v5" {...STROKE} />
	</>,
);
export const CouponIcon = make(
	"CouponIcon",
	<>
		<path
			d="M3.5 8A1.5 1.5 0 0 1 5 6.5h14A1.5 1.5 0 0 1 20.5 8v2a2 2 0 0 0 0 4v2a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 16v-2a2 2 0 0 0 0-4z"
			{...SOFT}
		/>
		<path
			d="M3.5 8A1.5 1.5 0 0 1 5 6.5h14A1.5 1.5 0 0 1 20.5 8v2a2 2 0 0 0 0 4v2a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 16v-2a2 2 0 0 0 0-4zM14.5 6.5v1.8M14.5 11.1v1.8M14.5 15.7v1.8"
			{...STROKE}
		/>
	</>,
);
export const HeadsetIcon = make(
	"HeadsetIcon",
	<>
		<rect x="3.5" y="12.5" width="4" height="6" rx="1.5" {...SOFT} />
		<rect x="16.5" y="12.5" width="4" height="6" rx="1.5" {...SOFT} />
		<path d="M4.5 13.5V12a7.5 7.5 0 0 1 15 0v1.5" {...STROKE} />
		<rect x="3.5" y="12.5" width="4" height="6" rx="1.5" {...STROKE} />
		<rect x="16.5" y="12.5" width="4" height="6" rx="1.5" {...STROKE} />
		<path d="M18.5 18.5v.5a2 2 0 0 1-2 2H13.5" {...STROKE} />
		<circle cx="12.6" cy="21" r="1.1" fill="currentColor" />
	</>,
);
export const PersonRouteIcon = make(
	"PersonRouteIcon",
	<>
		<circle cx="15.5" cy="8" r="3.3" {...SOFT} />
		<path d="M9.8 19.5a5.7 5.7 0 0 1 11.4 0z" {...SOFT} />
		<circle cx="15.5" cy="8" r="3.3" {...STROKE} />
		<path d="M9.8 19.5a5.7 5.7 0 0 1 11.4 0M2.5 12.5h6M6 10l2.5 2.5L6 15" {...STROKE} />
	</>,
);
export const ChatAlertIcon = make(
	"ChatAlertIcon",
	<>
		<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17h-1A.5.5 0 0 1 4 16.5z" {...SOFT} />
		<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17h-1A.5.5 0 0 1 4 16.5zM12 7.3v4" {...STROKE} />
		<circle cx="12" cy="13.9" r="1.1" fill="currentColor" />
	</>,
);
export const SlidersIcon = make(
	"SlidersIcon",
	<>
		<circle cx="15" cy="7.5" r="2.3" {...SOFT} />
		<circle cx="9" cy="16.5" r="2.3" {...SOFT} />
		<path d="M4 7.5h8.7M17.3 7.5H20M4 16.5h2.7M11.3 16.5H20" {...STROKE} />
		<circle cx="15" cy="7.5" r="2.3" {...STROKE} />
		<circle cx="9" cy="16.5" r="2.3" {...STROKE} />
	</>,
);
export const LeafIcon = make(
	"LeafIcon",
	<>
		<path d="M5 19C5 10 10 5 19.5 4.5 19 14 14 19 5 19z" {...SOFT} />
		<path d="M5 19C5 10 10 5 19.5 4.5 19 14 14 19 5 19zM5 19l8-8" {...STROKE} />
	</>,
);
export const GaugeIcon = make(
	"GaugeIcon",
	<>
		<path d="M3.5 16a8.5 8.5 0 1 1 17 0z" {...SOFT} />
		<path d="M3.5 16a8.5 8.5 0 1 1 17 0M12 16l3.6-4.6M6.3 10.4l1.2 1M12 7.5V9M17.7 10.4l-1.2 1" {...STROKE} />
		<circle cx="12" cy="16" r="1.5" fill="currentColor" />
		<path d="M3.5 19.5h17" {...STROKE} />
	</>,
);
export const SparkleIcon = make(
	"SparkleIcon",
	<>
		<path
			d="m11 4.5 1.7 4.8a2 2 0 0 0 1.2 1.2l4.8 1.7-4.8 1.7a2 2 0 0 0-1.2 1.2L11 19.9l-1.7-4.8a2 2 0 0 0-1.2-1.2L3.3 12.2l4.8-1.7a2 2 0 0 0 1.2-1.2z"
			{...SOFT}
		/>
		<path
			d="m11 4.5 1.7 4.8a2 2 0 0 0 1.2 1.2l4.8 1.7-4.8 1.7a2 2 0 0 0-1.2 1.2L11 19.9l-1.7-4.8a2 2 0 0 0-1.2-1.2L3.3 12.2l4.8-1.7a2 2 0 0 0 1.2-1.2zM19 3v3.4M17.3 4.7h3.4"
			{...STROKE}
		/>
	</>,
);
export const FunnelIcon = make(
	"FunnelIcon",
	<>
		<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z" {...SOFT} />
		<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z" {...STROKE} />
	</>,
);
export const ShieldIcon = make(
	"ShieldIcon",
	<>
		<path d="M12 3 19.5 6v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z" {...SOFT} />
		<path d="M12 3 19.5 6v5.5c0 4.5-3.2 8-7.5 9.5-4.3-1.5-7.5-5-7.5-9.5V6z" {...STROKE} />
		<path d="m9 12 2.2 2.2L15.2 10" {...STROKE} />
	</>,
);
export const BookIcon = make(
	"BookIcon",
	<>
		<path d="M12 6.5C10.5 5.3 8.3 4.5 4 4.5v13c4.3 0 6.5.8 8 2 1.5-1.2 3.7-2 8-2v-13c-4.3 0-6.5.8-8 2z" {...SOFT} />
		<path d="M12 6.5C10.5 5.3 8.3 4.5 4 4.5v13c4.3 0 6.5.8 8 2 1.5-1.2 3.7-2 8-2v-13c-4.3 0-6.5.8-8 2zM12 6.5v13M7 9h2.5M7 12.5h2.5" {...STROKE} />
		<path d="M15 5.1v5.4l1.5-1 1.5 1V4.7" fill="currentColor" />
	</>,
);
export const ClockIcon = make(
	"ClockIcon",
	<>
		<circle cx="12" cy="12" r="8.5" {...SOFT} />
		<circle cx="12" cy="12" r="8.5" {...STROKE} />
		<path d="M12 7.5V12l3 2" {...STROKE} />
	</>,
);
export const CardIcon = make(
	"CardIcon",
	<>
		<rect x="3" y="5.5" width="18" height="13" rx="2.5" {...SOFT} />
		<rect x="3" y="5.5" width="18" height="13" rx="2.5" {...STROKE} />
		<path d="M3 9.8h18M6.5 14.5h4" {...STROKE} />
	</>,
);
export const TruckIcon = make(
	"TruckIcon",
	<>
		<rect x="2.5" y="6" width="11" height="10" rx="1.5" {...SOFT} />
		<path d="M13.5 9.5h3.8l3.2 3.4V16h-7z" {...SOFT} />
		<rect x="2.5" y="6" width="11" height="10" rx="1.5" {...STROKE} />
		<path d="M13.5 9.5h3.8l3.2 3.4V16h-7" {...STROKE} />
		<circle cx="7" cy="17.5" r="1.8" fill="currentColor" />
		<circle cx="17" cy="17.5" r="1.8" fill="currentColor" />
	</>,
);
export const NoteIcon = make(
	"NoteIcon",
	<>
		<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V14l-6 6.5H6.5A1.5 1.5 0 0 1 5 19z" {...SOFT} />
		<path
			d="M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V14l-6 6.5H6.5A1.5 1.5 0 0 1 5 19zM13 20.5v-5A1.5 1.5 0 0 1 14.5 14H19M8.5 7.5h7M8.5 11h4.5"
			{...STROKE}
		/>
	</>,
);
export const ExchangeIcon = make(
	"ExchangeIcon",
	<>
		<circle cx="12" cy="12" r="5" {...SOFT} />
		<path d="M4 12a8 8 0 0 1 13.7-5.6M20 4v4.4h-4.4M20 12a8 8 0 0 1-13.7 5.6M4 20v-4.4h4.4" {...STROKE} />
	</>,
);
export const PeopleIcon = make(
	"PeopleIcon",
	<>
		<circle cx="9" cy="8" r="3.3" {...SOFT} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0z" {...SOFT} />
		<circle cx="9" cy="8" r="3.3" {...STROKE} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0" {...STROKE} />
		<path d="M15.8 4.9a3.2 3.2 0 0 1 0 6.2M17.6 14.3a5.6 5.6 0 0 1 3.1 5.2" {...STROKE} />
	</>,
);
export const PeopleCheckIcon = make(
	"PeopleCheckIcon",
	<>
		<circle cx="9" cy="8" r="3.3" {...SOFT} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0z" {...SOFT} />
		<circle cx="9" cy="8" r="3.3" {...STROKE} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0" {...STROKE} />
		<path d="m15 15.8 2.2 2.2 3.8-4.2" {...STROKE} />
	</>,
);
export const PeopleXIcon = make(
	"PeopleXIcon",
	<>
		<circle cx="9" cy="8" r="3.3" {...SOFT} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0z" {...SOFT} />
		<circle cx="9" cy="8" r="3.3" {...STROKE} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0" {...STROKE} />
		<path d="m15.8 13.8 4.4 4.4M20.2 13.8l-4.4 4.4" {...STROKE} />
	</>,
);
export const ChatSmileIcon = make(
	"ChatSmileIcon",
	<>
		<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17h-1A.5.5 0 0 1 4 16.5z" {...SOFT} />
		<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17h-1A.5.5 0 0 1 4 16.5z" {...STROKE} />
		<circle cx="9.3" cy="9.3" r="1.1" fill="currentColor" />
		<circle cx="14.7" cy="9.3" r="1.1" fill="currentColor" />
		<path d="M9 12.6c1.7 1.4 4.3 1.4 6 0" {...STROKE} />
	</>,
);
export const IdCardIcon = make(
	"IdCardIcon",
	<>
		<rect x="3" y="5" width="18" height="14" rx="2.5" {...SOFT} />
		<rect x="3" y="5" width="18" height="14" rx="2.5" {...STROKE} />
		<circle cx="8.5" cy="10.5" r="2" {...STROKE} />
		<path d="M5.8 15.5a2.9 2.9 0 0 1 5.4 0M14 10h4M14 13.5h3" {...STROKE} />
	</>,
);
export const SmileIcon = make(
	"SmileIcon",
	<>
		<circle cx="12" cy="12" r="8.5" {...SOFT} />
		<circle cx="12" cy="12" r="8.5" {...STROKE} />
		<circle cx="9.2" cy="10" r="1.1" fill="currentColor" />
		<circle cx="14.8" cy="10" r="1.1" fill="currentColor" />
		<path d="M8.7 14c1.8 1.9 4.8 1.9 6.6 0" {...STROKE} />
	</>,
);
export const BriefcaseIcon = make(
	"BriefcaseIcon",
	<>
		<rect x="3.5" y="7.5" width="17" height="12" rx="2.5" {...SOFT} />
		<rect x="3.5" y="7.5" width="17" height="12" rx="2.5" {...STROKE} />
		<path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 12.5h17" {...STROKE} />
		<rect x="10.5" y="11" width="3" height="3" rx="1" fill="currentColor" />
	</>,
);
export const PenIcon = make(
	"PenIcon",
	<>
		<path d="M15.5 4.5l4 4L9 19H5v-4z" {...SOFT} />
		<path d="M15.5 4.5l4 4L9 19H5v-4zM13 7l4 4M13 19.5h6.5" {...STROKE} />
	</>,
);
export const ClockFastIcon = make(
	"ClockFastIcon",
	<>
		<circle cx="13.5" cy="12" r="7.5" {...SOFT} />
		<circle cx="13.5" cy="12" r="7.5" {...STROKE} />
		<path d="M13.5 8.2V12l2.6 1.6M1.8 9h2.7M1.2 12h2.3M1.8 15h2.7" {...STROKE} />
	</>,
);
export const BoltIcon = make(
	"BoltIcon",
	<>
		<path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12z" {...SOFT} />
		<path d="M13 2.5 4.5 13.5H11l-1 8 8.5-11H12z" {...STROKE} />
	</>,
);
export const HourglassIcon = make(
	"HourglassIcon",
	<>
		<path d="M9 20.5v-1.6a3 3 0 0 1 1.3-2.4L12 15.3l1.7 1.2a3 3 0 0 1 1.3 2.4v1.6z" {...SOFT} />
		<path
			d="M6.5 3.5h11M6.5 20.5h11M7.5 3.5v2.3a4 4 0 0 0 1.8 3.3L12 11l2.7-1.9a4 4 0 0 0 1.8-3.3V3.5M7.5 20.5v-2.3a4 4 0 0 1 1.8-3.3L12 13l2.7 1.9a4 4 0 0 1 1.8 3.3v2.3"
			{...STROKE}
		/>
	</>,
);
export const PersonArrowIcon = make(
	"PersonArrowIcon",
	<>
		<circle cx="9" cy="8" r="3.3" {...SOFT} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0z" {...SOFT} />
		<circle cx="9" cy="8" r="3.3" {...STROKE} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0" {...STROKE} />
		<path d="M15 16.5h6M18.5 14l2.5 2.5-2.5 2.5" {...STROKE} />
	</>,
);
export const MoonIcon = make(
	"MoonIcon",
	<>
		<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" {...SOFT} />
		<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5zM17 3.5v3M15.5 5h3" {...STROKE} />
	</>,
);
export const RetryIcon = make(
	"RetryIcon",
	<>
		<circle cx="12" cy="12" r="5.3" {...SOFT} />
		<path d="M19.6 12a7.6 7.6 0 1 1-2.3-5.4M19.6 4.3v3.9h-3.9" {...STROKE} />
		<circle cx="9.7" cy="12" r="1.05" fill="currentColor" />
		<circle cx="12" cy="12" r="1.05" fill="currentColor" />
		<circle cx="14.3" cy="12" r="1.05" fill="currentColor" />
	</>,
);
export const BellIcon = make(
	"BellIcon",
	<>
		<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z" {...SOFT} />
		<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5a2 2 0 0 0 4 0M12 3v2" {...STROKE} />
	</>,
);
export const CalendarIcon = make(
	"CalendarIcon",
	<>
		<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" {...SOFT} />
		<rect x="3.5" y="5" width="17" height="15.5" rx="2.5" {...STROKE} />
		<path d="M3.5 9.5h17M8 3v4M16 3v4" {...STROKE} />
		<rect x="7" y="12.5" width="3.2" height="3.2" rx=".8" fill="currentColor" />
	</>,
);
export const ScaleIcon = make(
	"ScaleIcon",
	<>
		<path d="M2.5 13a2.5 2.5 0 0 0 5 0zM16.5 13a2.5 2.5 0 0 0 5 0z" {...SOFT} />
		<path d="M12 5.5v14M7.5 19.5h9M5 7h14M5 7l-2.5 6h5zM19 7l-2.5 6h5z" {...STROKE} />
		<circle cx="12" cy="4.5" r="1.4" fill="currentColor" />
	</>,
);
export const AtIcon = make(
	"AtIcon",
	<>
		<circle cx="12" cy="12" r="8.5" {...SOFT} />
		<circle cx="12" cy="12" r="3.2" {...STROKE} />
		<path d="M15.2 12v1.3a2.4 2.4 0 0 0 4.8 0V12a8 8 0 1 0-3.1 6.3" {...STROKE} />
	</>,
);
export const HistoryIcon = make(
	"HistoryIcon",
	<>
		<circle cx="12" cy="12" r="8.5" {...SOFT} />
		<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 3.8V8h4.2M12 8v4l2.8 1.8" {...STROKE} />
	</>,
);
export const PeopleTalkIcon = make(
	"PeopleTalkIcon",
	<>
		<circle cx="9" cy="8" r="3.3" {...SOFT} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0z" {...SOFT} />
		<circle cx="9" cy="8" r="3.3" {...STROKE} />
		<path d="M3.3 19.5a5.7 5.7 0 0 1 11.4 0M15.8 4.9a3.2 3.2 0 0 1 0 6.2M17.6 14.3a5.6 5.6 0 0 1 3.1 5.2" {...STROKE} />
	</>,
);
export const CheckCircleIcon = make(
	"CheckCircleIcon",
	<>
		<circle cx="12" cy="12" r="8.5" {...SOFT} />
		<circle cx="12" cy="12" r="8.5" {...STROKE} />
		<path d="m8.2 12.3 2.6 2.6 5-5.3" {...STROKE} />
	</>,
);

// ============================================================================
// Assuntos do conhecimento (`lib/ai/agent/knowledge-subjects.ts`)
// ============================================================================

export const PinIcon = make(
	"PinIcon",
	<>
		<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" {...SOFT} />
		<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" {...STROKE} />
		<circle cx="12" cy="10" r="2.3" {...STROKE} />
	</>,
);
export const PhoneIcon = make(
	"PhoneIcon",
	<>
		<rect x="6.5" y="2.5" width="11" height="19" rx="2.5" {...SOFT} />
		<rect x="6.5" y="2.5" width="11" height="19" rx="2.5" {...STROKE} />
		<path d="M10.5 18.5h3" {...STROKE} />
	</>,
);
export const StoreIcon = make(
	"StoreIcon",
	<>
		<path d="M5 11h14v9.5H5z" {...SOFT} />
		<path
			d="M3.5 8.5 5 4h14l1.5 4.5M3.5 8.5a2.83 2.83 0 0 0 5.67 0 2.83 2.83 0 0 0 5.66 0 2.83 2.83 0 0 0 5.67 0M5 11v9.5h14V11M10 20.5V16h4v4.5"
			{...STROKE}
		/>
	</>,
);
export const WalletIcon = make(
	"WalletIcon",
	<>
		<rect x="3" y="6" width="18" height="13" rx="2.5" {...SOFT} />
		<rect x="3" y="6" width="18" height="13" rx="2.5" {...STROKE} />
		<path d="M6.5 6 15 3.2l1 2.8M21 10h-3.5a2.5 2.5 0 0 0 0 5H21" {...STROKE} />
		<circle cx="17.5" cy="12.5" r="1" fill="currentColor" />
	</>,
);
export const PercentIcon = make(
	"PercentIcon",
	<>
		<circle cx="12" cy="12" r="8.5" {...SOFT} />
		<circle cx="12" cy="12" r="8.5" {...STROKE} />
		<path d="M8.5 15.5l7-7" {...STROKE} />
		<circle cx="9.2" cy="9.2" r="1.3" fill="currentColor" />
		<circle cx="14.8" cy="14.8" r="1.3" fill="currentColor" />
	</>,
);
export const BagIcon = make(
	"BagIcon",
	<>
		<path d="M5 8h14l-1 12.5H6z" {...SOFT} />
		<path d="M5 8h14l-1 12.5H6zM9 10.5V6.5a3 3 0 0 1 6 0v4" {...STROKE} />
	</>,
);
export const CartIcon = make(
	"CartIcon",
	<>
		<path d="M6.3 7h14.2l-2 7.5H7.8z" {...SOFT} />
		<path d="M2.5 3.5H5l2.8 11h10.7l2-7.5H6.3" {...STROKE} />
		<circle cx="9.5" cy="19" r="1.7" fill="currentColor" />
		<circle cx="17" cy="19" r="1.7" fill="currentColor" />
	</>,
);
/** Caixa com relógio: encomenda tem prazo. A caixa sozinha já é o catálogo (`CatalogIcon`). */
export const PackageClockIcon = make(
	"PackageClockIcon",
	<>
		<path d="M3 7.5 10 4l7 3.5v3.2M3 7.5v8l7 3.5" {...SOFT} />
		<path d="M3 7.5 10 4l7 3.5v3.2M3 7.5v8l7 3.5M3 7.5l7 3.5 7-3.5M10 11v8" {...STROKE} />
		<circle cx="17" cy="17" r="4.5" {...SOFT} />
		<circle cx="17" cy="17" r="4.5" {...STROKE} />
		<path d="M17 15v2.2l1.4 1" {...STROKE} />
	</>,
);
export const WrenchIcon = make(
	"WrenchIcon",
	<>
		<path
			d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"
			{...SOFT}
		/>
		<path
			d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z"
			{...STROKE}
		/>
	</>,
);
export const RulerIcon = make(
	"RulerIcon",
	<>
		<path d="M3.5 15.5 15.5 3.5l5 5-12 12z" {...SOFT} />
		<path d="M3.5 15.5 15.5 3.5l5 5-12 12zM6.5 12.5l1.8 1.8M9.5 9.5l2.6 2.6M12.5 6.5l1.8 1.8" {...STROKE} />
	</>,
);
export const ForkKnifeIcon = make(
	"ForkKnifeIcon",
	<>
		<path d="M17.5 3c-2 1.5-3 4-3 7v3h3z" {...SOFT} />
		<path d="M6.5 3v5.5a2.5 2.5 0 0 0 5 0V3M9 3v18M17.5 3c-2 1.5-3 4-3 7v3h3V3zM17.5 13v8" {...STROKE} />
	</>,
);
export const PillIcon = make(
	"PillIcon",
	<>
		<path d="M8.5 8.5l-5 5a4.95 4.95 0 0 0 7 7l5-5z" {...SOFT} />
		<path d="M3.5 13.5 13.5 3.5a4.95 4.95 0 0 1 7 7l-10 10a4.95 4.95 0 0 1-7-7zM8.5 8.5l7 7" {...STROKE} />
	</>,
);
export const PawIcon = make(
	"PawIcon",
	<>
		<path d="M12 12.5c-2.8 0-5.5 3.2-5.5 5.4 0 1.4 1 2.1 2.3 2.1 1.2 0 2-.6 3.2-.6s2 .6 3.2.6c1.3 0 2.3-.7 2.3-2.1 0-2.2-2.7-5.4-5.5-5.4z" {...SOFT} />
		<path
			d="M12 12.5c-2.8 0-5.5 3.2-5.5 5.4 0 1.4 1 2.1 2.3 2.1 1.2 0 2-.6 3.2-.6s2 .6 3.2.6c1.3 0 2.3-.7 2.3-2.1 0-2.2-2.7-5.4-5.5-5.4z"
			{...STROKE}
		/>
		<circle cx="5.8" cy="10.5" r="1.8" fill="currentColor" />
		<circle cx="9.5" cy="6.3" r="1.9" fill="currentColor" />
		<circle cx="14.5" cy="6.3" r="1.9" fill="currentColor" />
		<circle cx="18.2" cy="10.5" r="1.8" fill="currentColor" />
	</>,
);
