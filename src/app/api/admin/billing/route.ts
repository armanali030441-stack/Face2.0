import { prisma } from "@/lib/db";
import { apiError } from "@/lib/http";
import { requireAdminRead } from "@/lib/admin/access";

export async function GET() {
  try {
    await requireAdminRead();
    const [settings, features, plans, paymentProvider, subscriptions] =
      await Promise.all([
        prisma.platformSettings.findUnique({ where: { id: "global" } }),
        prisma.feature.findMany({ orderBy: { name: "asc" } }),
        prisma.plan.findMany({
          include: {
            features: { include: { feature: true } },
            _count: { select: { subscriptions: true } },
          },
          orderBy: [{ isFree: "desc" }, { amountMinor: "asc" }],
        }),
        prisma.paymentProviderConfiguration.findUnique({
          where: { id: "global" },
          select: { providerId: true, isConfigured: true, isActive: true },
        }),
        prisma.subscription.findMany({
          include: {
            user: { select: { email: true, name: true } },
            plan: { select: { code: true, name: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 25,
        }),
      ]);

    return Response.json({
      freeModeEnabled: settings?.freeModeEnabled ?? true,
      features,
      plans,
      paymentProvider: paymentProvider ?? {
        providerId: null,
        isConfigured: false,
        isActive: false,
      },
      subscriptions,
    });
  } catch (error) {
    return apiError(error);
  }
}
