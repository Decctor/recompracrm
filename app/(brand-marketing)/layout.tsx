import { FloatingWhatsApp } from "@/app/_components/FloatingWhatsApp";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
	return (
		<>
			{children}
			<FloatingWhatsApp />
		</>
	);
}
