"use client";

import { WhatsappIcon } from "@/components/icons";
import SelectInput from "@/components/Inputs/SelectInput";
import TextareaInput from "@/components/Inputs/TextareaInput";
import TextInput from "@/components/Inputs/TextInput";
import { Button } from "@/components/ui/button";
import ResponsiveMenu from "@/components/Utils/ResponsiveMenu";
import ResponsiveMenuSection from "@/components/Utils/ResponsiveMenuSection";
import { getErrorMessage } from "@/lib/errors";
import { formatNameAsInitials, formatToPhone } from "@/lib/formatting";
import { updateWhatsappBusinessProfile, updateWhatsappProfilePhoto } from "@/lib/mutations/whatsapp-connections";
import { useWhatsappBusinessProfile } from "@/lib/queries/whatsapp-connections";
import { cn } from "@/lib/utils";
import {
	type TWhatsappBusinessProfile,
	WHATSAPP_BUSINESS_PROFILE_LIMITS,
	WHATSAPP_BUSINESS_VERTICAL_LABELS,
	WHATSAPP_PROFILE_PHOTO_LIMITS,
	WhatsappBusinessProfileSchema,
} from "@/lib/whatsapp/business-profile";
import { WhatsappBusinessVerticalEnum } from "@/schemas/enums";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, Camera, Globe, Loader2, Mail, MapPin, MessageCircle, Phone, Store } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/*
 * Edição do perfil comercial de um número só na API — o que o cliente vê ao tocar no nome da loja.
 * Salvar grava na Meta na hora; a prévia ao lado mostra o resultado no WhatsApp enquanto se digita.
 * A foto sobe assim que é escolhida (recortada em quadrado, 640×640, JPEG). O nome de exibição tem
 * pedido próprio, com revisão da Meta (ControlWhatsappDisplayName). Números em coexistência não
 * abrem este modal: lá tudo muda pelo app WhatsApp Business.
 */

type ControlWhatsappBusinessProfileProps = {
	phoneId: string;
	displayName: string;
	phoneNumber: string;
	closeModal: () => void;
	callbacks?: {
		onSuccess?: () => void;
	};
};

const EMPTY_PROFILE: TWhatsappBusinessProfile = { sobre: "", descricao: "", endereco: "", email: "", sites: [], categoria: "UNDEFINED" };

const VERTICAL_OPTIONS = WhatsappBusinessVerticalEnum.options
	.filter((value) => value !== "UNDEFINED")
	.map((value) => ({ id: value, value, label: WHATSAPP_BUSINESS_VERTICAL_LABELS[value] }))
	.sort((a, b) => (a.value === "OTHER" ? 1 : b.value === "OTHER" ? -1 : a.label.localeCompare(b.label, "pt-BR")));

/**
 * Recorta o centro em quadrado e reduz para o lado que a Meta mostra, em JPEG com fundo branco
 * (transparência vira preto no WhatsApp).
 */
async function toSquareProfileJpeg(file: File): Promise<Blob> {
	const bitmap = await createImageBitmap(file);
	const side = Math.min(bitmap.width, bitmap.height);
	if (side < WHATSAPP_PROFILE_PHOTO_LIMITS.ladoMinimo) {
		throw new Error(`A foto precisa ter pelo menos ${WHATSAPP_PROFILE_PHOTO_LIMITS.ladoMinimo} pixels de lado.`);
	}
	const target = WHATSAPP_PROFILE_PHOTO_LIMITS.lado;
	const canvas = document.createElement("canvas");
	canvas.width = target;
	canvas.height = target;
	const context = canvas.getContext("2d");
	if (!context) throw new Error("Não deu para preparar a foto neste navegador.");
	context.fillStyle = "#ffffff";
	context.fillRect(0, 0, target, target);
	context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, target, target);
	bitmap.close();
	return new Promise((resolve, reject) => {
		canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Não deu para preparar a foto."))), "image/jpeg", 0.9);
	});
}

