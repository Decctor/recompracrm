import "server-only";
import { hkdfSync } from "node:crypto";
import { readIntegrationSecretsKey } from "@/lib/integrations/secrets";

/** Chave do cookie de acesso ao ranking, separada por domínio da chave AES; nunca exposta nem gravada. */
export function getSellerRankingAccessKey() {
	return Buffer.from(hkdfSync("sha256", readIntegrationSecretsKey(), Buffer.alloc(0), "seller-ranking-access-key:v1", 32));
}
