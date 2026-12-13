import { describe, expect, it } from "vitest";
import { canManagePlatform, canReadAdminConsole } from "./roles";

describe("role permissions", () => {
  it("allows Admin and Super Admin to read the admin console", () => {
    expect(canReadAdminConsole("ADMIN")).toBe(true);
    expect(canReadAdminConsole("SUPER_ADMIN")).toBe(true);
    expect(canReadAdminConsole("USER")).toBe(false);
  });

  it("reserves platform changes for Super Admin", () => {
    expect(canManagePlatform("SUPER_ADMIN")).toBe(true);
    expect(canManagePlatform("ADMIN")).toBe(false);
    expect(canManagePlatform("USER")).toBe(false);
  });
});
