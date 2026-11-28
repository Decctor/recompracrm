export class PaymentChargeProviderError extends Error {
	constructor(
		message: string,
		public readonly definitive: boolean,
	) {
		super(message);
	}
}
