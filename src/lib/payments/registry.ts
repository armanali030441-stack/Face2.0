import "server-only";
import { AppError } from "@/lib/errors";
import type { PaymentGatewayAdapter } from "@/lib/payments/types";

const adapters = new Map<string, PaymentGatewayAdapter>();

export function registerPaymentGateway(adapter: PaymentGatewayAdapter) {
  const providerId = adapter.providerId.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,79}$/.test(providerId)) {
    throw new AppError("Payment adapter has an invalid provider ID.", 500, "INVALID_ADAPTER");
  }
  if (adapters.has(providerId)) {
    throw new AppError("Payment adapter is already registered.", 500, "DUPLICATE_ADAPTER");
  }
  adapters.set(providerId, adapter);
}

export function getPaymentGateway(providerId: string) {
  const adapter = findPaymentGateway(providerId);
  if (!adapter) {
    throw new AppError(
      "No adapter is installed for the configured payment provider.",
      409,
      "PAYMENT_ADAPTER_UNAVAILABLE",
    );
  }
  return adapter;
}

export function findPaymentGateway(providerId: string) {
  return adapters.get(providerId);
}
