import axios from "axios";
import { toast } from "sonner";
import { createCn } from "cn/config";

// Os utilitários de tipografia de styles/globals.css (`text-label`, `text-micro`, `text-numeric`)
// são desconhecidos do motor de merge, que lê todo `text-*` desconhecido como cor: em
// `cn("text-micro", "text-muted-foreground")` a cor "vencia" e o tamanho sumia. Declarados aqui,
// `text-label`/`text-micro` disputam com `text-sm`/`text-xs` (tamanho) e `text-numeric` com nada.
export const cn = createCn({
	extend: {
		classGroups: {
			"font-size": [{ text: ["label", "micro"] }],
			"text-numeric": ["text-numeric"],
		},
	},
});

export function absoluteUrl(path: string) {
	return new URL(path, process.env.NEXT_PUBLIC_APP_URL).href;
}
export function isEmpty(value: any) {
	return value == null || (typeof value === "string" && value.trim().length === 0);
}

function getLevenshteinDistance(string1: string, string2: string) {
	const matrix = Array(string1.length + 1)
		.fill(null)
		.map(() => Array(string2.length + 1).fill(null));

	for (let i = 0; i <= string1.length; i++) {
		matrix[i][0] = i;
	}

	for (let j = 0; j <= string2.length; j++) {
		matrix[0][j] = j;
	}

	for (let i = 1; i <= string1.length; i++) {
		for (let j = 1; j <= string2.length; j++) {
			const indicator = string1[i - 1] === string2[j - 1] ? 0 : 1;
			matrix[i][j] = Math.min(matrix[i - 1][j] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j - 1] + indicator);
		}
	}

	return matrix[string1.length][string2.length];
}
export function calculateStringSimilarity(string1: string, string2: string) {
	const maxLength = Math.max(string1.length, string2.length);
	const distance = getLevenshteinDistance(string1, string2);
	const similarity = (maxLength - distance) / maxLength;
	const similarityPercentage = similarity * 100;

	return similarityPercentage;
}

export async function copyToClipboard(text: string | undefined) {
	if (!text) {
		toast.error("Conteúdo não disponível para cópia.");
		return;
	}

	try {
		await navigator.clipboard.writeText(text);
		toast.success("Copiado para área de transferência.");
	} catch (err) {
		toast.error("Erro ao copiar para área de transferência.");
		console.error("Failed to copy:", err);
	}
}

type ViaCEPSuccessfulReturn = {
	cep: string;
	logradouro: string;
	complemento: string;
	bairro: string;
	localidade: string;
	uf: string;
	ibge: string;
	gia: string;
	ddd: string;
	siafi: string;
};
export async function getCEPInfo(cep: string): Promise<ViaCEPSuccessfulReturn | null> {
	try {
		const { data } = await axios.get(`https://viacep.com.br/ws/${cep.replace("-", "")}/json/`);
		if (data.erro) throw new Error("Erro");
		return data;
	} catch (error) {
		toast.error("Erro ao buscar informações à partir do CEP.");
		return null;
	}
}
