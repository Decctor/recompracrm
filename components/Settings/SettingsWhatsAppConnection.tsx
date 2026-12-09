"use client";
import { appRoutes } from "@/lib/navigation/routes";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

/**
 * A conexão do WhatsApp saiu de Configurações para página própria em Canais. A seção fica no rail e
 * no `?view=meta-oauth` só para não quebrar quem procura o WhatsApp aqui ou tem um link antigo
 * (e-mails de reconexão já enviados, o retorno da Meta de uma tentativa em andamento): ela leva para
 * a página nova com os parâmetros de resultado da conexão, que a página nova lê e mostra.
 */
export default function SettingsWhatsAppConnection() {
	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();

	useEffect(() => {
		const params = new URLSearchParams(searchParams.toString());
		params.delete("view");
		const query = params.toString();
		router.replace(`${appRoutes.channels.whatsapp()}${query ? `?${query}` : ""}`);
	}, [pathname, router, searchParams]);

	return <p className="text-sm text-muted-foreground">Abrindo a página do WhatsApp…</p>;
}
