import type { ReactNode } from "react";
import { INTEGRATION_CATEGORIES, type TIntegrationCategoryId } from "./integration-categories";

/** Uma categoria da página de integrações: título, para que serve e a grade de cards. */
export function IntegrationCategorySection({ id, children }: { id: TIntegrationCategoryId; children: ReactNode }) {
	const category = INTEGRATION_CATEGORIES.find((row) => row.id === id)!;
	return (
		<section aria-labelledby={`integracoes-${id}`} className="flex w-full flex-col gap-4">
			<div className="flex flex-col gap-1">
				<h2 id={`integracoes-${id}`} className="text-lg font-bold tracking-tight">
					{category.titulo}
				</h2>
				<p className="max-w-[70ch] text-sm text-muted-foreground">{category.descricao}</p>
			</div>
			<div className="flex w-full flex-wrap items-stretch gap-x-6 gap-y-4">{children}</div>
		</section>
	);
}
