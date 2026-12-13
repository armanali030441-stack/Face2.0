import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors";
import { POST } from "./route";

const mocks = vi.hoisted(() => ({
  requireRegistrationRateLimit: vi.fn(),
  createUser: vi.fn(),
}));

vi.mock("@/lib/admin/access", () => ({
  requireRegistrationRateLimit: mocks.requireRegistrationRateLimit,
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { create: mocks.createUser },
  },
}));

describe("POST /api/auth/register", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.requireRegistrationRateLimit.mockResolvedValue(undefined);
    mocks.createUser.mockResolvedValue({
      id: "created-user-id",
      email: "new-user@example.invalid",
      name: "New User",
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    });
  });

  it("normalizes registration input and never returns the password hash", async () => {
    const response = await POST(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "  New User  ",
          email: "  NEW-USER@example.invalid ",
          password: "A-strong-password-123",
        }),
      }),
    );

    expect(response.status).toBe(201);
    expect(mocks.requireRegistrationRateLimit).toHaveBeenCalledOnce();
    const createArgument = mocks.createUser.mock.calls[0][0];
    expect(createArgument.data).toMatchObject({
      name: "New User",
      email: "new-user@example.invalid",
    });
    expect(createArgument.data.passwordHash).not.toBe("A-strong-password-123");
    const body = await response.json();
    expect(body.user).not.toHaveProperty("passwordHash");
    expect(JSON.stringify(body)).not.toContain("A-strong-password-123");
  });

  it("rejects invalid registration data before creating a user", async () => {
    const response = await POST(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "New User",
          email: "new-user@example.invalid",
          password: "weak",
        }),
      }),
    );

    expect(response.status).toBe(422);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });

  it("returns a conflict for a duplicate email", async () => {
    mocks.createUser.mockRejectedValue({ code: "P2002" });

    const response = await POST(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "New User",
          email: "new-user@example.invalid",
          password: "A-strong-password-123",
        }),
      }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "EMAIL_ALREADY_REGISTERED" },
    });
  });

  it("does not create an account when the registration rate limit rejects", async () => {
    mocks.requireRegistrationRateLimit.mockRejectedValue(
      new AppError("Too many registration attempts. Try again later.", 429, "RATE_LIMITED"),
    );

    const response = await POST(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: "New User",
          email: "new-user@example.invalid",
          password: "A-strong-password-123",
        }),
      }),
    );

    expect(response.status).toBe(429);
    expect(mocks.createUser).not.toHaveBeenCalled();
  });
});
