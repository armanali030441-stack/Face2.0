import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => {
  const createSubscription = vi.fn();
  const updateSubscriptions = vi.fn();
  const createAuditLog = vi.fn();
  const queryRaw = vi.fn();
  const transactionClient = {
    subscription: {
      create: createSubscription,
      updateMany: updateSubscriptions,
    },
    auditLog: { create: createAuditLog },
    $queryRaw: queryRaw,
  };
  return {
    requireAdminMutation: vi.fn(),
    findUser: vi.fn(),
    findPlan: vi.fn(),
    createSubscription,
    updateSubscriptions,
    createAuditLog,
    queryRaw,
    transaction: vi.fn(),
    transactionClient,
  };
});

vi.mock("@/lib/admin/access", () => ({
  requireAdminMutation: mocks.requireAdminMutation,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: mocks.findUser },
    plan: { findUnique: mocks.findPlan },
    $transaction: mocks.transaction,
  },
}));

describe("POST /api/admin/billing/trials", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireAdminMutation.mockResolvedValue({
      id: "admin-id",
      email: "admin@example.invalid",
      role: "SUPER_ADMIN",
    });
    mocks.findUser.mockResolvedValue({
      id: "user-id",
      isActive: true,
    });
    mocks.findPlan.mockResolvedValue({
      id: "plan-id",
      code: "plus",
      name: "Plus",
      enabled: true,
      isFree: false,
      trialDays: 10,
    });
    mocks.queryRaw.mockResolvedValue([]);
    mocks.updateSubscriptions.mockResolvedValue({ count: 0 });
    mocks.createSubscription.mockImplementation(({ data }) =>
      Promise.resolve({ id: "subscription-id", ...data }),
    );
    mocks.createAuditLog.mockResolvedValue({});
    mocks.transaction.mockImplementation(
      (callback: (client: typeof mocks.transactionClient) => Promise<unknown>) =>
        callback(mocks.transactionClient),
    );
  });

  async function assignTrial(body: Record<string, unknown>) {
    return POST(
      new Request("http://localhost/api/admin/billing/trials", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: "user@example.invalid",
          planCode: "plus",
          ...body,
        }),
      }),
    );
  }

  it("uses the plan's configured default trial length when no override is supplied", async () => {
    const before = Date.now();
    const response = await assignTrial({});

    expect(response.status).toBe(201);
    const created = mocks.createSubscription.mock.calls[0][0].data;
    expect(created.trialEndsAt.getTime()).toBeGreaterThanOrEqual(
      before + 10 * 86_400_000,
    );
    expect(created.trialEndsAt.getTime()).toBeLessThanOrEqual(
      Date.now() + 10 * 86_400_000,
    );
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          metadata: expect.objectContaining({ trialDays: 10 }),
        }),
      }),
    );
  });

  it("requires explicit trial days when the selected plan has no default", async () => {
    mocks.findPlan.mockResolvedValue({
      id: "plan-id",
      code: "plus",
      name: "Plus",
      enabled: true,
      isFree: false,
      trialDays: 0,
    });
    const response = await assignTrial({});

    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "TRIAL_DAYS_REQUIRED" },
    });
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("allows a Super Admin to override the plan default", async () => {
    const before = Date.now();
    const response = await assignTrial({ trialDays: 3 });

    expect(response.status).toBe(201);
    const created = mocks.createSubscription.mock.calls[0][0].data;
    expect(created.trialEndsAt.getTime()).toBeGreaterThanOrEqual(
      before + 3 * 86_400_000,
    );
    expect(created.trialEndsAt.getTime()).toBeLessThanOrEqual(
      Date.now() + 3 * 86_400_000,
    );
  });
});
