import type { Metadata } from "next";
import PaymentPage from "./payment-page";

export const metadata: Metadata = { title: "Pagamento", robots: { index: false, follow: false }, referrer: "no-referrer" };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
	return <PaymentPage token={(await params).token} />;
}
