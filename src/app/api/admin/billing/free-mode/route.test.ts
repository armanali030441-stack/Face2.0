import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "./route";

const mocks = vi.hoisted(() => {
  const auth = vi.fn();
  const findUser = vi.fn();
  const consumeRateLimit = vi.fn();
  const platformSettingsUpsert = vi.fn();
  const auditLogCreate = vi.fn();
  const transactionClient = {
    platformSettings: { upsert: platformSettingsUpsert },
    auditLog: { create: auditLogCreate },
  };
  const transaction = vi.fn();

  return {
    auth,
    findUser,
    consumeRateLimit,
    platformSettingsUpsert,
    auditLogCreate,
    transactionClient,
    transaction,
  };
});

vi.mock("server-only", () => ({}));

vi.mock("@/auth", () => ({
  auth: mocks.auth,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: mocks.findUser },
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/lib/redis", () => ({
  consumeRateLimit: mocks.consumeRateLimit,
}));

describe("PATCH /api/admin/billing/free-mode", () => {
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
    mocks.transaction.mockImplementation(
      (callback: (client: typeof mocks.transactionClient) => Promise<unknown>) =>
        callback(mocks.transactionClient),
    );
    mocks.platformSettingsUpsert.mockResolvedValue({
      id: "global",
      freeModeEnabled: true,
    });
    mocks.auditLogCreate.mockResolvedValue({});
  });

  it("writes the setting and its Super Admin audit event in one transaction", async () => {
    const actor = {
      id: "actor-id",
      email: "actor@example.invalid",
      role: "SUPER_ADMIN",
    };

    const response = await PATCH(
      new Request("http://localhost/api/admin/billing/free-mode", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: true }),
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ freeModeEnabled: true });
    expect(mocks.transaction).toHaveBeenCalledOnce();
    expect(mocks.platformSettingsUpsert).toHaveBeenCalledWith({
      where: { id: "global" },
      update: { freeModeEnabled: true },
      create: { id: "global", freeModeEnabled: true },
    });
    expect(mocks.auditLogCreate).toHaveBeenCalledWith({
      data: {
        actorId: actor.id,
        action: "platform.free_mode.updated",
        entity: "PlatformSettings",
        entityId: "global",
        metadata: { enabled: true },
      },
    });
  });

  it.each(["USER", "ADMIN"])(
    "does not begin a transaction or write an audit event for a %s actor",
    async (role) => {
      mocks.findUser.mockResolvedValue({
        id: "actor-id",
        email: "actor@example.invalid",
        role,
        isActive: true,
      });

      const response = await PATCH(
        new Request("http://localhost/api/admin/billing/free-mode", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled: false }),
        }),
      );

      expect(response.status).toBe(403);
      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(mocks.auditLogCreate).not.toHaveBeenCalled();
    },
  );

  it("returns an error if writing the audit event fails", async () => {
    mocks.auditLogCreate.mockRejectedValue(new Error("Audit storage unavailable."));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const response = await PATCH(
        new Request("http://localhost/api/admin/billing/free-mode", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled: false }),
        }),
      );

      expect(response.status).toBe(500);
      expect(mocks.transaction).toHaveBeenCalledOnce();
      expect(mocks.auditLogCreate).toHaveBeenCalledOnce();
    } finally {
      consoleError.mockRestore();
    }
  });
});
