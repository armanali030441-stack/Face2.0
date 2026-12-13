import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiError, readJson } from "@/lib/http";
import { requireAdminMutation } from "@/lib/admin/access";

const schema = z.object({
  subscriptionId: z.string().min(1),
  featureKey: z.string().trim().min(2).max(80),
  enabled: z.boolean(),
});

export async function PUT(request: Request) {
  try {
    const actor = await requireAdminMutation();
    const input = await readJson(request, schema);
    const [subscription, feature] = await Promise.all([
      prisma.subscription.findUnique({ where: { id: input.subscriptionId } }),
      prisma.feature.findUnique({ where: { key: input.featureKey } }),
    ]);
    if (!subscription || !feature) {
      return Response.json(
        {
          error: {
            code: "SUBSCRIPTION_OR_FEATURE_NOT_FOUND",
            message: "Subscription or feature not found.",
          },
        },
        { status: 404 },
      );
    }

    const override = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.subscriptionFeatureOverride.upsert({
        where: {
          subscriptionId_featureId: {
            subscriptionId: subscription.id,
            featureId: feature.id,
          },
        },
        update: { enabled: input.enabled },
        create: {
          subscriptionId: subscription.id,
          featureId: feature.id,
          enabled: input.enabled,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "billing.subscription_feature.updated",
          entity: "SubscriptionFeatureOverride",
          entityId: `${subscription.id}:${feature.key}`,
          metadata: { enabled: input.enabled },
        },
      });
      return updated;
    });
    return Response.json({ override: { ...override, featureKey: feature.key } });
  } catch (error) {
    return apiError(error);
  }
}