export function ControlWhatsappBusinessProfile({ phoneId, displayName, phoneNumber, closeModal, callbacks }: ControlWhatsappBusinessProfileProps) {
	const queryClient = useQueryClient();
	const { data, isLoading, error, queryKey } = useWhatsappBusinessProfile({ phoneId });
	const profile = data?.perfil ?? null;
	const [state, setState] = useState<TWhatsappBusinessProfile>(EMPTY_PROFILE);
	const [photoPreview, setPhotoPreview] = useState<string | null>(null);
	const photoInput = useRef<HTMLInputElement>(null);
	useEffect(() => () => (photoPreview ? URL.revokeObjectURL(photoPreview) : undefined), [photoPreview]);

	const photo = useMutation({
		mutationKey: ["update-whatsapp-profile-photo", phoneId],
		mutationFn: async (file: File) => {
			const blob = await toSquareProfileJpeg(file);
			const result = await updateWhatsappProfilePhoto({ phoneId, file: blob });
			return { result, preview: URL.createObjectURL(blob) };
		},
		onSuccess: ({ result, preview }) => {
			setPhotoPreview(preview);
			toast.success(result.message);
			queryClient.invalidateQueries({ queryKey });
		},
		onError: (err) => toast.error(getErrorMessage(err)),
	});

	function handlePhotoChosen(file: File | undefined) {
		if (!file) return;
		if (!WHATSAPP_PROFILE_PHOTO_LIMITS.tipos.includes(file.type as never)) return toast.error("Escolha uma foto em JPG ou PNG.");
		if (file.size > WHATSAPP_PROFILE_PHOTO_LIMITS.tamanhoMaximo) return toast.error("A foto pode ter até 5 MB.");
		photo.mutate(file);
	}
	const photoUrl = photoPreview ?? profile?.fotoUrl ?? null;

	// Os dois campos de site são texto livre enquanto se digita; viram a lista `sites` ao salvar.
	const [siteDrafts, setSiteDrafts] = useState<[string, string]>(["", ""]);

	// Hidrata uma vez: a consulta recarrega depois da troca de foto, e o rascunho não pode se perder.
	const hydrated = useRef(false);
	useEffect(() => {
		if (!profile || hydrated.current) return;
		hydrated.current = true;
		const { fotoUrl: _photo, ...editable } = profile;
		setState(editable);
		setSiteDrafts([profile.sites[0] ?? "", profile.sites[1] ?? ""]);
	}, [profile]);

	function update<K extends keyof TWhatsappBusinessProfile>(key: K, value: TWhatsappBusinessProfile[K]) {
		setState((current) => ({ ...current, [key]: value }));
	}

	const { mutate, isPending } = useMutation({
		mutationKey: ["update-whatsapp-business-profile", phoneId],
		mutationFn: updateWhatsappBusinessProfile,
		onSuccess: (data) => {
			toast.success(data.message);
			callbacks?.onSuccess?.();
			queryClient.invalidateQueries({ queryKey });
			closeModal();
		},
		onError: (err) => toast.error(getErrorMessage(err)),
	});

	function handleSave() {
		const sites = siteDrafts.map((site) => site.trim()).filter((site) => site.length > 0);
		const parsed = WhatsappBusinessProfileSchema.safeParse({ ...state, sites });
		if (!parsed.success) {
			toast.error(parsed.error.errors[0]?.message ?? "Confira os campos do perfil.");
			return;
		}
		mutate({ phoneId, profile: parsed.data });
	}

	return (
		<ResponsiveMenu
			menuTitle="EDITAR PERFIL DA EMPRESA"
			menuDescription="O que o cliente vê ao tocar no nome da loja. Salvar envia para a Meta na hora."
			menuActionButtonText="SALVAR NO WHATSAPP"
			menuCancelButtonText="CANCELAR"
			actionFunction={handleSave}
			actionIsLoading={isPending}
			stateIsLoading={isLoading}
			// Uma recarga que falha depois da troca de foto mantém o perfil já lido: o rascunho não some.
			stateError={
				data
					? profile
						? null
						: (data.perfilErro ?? "Não deu para ler o perfil na Meta agora. Tente de novo em instantes.")
					: error
						? getErrorMessage(error)
						: null
			}
			closeMenu={closeModal}
			dialogVariant="lg"
			drawerVariant="lg"
		>
			<div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
				<div className="flex min-w-0 flex-col gap-6">
					<ResponsiveMenuSection title="PERFIL" icon={<Store className="size-3.5" />}>
						<div className="flex flex-wrap items-center gap-3">
							<span className="relative">
								<ProfilePhoto url={photoUrl} name={displayName} className="size-12 text-base" />
								{photo.isPending ? (
									<span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 text-white">
										<Loader2 className="size-4 animate-spin" />
									</span>
								) : null}
							</span>
							<span className="flex min-w-0 flex-1 flex-col gap-0.5">
								<span className="text-sm font-medium tracking-tight text-foreground/80">Foto do perfil</span>
								<span className="text-micro font-normal text-muted-foreground">
									JPG ou PNG até 5 MB. Recortamos no centro, em quadrado, e enviamos para a Meta assim que você escolher.
								</span>
							</span>
							<input
								ref={photoInput}
								type="file"
								accept={WHATSAPP_PROFILE_PHOTO_LIMITS.tipos.join(",")}
								className="hidden"
								onChange={(event) => {
									handlePhotoChosen(event.target.files?.[0]);
									event.target.value = "";
								}}
							/>
							<Button variant="outline" size="sm" className="gap-1.5" disabled={photo.isPending} onClick={() => photoInput.current?.click()}>
								<Camera className="size-3.5" />
								{photo.isPending ? "Enviando…" : "Trocar foto"}
							</Button>
						</div>
						<div className="flex flex-col gap-1">
							<TextInput
								label="Recado"
								placeholder="Ex.: Cashback em toda compra. Seg a sáb, 8h às 19h."
								value={state.sobre}
								maxLength={WHATSAPP_BUSINESS_PROFILE_LIMITS.sobre}
								handleChange={(value) => update("sobre", value)}
							/>
							<CharCount value={state.sobre} max={WHATSAPP_BUSINESS_PROFILE_LIMITS.sobre} prefix="Aparece embaixo do nome · " />
						</div>
						<div className="flex flex-col gap-1">
							<TextareaInput
								label="Descrição"
								placeholder="O que a loja vende, desde quando, como entrega."
								value={state.descricao}
								maxLength={WHATSAPP_BUSINESS_PROFILE_LIMITS.descricao}
								handleChange={(value) => update("descricao", value)}
							/>
							<CharCount value={state.descricao} max={WHATSAPP_BUSINESS_PROFILE_LIMITS.descricao} />
						</div>
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<SelectInput
								label="Categoria"
								value={state.categoria === "UNDEFINED" ? null : state.categoria}
								resetOptionLabel="Escolha a categoria"
								options={VERTICAL_OPTIONS}
								handleChange={(value) => update("categoria", WhatsappBusinessVerticalEnum.parse(value))}
								onReset={() => update("categoria", "UNDEFINED")}
							/>
							<TextInput label="E-mail" placeholder="contato@loja.com.br" value={state.email} handleChange={(value) => update("email", value)} />
						</div>
						<TextInput
							label="Endereço"
							placeholder="Rua, número, bairro e cidade"
							value={state.endereco}
							maxLength={WHATSAPP_BUSINESS_PROFILE_LIMITS.endereco}
							handleChange={(value) => update("endereco", value)}
						/>
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							{(["Site", "Segundo site"] as const).map((label, index) => (
								<TextInput
									key={label}
									label={label}
									placeholder="https://"
									value={siteDrafts[index] ?? ""}
									handleChange={(value) => {
										setSiteDrafts((current) => (index === 0 ? [value, current[1]] : [current[0], value]));
									}}
								/>
							))}
						</div>
					</ResponsiveMenuSection>
				</div>

				<WhatsappProfilePreview profile={state} photoUrl={photoUrl} displayName={displayName} phoneNumber={phoneNumber} siteDrafts={siteDrafts} />
			</div>
		</ResponsiveMenu>
	);
}

