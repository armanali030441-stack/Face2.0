import { describe, expect, it } from "vitest";
import { credentialsSchema, registrationSchema } from "./schemas";

describe("authentication schemas", () => {
  it("normalizes registration email and accepts a strong password", () => {
    expect(
      registrationSchema.parse({
        name: "  FaceWeb User  ",
        email: "  FACEWEB@example.invalid  ",
        password: "A-strong-password-123",
      }),
    ).toEqual({
      name: "FaceWeb User",
      email: "faceweb@example.invalid",
      password: "A-strong-password-123",
    });
  });

  it("rejects weak registration passwords", () => {
    expect(
      registrationSchema.safeParse({
        name: "FaceWeb User",
        email: "user@example.invalid",
        password: "short",
      }).success,
    ).toBe(false);
  });

  it("normalizes sign-in email without imposing registration password rules", () => {
    expect(
      credentialsSchema.parse({
        email: "  USER@example.invalid ",
        password: "Existing-password",
      }),
    ).toEqual({
      email: "user@example.invalid",
      password: "Existing-password",
    });
  });
});
