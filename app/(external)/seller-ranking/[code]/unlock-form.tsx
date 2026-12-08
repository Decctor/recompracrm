"use client";

import { Button } from "@/components/ui/button";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { getErrorMessage } from "@/lib/errors";
import { createSellerRankingAccess } from "@/lib/mutations/seller-competitions";
import { useMutation } from "@tanstack/react-query";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { LockKeyhole } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

const OPERATOR_PASSWORD_LENGTH = 5;

/**
 * A porta da página do ranking: a senha de operador (a mesma do caixa) prova que quem abriu é o
 * vendedor do link. Liberado, o cookie vale para este aparelho e a página recarrega com o placar.
 */
export function SellerRankingUnlockForm({ code }: { code: string }) {
	const router = useRouter();
	const inputId = useId();
	const [password, setPassword] = useState("");
	const { mutate, isPending, error, reset } = useMutation({
		mutationKey: ["create-seller-ranking-access"],
		mutationFn: createSellerRankingAccess,
		onSuccess: () => router.refresh(),
		onError: () => setPassword(""),
	});
	const submit = (value: string) => {
		if (value.length < OPERATOR_PASSWORD_LENGTH || isPending) return;
		mutate({ code, password: value });
	};

	return (
		<form
			className="flex flex-col items-center gap-4 rounded-xl border border-border bg-card px-4 py-8 text-center"
			onSubmit={(event) => {
				event.preventDefault();
				submit(password);
			}}
		>
			<div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
				<LockKeyhole className="size-6" />
			</div>
			<div className="flex flex-col gap-1">
				<label htmlFor={inputId} className="text-base font-bold">
					Digite sua senha de operador
				</label>
				<p className="text-sm text-muted-foreground">É a mesma senha que você usa no caixa. Pedimos uma vez neste aparelho, para o seu ranking não abrir no celular de outra pessoa.</p>
			</div>
			<InputOTP
				id={inputId}
				maxLength={OPERATOR_PASSWORD_LENGTH}
				pattern={REGEXP_ONLY_DIGITS}
				inputMode="numeric"
				autoComplete="off"
				pushPasswordManagerStrategy="none"
				value={password}
				onChange={(value) => {
					if (error) reset();
					setPassword(value);
				}}
				onComplete={submit}
				disabled={isPending}
				containerClassName="justify-center"
				autoFocus
			>
				<InputOTPGroup>
					{Array.from({ length: OPERATOR_PASSWORD_LENGTH }, (_, index) => (
						<InputOTPSlot key={index} index={index} className="size-12 text-lg" />
					))}
				</InputOTPGroup>
			</InputOTP>
			{error ? (
				<p role="alert" className="text-sm font-medium text-destructive">
					{getErrorMessage(error)}
				</p>
			) : null}
			<Button type="submit" disabled={isPending || password.length < OPERATOR_PASSWORD_LENGTH} className="w-full max-w-xs">
				{isPending ? "CONFERINDO..." : "VER MEU RANKING"}
			</Button>
			<p className="text-xs text-muted-foreground">Não lembra a senha? Peça ao seu gestor para reenviar.</p>
		</form>
	);
}