function CharCount({ value, max, prefix = "" }: { value: string; max: number; prefix?: string }) {
	const near = value.length > max * 0.9;
	return (
		<span className={cn("text-micro tabular-nums", near ? "text-warning-surface-foreground" : "text-muted-foreground")}>
			{prefix}
			{value.length} de {max}
		</span>
	);
}

function ProfilePhoto({ url, name, className }: { url: string | null; name: string; className?: string }) {
	const initials = (formatNameAsInitials(name.trim()) || "W").toUpperCase();
	if (url) return <img src={url} alt="" referrerPolicy="no-referrer" className={cn("shrink-0 rounded-full object-cover", className)} />;
	return (
		<span className={cn("flex shrink-0 items-center justify-center rounded-full bg-brand font-black text-brand-foreground", className)}>
			{initials}
		</span>
	);
}

/** O perfil como aparece no WhatsApp do cliente, com o que está no formulário agora. */
function WhatsappProfilePreview({
	profile,
	photoUrl,
	displayName,
	phoneNumber,
	siteDrafts,
}: {
	profile: TWhatsappBusinessProfile;
	photoUrl: string | null;
	displayName: string;
	phoneNumber: string;
	siteDrafts: [string, string];
}) {
	const sites = siteDrafts.map((site) => site.trim().replace(/^https?:\/\//i, "")).filter((site) => site.length > 0);
	const rows = [
		{ icon: Building2, text: profile.descricao },
		{ icon: Store, text: profile.categoria === "UNDEFINED" ? "" : WHATSAPP_BUSINESS_VERTICAL_LABELS[profile.categoria] },
		{ icon: MapPin, text: profile.endereco },
		{ icon: Mail, text: profile.email },
		...sites.map((site) => ({ icon: Globe, text: site })),
	].filter((row) => row.text.length > 0);

	return (
		<aside aria-label="Prévia no WhatsApp" className="flex flex-col gap-2 lg:sticky lg:top-0 lg:self-start">
			<span className="flex items-center gap-1.5 text-label text-muted-foreground">
				<WhatsappIcon className="size-3 text-[#1a9e4a]" />
				Como o cliente vê no WhatsApp
			</span>
			<div className="overflow-hidden rounded-2xl border border-border bg-[#f0f2f5] font-[system-ui] text-[#111b21]">
				<div className="flex flex-col items-center gap-1 bg-white px-4 pt-5 pb-4 text-center">
					<ProfilePhoto url={photoUrl} name={displayName} className="size-20 text-2xl" />
					<b className="mt-2 text-lg leading-tight">{displayName}</b>
					<span className="text-xs text-[#667781]">Conta comercial · {formatToPhone(phoneNumber)}</span>
					<div className="mt-3 grid w-full grid-cols-3 gap-2">
						{[
							{ icon: MessageCircle, label: "Conversar" },
							{ icon: Phone, label: "Ligar" },
							{ icon: Globe, label: "Site" },
						].map(({ icon: Icon, label }) => (
							<span key={label} className="flex flex-col items-center gap-1 rounded-xl border border-[#e9edef] py-2 text-[11px] text-[#008069]">
								<Icon className="size-4" />
								{label}
							</span>
						))}
					</div>
				</div>
				<div className="mt-2 bg-white px-4 py-3 text-sm">{profile.sobre ? profile.sobre : <span className="text-[#8696a0] italic">Sem recado</span>}</div>
				<div className="mt-2 flex flex-col bg-white">
					{rows.length > 0 ? (
						rows.map(({ icon: Icon, text }, index) => (
							<span
								key={`${text}-${index}`}
								className="flex items-start gap-3 border-t border-[#f0f2f5] px-4 py-2.5 text-[13px] leading-snug first:border-t-0"
							>
								<Icon className="mt-0.5 size-4 shrink-0 text-[#8696a0]" />
								<span className="min-w-0 break-words">{text}</span>
							</span>
						))
					) : (
						<span className="px-4 py-3 text-[13px] text-[#8696a0] italic">Sem descrição, endereço ou site</span>
					)}
				</div>
			</div>
		</aside>
	);
}
