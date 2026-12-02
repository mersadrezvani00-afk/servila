import { PaymentProviderError } from "@/lib/payments/provider";

export function toZarinpalAmount(
  amountInStoredUnits: number,
  currency: string,
) {
  if (!Number.isSafeInteger(amountInStoredUnits) || amountInStoredUnits <= 0) {
    throw new PaymentProviderError(
      "Payment amount is invalid.",
      "PAYMENT_AMOUNT_INVALID",
    );
  }

  const normalizedCurrency = currency.trim().toUpperCase();
  if (normalizedCurrency === "IRR") return amountInStoredUnits;
  if (normalizedCurrency === "TOMAN") {
    const amountInRials = amountInStoredUnits * 10;
    if (!Number.isSafeInteger(amountInRials)) {
      throw new PaymentProviderError(
        "Payment amount is too large.",
        "PAYMENT_AMOUNT_INVALID",
      );
    }
    return amountInRials;
  }

  throw new PaymentProviderError(
    "Zarinpal only supports IRR/TOMAN payments.",
    "PAYMENT_CURRENCY_UNSUPPORTED",
  );
}
