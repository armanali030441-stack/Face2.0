import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => {
  const findPriorEvent = vi.fn();
  const findSubscription = vi.fn();
  const createPaymentEvent = vi.fn();
  const updateSubscription = vi.fn();
  const createAuditLog = vi.fn();
  const findCheckoutAudit = vi.fn();
  const queryRaw = vi.fn();
  const transactionClient = {
    paymentEvent: {
      findUnique: findPriorEvent,
      createMany: createPaymentEvent,
    },
    subscription: {
      findUnique: findSubscription,
      updateMany: updateSubscription,
    },
    auditLog: {
      create: createAuditLog,
      findFirst: findCheckoutAudit,
    },
    $queryRaw: queryRaw,
  };
  const transaction = vi.fn();
  const verifyWebhook = vi.fn();

  return {
    consumeRateLimit: vi.fn(),
    findConfiguration: vi.fn(),
    decryptCredentials: vi.fn(),
    getPaymentGateway: vi.fn(),
    verifyWebhook,
    transactionClient,
    transaction,
    findPriorEvent,
    findSubscription,
    createPaymentEvent,
    updateSubscription,
    createAuditLog,
    findCheckoutAudit,
    queryRaw,
  };
});

vi.mock("@/lib/db", () => ({
  prisma: {
    paymentProviderConfiguration: {
      findUnique: mocks.findConfiguration,
    },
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

describe("POST /api/payments/webhook/[providerId]", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.consumeRateLimit.mockResolvedValue({ allowed: true });
    mocks.findConfiguration.mockResolvedValue({
      providerId: "test-provider",
      isConfigured: true,
      isActive: true,
      credentialsCipher: "encrypted-test-credentials",
    });
    mocks.decryptCredentials.mockReturnValue({ apiKey: "test-secret" });
    mocks.verifyWebhook.mockResolvedValue({
      eventId: "provider-event-1",
      subscriptionReference: "subscription-1",
      outcome: "paid",
      amountMinor: 1200,
      currency: "USD",
    });
    mocks.getPaymentGateway.mockReturnValue({
      verifyWebhook: mocks.verifyWebhook,
    });
    mocks.findPriorEvent.mockResolvedValue(null);
    mocks.findSubscription.mockResolvedValue({
      id: "subscription-1",
      userId: "user-1",
      status: "PENDING",
      plan: {
        interval: "MONTHLY",
        amountMinor: 1200,
        currency: "USD",
      },
    });
    mocks.createPaymentEvent.mockResolvedValue({ count: 1 });
    mocks.updateSubscription.mockResolvedValue({ count: 1 });
    mocks.queryRaw.mockResolvedValue([]);
    mocks.findCheckoutAudit.mockResolvedValue({
      metadata: { amountMinor: 1200, currency: "USD" },
    });
    mocks.transaction.mockImplementation(
      (callback: (client: typeof mocks.transactionClient) => Promise<unknown>) =>
        callback(mocks.transactionClient),
    );
  });

  function webhookRequest(body = '{"event":"signed-by-adapter"}') {
    return new Request(
      "http://localhost/api/payments/webhook/test-provider",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      },
    );
  }

  it.each([
    ["inactive provider", { isActive: false, providerId: "test-provider" }],
    ["mismatched provider", { isActive: true, providerId: "other-provider" }],
  ])("rejects an %s before invoking its adapter", async (_label, config) => {
    mocks.findConfiguration.mockResolvedValue({
      ...config,
      isConfigured: true,
      credentialsCipher: "encrypted-test-credentials",
    });

    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(404);
    expect(mocks.getPaymentGateway).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("returns duplicate for a previously recorded provider event", async () => {
    mocks.findPriorEvent.mockResolvedValue({ id: "existing-event" });

    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    expect(mocks.verifyWebhook).toHaveBeenCalledOnce();
    expect(mocks.findSubscription).not.toHaveBeenCalled();
    expect(mocks.createPaymentEvent).not.toHaveBeenCalled();
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
  });

  it("uses the unique event constraint to handle concurrent duplicate deliveries", async () => {
    mocks.createPaymentEvent.mockResolvedValue({ count: 0 });

    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: true,
      duplicate: true,
    });
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
    expect(mocks.createAuditLog).not.toHaveBeenCalled();
  });

  it("applies a paid event once under the user's billing lock", async () => {
    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      received: true,
      duplicate: false,
    });
    expect(mocks.queryRaw).toHaveBeenCalledOnce();
    expect(mocks.createPaymentEvent).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true }),
    );
    expect(mocks.updateSubscription).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { id: "subscription-1", status: "PENDING" },
        data: expect.objectContaining({ status: "ACTIVE" }),
      }),
    );
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "billing.payment.event_received",
          metadata: expect.objectContaining({
            outcome: "paid",
            transitionApplied: true,
          }),
        }),
      }),
    );
  });

  it.each([
    ["failed", "PAST_DUE"],
    ["canceled", "CANCELED"],
  ] as const)("records and audits a %s event", async (outcome, status) => {
    mocks.verifyWebhook.mockResolvedValue({
      eventId: `provider-event-${outcome}`,
      subscriptionReference: "subscription-1",
      outcome,
    });

    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.createPaymentEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ outcome: outcome.toUpperCase() }),
      }),
    );
    expect(mocks.updateSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "subscription-1", status: "PENDING" },
        data: expect.objectContaining({ status }),
      }),
    );
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "billing.payment.event_received",
          metadata: expect.objectContaining({
            outcome,
            transitionApplied: true,
          }),
        }),
      }),
    );
  });

  it("audits a verified event without changing a subscription that is no longer pending", async () => {
    mocks.findSubscription.mockResolvedValue({
      id: "subscription-1",
      userId: "user-1",
      status: "ACTIVE",
      plan: { interval: "MONTHLY" },
    });
    mocks.verifyWebhook.mockResolvedValue({
      eventId: "provider-event-late-failure",
      subscriptionReference: "subscription-1",
      outcome: "failed",
    });

    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.createPaymentEvent).toHaveBeenCalledOnce();
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({
            outcome: "failed",
            transitionApplied: false,
            resultingStatus: "ACTIVE",
          }),
        }),
      }),
    );
  });

  it("rejects oversized webhook bodies before invoking the adapter", async () => {
    const response = await POST(
      webhookRequest("x".repeat(32_769)),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(413);
    expect(mocks.verifyWebhook).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("records but does not grant paid access for an amount or currency mismatch", async () => {
    mocks.verifyWebhook.mockResolvedValue({
      eventId: "provider-event-underpayment",
      subscriptionReference: "subscription-1",
      outcome: "paid",
      amountMinor: 1199,
      currency: "USD",
    });

    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.createPaymentEvent).toHaveBeenCalledOnce();
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({
            ignoredReason: "PAYMENT_AMOUNT_MISMATCH",
            transitionApplied: false,
          }),
        }),
      }),
    );
  });

  it("uses the immutable checkout amount even if the plan is later repriced", async () => {
    mocks.findSubscription.mockResolvedValue({
      id: "subscription-1",
      userId: "user-1",
      status: "PENDING",
      plan: { interval: "MONTHLY", amountMinor: 1300, currency: "USD" },
    });

    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.updateSubscription).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({ status: "ACTIVE" }),
      }),
    );
  });

  it("does not grant a paid event without a checkout price snapshot", async () => {
    mocks.findCheckoutAudit.mockResolvedValue(null);

    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(200);
    expect(mocks.createPaymentEvent).toHaveBeenCalledOnce();
    expect(mocks.updateSubscription).not.toHaveBeenCalled();
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({
            ignoredReason: "CHECKOUT_SNAPSHOT_UNAVAILABLE",
          }),
        }),
      }),
    );
  });

  it("rejects a paid adapter event without verified amount details", async () => {
    mocks.verifyWebhook.mockResolvedValue({
      eventId: "provider-event-missing-amount",
      subscriptionReference: "subscription-1",
      outcome: "paid",
    });

    const response = await POST(
      webhookRequest(),
      { params: Promise.resolve({ providerId: "test-provider" }) },
    );

    expect(response.status).toBe(502);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
