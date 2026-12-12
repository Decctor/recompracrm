"use client";

import Image from "next/image";
import { useState } from "react";

type TFeaturedStore = { nome: string; logoUrl: string };

export function FeaturedStoreLogos({ stores }: { stores: TFeaturedStore[] }) {
	const [failedUrls, setFailedUrls] = useState<string[]>([]);
	const visibleStores = stores.filter(({ logoUrl }) => !failedUrls.includes(logoUrl));
	if (!visibleStores.length) return null;

	return (
		<div className="mt-6 flex items-center gap-3 text-[14px] font-medium text-[#4b585d]">
			Confiado por:
			<ul className="flex -space-x-1">
				{visibleStores.map(({ nome, logoUrl }) => (
					<li
						key={logoUrl}
						title={nome}
						className="size-9 overflow-hidden rounded-full border-2 border-white bg-white shadow-[0_2px_6px_#1a3d7a24] ring-1 ring-[#1a3d7a12] sm:size-11"
					>
						<Image
							src={logoUrl}
							alt={nome}
							width={44}
							height={44}
							className="size-full object-cover"
							onError={() => setFailedUrls((urls) => [...urls, logoUrl])}
						/>
					</li>
				))}
			</ul>
		</div>
	);
}
