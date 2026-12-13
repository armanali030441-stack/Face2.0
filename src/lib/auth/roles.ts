import type { UserRole } from "@prisma/client";

export function canReadAdminConsole(role: UserRole) {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

export function canManagePlatform(role: UserRole) {
  return role === "SUPER_ADMIN";
}
