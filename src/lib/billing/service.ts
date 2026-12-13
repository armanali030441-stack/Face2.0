import "server-only";
import { SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { canAccessFeature } from "@/lib/billing/entitlements";

export async function userCanAccessFeature(userId: string, featureKey: string) {
  const now = new Date();
  const [settings, feature, subscription] = await Promise.all([
    prisma.platformSettings.findUnique({ where: { id: "global" } }),
    prisma.feature.findUnique({
      where: { key: featureKey },
    }),
    prisma.subscription.findMany({
      where: {
        userId,
        startsAt: { lte: now },
        OR: [
          {
            status: SubscriptionStatus.ACTIVE,
            OR: [{ endsAt: null }, { endsAt: { gt: now } }],
          },
          {
            status: SubscriptionStatus.TRIALING,
            trialEndsAt: { gt: now },
            OR: [{ endsAt: null }, { endsAt: { gt: now } }],
          },
        ],
      },
      include: {
        plan: { include: { features: true } },
        overrides: true,
      },
    }),
  ]);

  if (!feature) return false;
  const freeModeEnabled = settings?.freeModeEnabled ?? true;
  if (freeModeEnabled) {
    return canAccessFeature({
      freeModeEnabled,
      featureEnabled: feature.enabled,
      freeModeIncluded: feature.freeModeIncluded,
      planAllowsFeature: false,
    });
  }

  return subscription.some((current) => {
    const planAllowsFeature = current.plan.features.some(
      (planFeature) =>
        planFeature.featureId === feature.id && planFeature.enabled,
    );
    const override = current.overrides.find(
      (entry) => entry.featureId === feature.id,
    )?.enabled;

    return canAccessFeature({
      freeModeEnabled,
      featureEnabled: feature.enabled,
      freeModeIncluded: feature.freeModeIncluded,
      planAllowsFeature,
      subscription: {
        startsAt: current.startsAt,
        status: current.status,
        endsAt: current.endsAt,
        trialEndsAt: current.trialEndsAt,
      },
      override,
      now,
    });
  });
}
