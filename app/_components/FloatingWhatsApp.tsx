"use client";

import { BrandLogo } from "@/components/Brand/BrandLogo";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FaWhatsapp } from "react-icons/fa6";
import styles from "./FloatingWhatsApp.module.css";
import { TrackedAnchor } from "./ledger/TrackedLink";
import { getMarketingWhatsAppHref } from "./marketing-whatsapp";

const INTERACTIVE = 'a[href], button, input, textarea, select, summary, video, iframe, [role="button"], [role="slider"], footer';

export function FloatingWhatsApp() {
	const pathname = usePathname();
	const corner = useRef<HTMLDivElement>(null);
	const [blocked, setBlocked] = useState(true);

	useEffect(() => {
		const element = corner.current;
		if (!element) return;

		// Restringe a observação ao canto do botão. O navegador detecta colisões sem
		// precisar medir todos os controles a cada evento de rolagem.
		let observer: IntersectionObserver;
		const observeCorner = () => {
			observer?.disconnect();
			const { top, left } = element.getBoundingClientRect();
			const overlaps = new Set<Element>();
			observer = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						if (entry.isIntersecting) overlaps.add(entry.target);
						else overlaps.delete(entry.target);
					}
					setBlocked(overlaps.size > 0);
				},
				{ rootMargin: `${8 - top}px 0px 0px ${8 - left}px` },
			);
			for (const control of document.querySelectorAll(INTERACTIVE)) {
				if (!element.contains(control)) observer.observe(control);
			}
		};
		observeCorner();
		window.addEventListener("resize", observeCorner);
		return () => {
			window.removeEventListener("resize", observeCorner);
			observer.disconnect();
		};
	}, [pathname]);

	if (!pathname) return null;
	const support = pathname === "/help" || pathname.startsWith("/help/");
	const label = support ? "Falar com o suporte pelo WhatsApp" : "Falar com o RecompraCRM pelo WhatsApp";

	return (
		<div ref={corner} className={styles.corner} data-blocked={blocked}>
			<TrackedAnchor
				href={getMarketingWhatsAppHref(pathname)}
				target="_blank"
				rel="noopener noreferrer"
				aria-label={label}
				title={label}
				event="landing_cta_clicked"
				controlEvent="contact"
				properties={{ cta_id: "floating_whatsapp", location: "floating", page_path: pathname }}
				className="relative flex size-12 items-center justify-center rounded-full border-2 border-white bg-[#128c52] text-white shadow-[0_6px_18px_-4px_#0b3d3452,0_2px_4px_#0b16281a] transition-colors hover:bg-[#0c7744] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#24549c] sm:size-14"
			>
				<FaWhatsapp aria-hidden className="size-7 sm:size-8" />
				<BrandLogo lockup="icon-badge" tone="color" alt="" className="absolute -right-1 -bottom-1 size-5 rounded-full ring-2 ring-white sm:size-[22px]" />
			</TrackedAnchor>
		</div>
	);
}
