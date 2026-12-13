import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import { POST } from "./route";

const mocks = vi.hoisted(() => {
  const queryRaw = vi.fn();
  const findPending = vi.fn();
  const createSubscription = vi.fn();
  const updateSubscription = vi.fn();
  const createTransactionalAudit = vi.fn();
  const transactionClient = {
    $queryRaw: queryRaw,
    subscription: {
      findFirst: findPending,
      create: createSubscription,
      update: updateSubscription,
    },
    auditLog: { create: createTransactionalAudit },
  };
  const transaction = vi.fn();
  const createCheckout = vi.fn();

  return {
    requireUser: vi.fn(),
    consumeRateLimit: vi.fn(),
    findSettings: vi.fn(),
    findPlan: vi.fn(),
    findPaymentConfiguration: vi.fn(),
    decryptCredentials: vi.fn(),
    getPaymentGateway: vi.fn(),
    createCheckout,
    createAudit: vi.fn(),
    queryRaw,
    findPending,
    createSubscription,
    updateSubscription,
    createTransactionalAudit,
    transactionClient,
    transaction,
  };
});

vi.mock("server-only", () => ({}));

vi.mock("@/lib/auth/permissions", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    platformSettings: { findUnique: mocks.findSettings },
    plan: { findUnique: mocks.findPlan },
    paymentProviderConfiguration: {
      findUnique: mocks.findPaymentConfiguration,
    },
    auditLog: { create: mocks.createAudit },
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/lib/redis", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
}));

vi.mock("@/lib/payments/credentials", () => ({
  decryptPaymentCredentials: mocks.decryptCredentials,
}));

vi.mock("@/lib/payments/registry", () => ({
  getPaymentGateway: mocks.getPaymentGateway,
}));

describe("POST /api/payments/checkout", () => {
  const previousAppUrl = process.env.APP_URL;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env.APP_URL = "http://localhost:3000";
    mocks.requireUser.mockResolvedValue({
      id: "user-id",
      email: "user@example.invalid",
      role: "USER",
    });
    mocks.consumeRateLimit.mockResolvedValue({ allowed: true });
    mocks.findSettings.mockResolvedValue({ freeModeEnabled: false });
    mocks.findPlan.mockResolvedValue({
      id: "plan-id",
      code: "plus",
      enabled: true,
      isFree: false,
      amountMinor: 1299,
      currency: "USD",
    });
    mocks.findPaymentConfiguration.mockResolvedValue({
      providerId: "test-provider",
      isConfigured: true,
      isActive: true,
      credentialsCipher: "encrypted-test-credentials",
    });
    mocks.decryptCredentials.mockReturnValue({ apiKey: "test-secret" });
    mocks.getPaymentGateway.mockReturnValue({
      createCheckout: mocks.createCheckout,
    });
    mocks.createCheckout.mockResolvedValue({
      checkoutUrl: "https://payments.example.invalid/session/1",
      externalReference: "provider-reference-1",
    });
    mocks.queryRaw.mockResolvedValue([]);
    mocks.findPending.mockResolvedValue(null);
    mocks.createSubscription.mockResolvedValue({ id: "subscription-id" });
    mocks.updateSubscription.mockResolvedValue({});
    mocks.createTransactionalAudit.mockResolvedValue({});
    mocks.createAudit.mockResolvedValue({});
    mocks.transaction.mockImplementation(
      (callback: (client: typeof mocks.transactionClient) => Promise<unknown>) =>
        callback(mocks.transactionClient),
    );
  });

  afterEach(() => {
    if (previousAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = previousAppUrl;
  });

  function checkoutRequest() {
    return new Request("http://localhost/api/payments/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planCode: "plus" }),
    });
  }

  it("blocks checkout while Global Free Mode is enabled", async () => {
    mocks.findSettings.mockResolvedValue({ freeModeEnabled: true });

    const response = await POST(checkoutRequest());

    expect(response.status).toBe(409);
    expect(mocks.findPlan).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.createCheckout).not.toHaveBeenCalled();
  });

  it("fails closed when no payment provider is configured and active", async () => {
    mocks.findPaymentConfiguration.mockResolvedValue(null);

    const response = await POST(checkoutRequest());

    expect(response.status).toBe(503);
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.createCheckout).not.toHaveBeenCalled();
  });

  it("creates a pending checkout with the server-selected amount and audit trail", async () => {
    const response = await POST(checkoutRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      checkoutUrl: "https://payments.example.invalid/session/1",
      subscriptionId: "subscription-id",
    });
    expect(mocks.queryRaw).toHaveBeenCalledOnce();
    expect(mocks.findPending).toHaveBeenCalledOnce();
    expect(mocks.createSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          userId: "user-id",
          planId: "plan-id",
          status: "PENDING",
        },
      }),
    );
    expect(mocks.createCheckout).toHaveBeenCalledWith(
      { apiKey: "test-secret" },
      expect.objectContaining({
        amountMinor: 1299,
        currency: "USD",
        subscriptionId: "subscription-id",
      }),
    );
    expect(mocks.createTransactionalAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "billing.checkout.requested",
          metadata: expect.objectContaining({
            amountMinor: 1299,
            currency: "USD",
          }),
        }),
      }),
    );
    expect(mocks.createAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "billing.checkout.created",
          entityId: "subscription-id",
        }),
      }),
    );
  });

  it("rejects another checkout while one is already pending", async () => {
    mocks.findPending.mockResolvedValue({ id: "existing-pending-id" });

    const response = await POST(checkoutRequest());

    expect(response.status).toBe(409);
    expect(mocks.createSubscription).not.toHaveBeenCalled();
    expect(mocks.createCheckout).not.toHaveBeenCalled();
  });

  it("cancels and audits a pending subscription when checkout creation fails", async () => {
    mocks.createCheckout.mockRejectedValue(
      new AppError("Provider unavailable.", 503, "PROVIDER_UNAVAILABLE"),
    );
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await POST(checkoutRequest());

      expect(response.status).toBe(503);
      expect(mocks.updateSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "subscription-id" },
          data: expect.objectContaining({ status: "CANCELED" }),
        }),
      );
      expect(mocks.createTransactionalAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "billing.checkout.failed",
            entityId: "subscription-id",
          }),
        }),
      );
    } finally {
      consoleError.mockRestore();
    }
  });

  it("rejects a provider checkout URL that is not HTTPS", async () => {
    mocks.createCheckout.mockResolvedValue({
      checkoutUrl: "http://payments.example.invalid/session/1",
      externalReference: "provider-reference-1",
    });
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await POST(checkoutRequest());

      expect(response.status).toBe(502);
      expect(mocks.updateSubscription).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ status: "CANCELED" }),
        }),
      );
    } finally {
      consoleError.mockRestore();
    }
  });
});
