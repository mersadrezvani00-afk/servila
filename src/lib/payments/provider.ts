export type PaymentMetadata = Record<
  string,
  boolean | number | string | null | undefined
>;

export type CreateProviderPaymentInput = {
  amount: number;
  callbackUrl: string;
  description: string;
  metadata: PaymentMetadata;
};

export type CreateProviderPaymentResult = {
  authority: string;
  paymentUrl: string;
};

export type VerifyProviderPaymentInput = {
  amount: number;
  authority: string;
};

export type VerifyProviderPaymentResult = {
  alreadyVerified?: boolean;
  refId?: string;
  success: boolean;
};

export interface PaymentProviderAdapter {
  readonly name: "ZARINPAL";
  createPayment(
    input: CreateProviderPaymentInput,
  ): Promise<CreateProviderPaymentResult>;
  verifyPayment(
    input: VerifyProviderPaymentInput,
  ): Promise<VerifyProviderPaymentResult>;
}

export class PaymentProviderError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "PaymentProviderError";
  }
}
