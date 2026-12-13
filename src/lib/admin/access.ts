import "server-only";
import { AppError } from "@/lib/errors";
import { canReadAdminConsole } from "@/lib/auth/roles";
import { requireSuperAdmin, requireUser } from "@/lib/auth/permissions";
import { consumeRateLimit } from "@/lib/redis";

export async function requireAdminMutation() {
  const actor = await requireSuperAdmin();
  const result = await consumeRateLimit(`admin:${actor.id}`, 30, 60);
  if (!result.allowed) {
    throw new AppError(
      "Too many administrative changes. Try again shortly.",
      429,
      "RATE_LIMITED",
    );
  }
  return actor;
}

export async function requireAdminRead() {
  const actor = await requireUser();
  if (!canReadAdminConsole(actor.role)) {
    throw new AppError("Admin access is required.", 403, "FORBIDDEN");
  }
  return actor;
}

export async function requireRegistrationRateLimit(request: Request) {
  const forwardedFor = request.headers.get("x-forwarded-for");
  const clientIp =
    forwardedFor?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  const result = await consumeRateLimit(`register:${clientIp}`, 5, 3600);
  if (!result.allowed) {
    throw new AppError(
      "Too many registration attempts. Try again later.",
      429,
      "RATE_LIMITED",
    );
  }
}
