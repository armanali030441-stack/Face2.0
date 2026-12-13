import { describe, expect, it, vi } from "vitest";
import { ensureNoPendingCheckout } from "./locks";

vi.mock("server-only", () => ({}));

describe("ensureNoPendingCheckout", () => {
  it("allows checkout when the user has no pending subscription", async () => {
    const findPending = vi.fn().mockResolvedValue(null);
    const transaction = {
      subscription: { findFirst: findPending },
    } as never;

    await expect(
      ensureNoPendingCheckout(transaction, "user-id"),
    ).resolves.toBeUndefined();
    expect(findPending).toHaveBeenCalledWith({
      where: { userId: "user-id", status: "PENDING" },
      select: { id: true },
    });
  });

  it("rejects a second checkout while another is pending", async () => {
    const findPending = vi.fn().mockResolvedValue({ id: "pending-id" });
    const transaction = {
      subscription: { findFirst: findPending },
    } as never;

    await expect(
      ensureNoPendingCheckout(transaction, "user-id"),
    ).rejects.toMatchObject({
      status: 409,
      code: "PENDING_CHECKOUT_EXISTS",
    });
  });
});
