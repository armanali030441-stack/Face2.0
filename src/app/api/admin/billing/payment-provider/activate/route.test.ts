import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "./route";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findUser: vi.fn(),
  consumeRateLimit: vi.fn(),
  findConfiguration: vi.fn(),
  transaction: vi.fn(),
  decryptCredentials: vi.fn(),
  getPaymentGateway: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/auth", () => ({
  auth: mocks.auth,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: mocks.findUser },
    paymentProviderConfiguration: {
      findUnique: mocks.findConfiguration,
    },
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/lib/payments/credentials", () => ({
  decryptPaymentCredentials: mocks.decryptCredentials,
}));

vi.mock("@/lib/payments/registry", () => ({
  getPaymentGateway: mocks.getPaymentGateway,
}));

vi.mock("@/lib/redis", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
}));

describe("PATCH /api/admin/billing/payment-provider/activate", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: "actor-id" } });
    mocks.findUser.mockResolvedValue({
      id: "actor-id",
      email: "actor@example.invalid",
      role: "SUPER_ADMIN",
      isActive: true,
    });
    mocks.consumeRateLimit.mockResolvedValue({ allowed: true });
    mocks.findConfiguration.mockResolvedValue(null);
  });

  it("keeps activation unavailable until provider configuration exists", async () => {
    const response = await PATCH(
      new Request("http://localhost/api/admin/billing/payment-provider/activate", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ active: true }),
      }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "PAYMENT_PROVIDER_NOT_CONFIGURED" },
    });
    expect(mocks.getPaymentGateway).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("does not let Admin activate the provider", async () => {
    mocks.findUser.mockResolvedValue({
      id: "actor-id",
      email: "actor@example.invalid",
      role: "ADMIN",
      isActive: true,
    });

    const response = await PATCH(
      new Request("http://localhost/api/admin/billing/payment-provider/activate", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ active: true }),
      }),
    );

    expect(response.status).toBe(403);
    expect(mocks.findConfiguration).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
