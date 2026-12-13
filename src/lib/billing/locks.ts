import "server-only";
import type { Prisma } from "@prisma/client";
import { SubscriptionStatus } from "@prisma/client";
import { AppError } from "@/lib/errors";

export async function lockUserBilling(
  transaction: Prisma.TransactionClient,
  userId: string,
) {
  await transaction.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
}

export async function ensureNoPendingCheckout(
  transaction: Prisma.TransactionClient,
  userId: string,
) {
  const pending = await transaction.subscription.findFirst({
    where: { userId, status: SubscriptionStatus.PENDING },
    select: { id: true },
  });
  if (pending) {
    throw new AppError(
      "A checkout is already pending for this account.",
      409,
      "PENDING_CHECKOUT_EXISTS",
    );
  }
}
