export type PaymentCredentials = Record<string, string>;

export type CheckoutRequest = {
  userId: string;
  subscriptionId: string;
  planCode: string;
  amountMinor: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
};

export type CheckoutResult = {
  checkoutUrl: string;
  externalReference: string;
};

export type VerifiedPaymentEvent = {
  eventId: string;
  subscriptionReference: string;
  outcome: "paid" | "failed" | "canceled";
  amountMinor?: number;
  currency?: string;
};

export interface PaymentGatewayAdapter {
  readonly providerId: string;
  validateCredentials(credentials: PaymentCredentials): Promise<void>;
  createCheckout(
    credentials: PaymentCredentials,
    request: CheckoutRequest,
  ): Promise<CheckoutResult>;
  verifyWebhook(
    credentials: PaymentCredentials,
    request: Request,
  ): Promise<VerifiedPaymentEvent>;
}
