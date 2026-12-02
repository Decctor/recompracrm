import type {
	TCreateOrganizationInput,
	TCreateOrganizationOutput,
	TDeleteOrganizationInput,
	TDeleteOrganizationOutput,
	TUpdateOrganizationInput,
	TUpdateOrganizationOutput,
} from "@/app/api/admin/organizations/route";
import type { TJoinAsMemberAdminInput, TJoinAsMemberAdminOutput } from "@/app/api/admin/organizations/join-as-member/route";
import type {
	TCreateOrganizationManualPaymentInput,
	TCreateOrganizationManualPaymentOutput,
	TDeleteOrganizationManualPaymentInput,
	TDeleteOrganizationManualPaymentOutput,
} from "@/app/api/admin/organizations/manual-payments/route";
import type {
	TUpdateOrganizationSubscriptionAccessInput,
	TUpdateOrganizationSubscriptionAccessOutput,
} from "@/app/api/admin/organizations/subscription-access/route";
import type { TUpdateUserAdminInput, TUpdateUserAdminOutput } from "@/app/api/admin/users/route";
import axios from "axios";

export async function createOrganization(input: TCreateOrganizationInput) {
	const response = await axios.post<TCreateOrganizationOutput>("/api/admin/organizations", input);
	return response.data;
}

export async function joinAsMember(input: TJoinAsMemberAdminInput) {
	const response = await axios.post<TJoinAsMemberAdminOutput>("/api/admin/organizations/join-as-member", input);
	return response.data;
}

export async function updateOrganization(input: TUpdateOrganizationInput) {
	const response = await axios.put<TUpdateOrganizationOutput>("/api/admin/organizations", input);
	return response.data;
}

export async function deleteOrganization(input: TDeleteOrganizationInput) {
	const response = await axios.delete<TDeleteOrganizationOutput>(`/api/admin/organizations?id=${input.organizationId}`);
	return response.data;
}

export async function updateUserAsAdmin(input: TUpdateUserAdminInput) {
	const response = await axios.put<TUpdateUserAdminOutput>("/api/admin/users", input);
	return response.data;
}

export async function updateOrganizationSubscriptionAccess(input: TUpdateOrganizationSubscriptionAccessInput) {
	const response = await axios.put<TUpdateOrganizationSubscriptionAccessOutput>("/api/admin/organizations/subscription-access", input);
	return response.data;
}

export async function createOrganizationManualPayment(input: TCreateOrganizationManualPaymentInput) {
	const response = await axios.post<TCreateOrganizationManualPaymentOutput>("/api/admin/organizations/manual-payments", input);
	return response.data;
}

export async function deleteOrganizationManualPayment(input: TDeleteOrganizationManualPaymentInput) {
	const searchParams = new URLSearchParams({ organizationId: input.organizationId, paymentId: input.paymentId });
	const response = await axios.delete<TDeleteOrganizationManualPaymentOutput>(`/api/admin/organizations/manual-payments?${searchParams.toString()}`);
	return response.data;
}
