import { describe, expect, it, vi } from "vitest";
import { createBootstrapAccountIfMissing } from "./seed-bootstrap.mjs";

describe("createBootstrapAccountIfMissing", () => {
  it("creates a bootstrap account without updating an existing account", async () => {
    const userModel = { createMany: vi.fn().mockResolvedValue({ count: 1 }) };

    await expect(
      createBootstrapAccountIfMissing(
        userModel,
        {
          email: "admin@example.invalid",
          title: "Super Admin",
          role: "SUPER_ADMIN",
        },
        "hashed-password",
      ),
    ).resolves.toBe(true);

    expect(userModel.createMany).toHaveBeenCalledWith({
      data: [
        {
          email: "admin@example.invalid",
          name: "Super Admin",
          passwordHash: "hashed-password",
          role: "SUPER_ADMIN",
          isActive: true,
        },
      ],
      skipDuplicates: true,
    });
  });

  it("leaves an existing account's role and activation unchanged", async () => {
    const userModel = { createMany: vi.fn().mockResolvedValue({ count: 0 }) };

    await expect(
      createBootstrapAccountIfMissing(
        userModel,
        {
          email: "admin@example.invalid",
          title: "Super Admin",
          role: "SUPER_ADMIN",
        },
        "hashed-password",
      ),
    ).resolves.toBe(false);

    expect(userModel.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true }),
    );
    expect(userModel).not.toHaveProperty("update");
  });
});
