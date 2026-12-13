import { SubscriptionStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiError, readJson } from "@/lib/http";
import { requireAdminMutation } from "@/lib/admin/access";
import { lockUserBilling } from "@/lib/billing/locks";

const schema = z.object({
  email: z.email().max(254).transform((value) => value.trim().toLowerCase()),
  planCode: z.string().trim().toLowerCase().min(2).max(80),
  trialDays: z.number().int().min(1).max(90).optional(),
});

export async function POST(request: Request) {
  try {
    const actor = await requireAdminMutation();
    const input = await readJson(request, schema);
    const [user, plan] = await Promise.all([
      prisma.user.findUnique({ where: { email: input.email } }),
      prisma.plan.findUnique({ where: { code: input.planCode } }),
    ]);

    if (!user || !user.isActive) {
      return Response.json(
        { error: { code: "USER_NOT_FOUND", message: "Active user not found." } },
        { status: 404 },
      );
    }
    if (!plan || !plan.enabled || plan.isFree) {
      return Response.json(
        {
          error: {
            code: "PAID_PLAN_REQUIRED",
            message: "Choose an enabled paid plan for a trial.",
          },
        },
        { status: 422 },
      );
    }

    const trialDays = input.trialDays ?? plan.trialDays;
    if (trialDays < 1 || trialDays > 90) {
      return Response.json(
        {
          error: {
            code: "TRIAL_DAYS_REQUIRED",
            message: "Choose trial days or set a plan default between 1 and 90.",
          },
        },
        { status: 422 },
      );
    }

    const trialEndsAt = new Date(Date.now() + trialDays * 86_400_000);
    const subscription = await prisma.$transaction(async (transaction) => {
      await lockUserBilling(transaction, user.id);
      await transaction.subscription.updateMany({
        where: {
          userId: user.id,
          status: {
            in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING],
          },
        },
        data: {
          status: SubscriptionStatus.CANCELED,
          endsAt: new Date(),
        },
      });
      const created = await transaction.subscription.create({
        data: {
          userId: user.id,
          planId: plan.id,
          createdById: actor.id,
          status: SubscriptionStatus.TRIALING,
          trialEndsAt,
          endsAt: trialEndsAt,
        },
        include: { plan: { select: { code: true, name: true } } },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "billing.trial.created",
          entity: "Subscription",
          entityId: created.id,
          metadata: {
            planCode: plan.code,
            trialDays,
          },
        },
      });
      return created;
    });

    return Response.json({ subscription }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
