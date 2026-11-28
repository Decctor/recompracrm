import axios from "axios";
import type { TUpdateBradescoCredentialsInput, TUpdateBradescoCredentialsOutput } from "@/app/api/integrations/bradesco/route";
export async function updateBradescoCredentials(input: TUpdateBradescoCredentialsInput) {
	return (await axios.patch<TUpdateBradescoCredentialsOutput>("/api/integrations/bradesco", input)).data;
}
import type {
	TCreateBradescoIntegrationInput,
	TCreateBradescoIntegrationOutput,
	TDeleteBradescoIntegrationInput,
	TDeleteBradescoIntegrationOutput,
} from "@/app/api/integrations/bradesco/route";
export async function createBradescoIntegration(input: TCreateBradescoIntegrationInput) {
	return (await axios.post<TCreateBradescoIntegrationOutput>("/api/integrations/bradesco", input)).data;
}
export async function deleteBradescoIntegration(input: TDeleteBradescoIntegrationInput) {
	return (await axios.delete<TDeleteBradescoIntegrationOutput>("/api/integrations/bradesco", { data: input })).data;
}
