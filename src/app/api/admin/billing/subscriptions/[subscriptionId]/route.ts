import { SubscriptionStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { apiError, readJson } from "@/lib/http";
import { requireAdminMutation } from "@/lib/admin/access";
import { lockUserBilling } from "@/lib/billing/locks";

const schema = z.object({
  status: z.enum(SubscriptionStatus),
  endsAt: z.iso.datetime().nullable().optional(),
  trialEndsAt: z.iso.datetime().nullable().optional(),
}).refine(
  (value) => value.status !== "TRIALING" || Boolean(value.trialEndsAt),
  { message: "A trial end date is required for a trialing subscription." },
);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ subscriptionId: string }> },
) {
  try {
    const actor = await requireAdminMutation();
    const { subscriptionId } = await context.params;
    const input = await readJson(request, schema);
    const subscription = await prisma.$transaction(async (transaction) => {
      const current = await transaction.subscription.findUnique({
        where: { id: subscriptionId },
        select: { userId: true },
      });
      if (!current) {
        throw new AppError("Subscription not found.", 404, "NOT_FOUND");
      }

      await lockUserBilling(transaction, current.userId);
      if (
        input.status === SubscriptionStatus.ACTIVE ||
        input.status === SubscriptionStatus.TRIALING
      ) {
        await transaction.subscription.updateMany({
          where: {
            userId: current.userId,
            id: { not: subscriptionId },
            status: {
              in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING],
            },
          },
          data: {
            status: SubscriptionStatus.CANCELED,
            endsAt: new Date(),
          },
        });
      }
      const updated = await transaction.subscription.update({
        where: { id: subscriptionId },
        data: {
          status: input.status,
          ...(input.endsAt !== undefined && {
            endsAt: input.endsAt ? new Date(input.endsAt) : null,
          }),
          ...(input.trialEndsAt !== undefined && {
            trialEndsAt: input.trialEndsAt ? new Date(input.trialEndsAt) : null,
          }),
        },
        include: { plan: { select: { name: true, code: true } } },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "billing.subscription.updated",
          entity: "Subscription",
          entityId: updated.id,
          metadata: {
            status: updated.status,
            endsAt: updated.endsAt?.toISOString() ?? null,
            trialEndsAt: updated.trialEndsAt?.toISOString() ?? null,
          },
        },
      });
      return updated;
    });
    return Response.json({ subscription });
  } catch (error) {
    return apiError(error);
  }
}
