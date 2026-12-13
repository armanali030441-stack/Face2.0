import "server-only";
import type { UserRole } from "@prisma/client";
import { auth } from "@/auth";
import { canManagePlatform } from "@/lib/auth/roles";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";

export type SessionActor = {
  id: string;
  email: string;
  role: UserRole;
};

export async function requireUser(): Promise<SessionActor> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) {
    throw new AppError("Authentication is required.", 401, "UNAUTHENTICATED");
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, role: true, isActive: true },
  });
  if (!user || !user.isActive) {
    throw new AppError("This account is unavailable.", 401, "UNAUTHENTICATED");
  }

  return { id: user.id, email: user.email, role: user.role };
}

export async function requireSuperAdmin(): Promise<SessionActor> {
  const actor = await requireUser();
  if (!canManagePlatform(actor.role)) {
    throw new AppError("Super Admin access is required.", 403, "FORBIDDEN");
  }
  return actor;
}
