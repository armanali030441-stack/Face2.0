import { BillingInterval } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiError, readJson } from "@/lib/http";
import { requireAdminMutation, requireAdminRead } from "@/lib/admin/access";

const planSchema = z.object({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{1,79}$/),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional(),
  amountMinor: z.number().int().min(1).max(100_000_000),
  currency: z
    .string()
    .trim()
    .regex(/^[a-zA-Z]{3}$/)
    .transform((value) => value.toUpperCase()),
  interval: z.enum(BillingInterval),
  trialDays: z.number().int().min(0).max(90),
  enabled: z.boolean(),
  featureKeys: z.array(z.string().trim().min(2).max(80)).max(100),
});

export async function GET() {
  try {
    await requireAdminRead();
    const plans = await prisma.plan.findMany({
      include: { features: { include: { feature: true } } },
      orderBy: [{ isFree: "desc" }, { amountMinor: "asc" }],
    });
    return Response.json({ plans });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAdminMutation();
    const input = await readJson(request, planSchema);
    const features = await prisma.feature.findMany({
      where: { key: { in: input.featureKeys } },
      select: { id: true, key: true },
    });
    const foundKeys = new Set(features.map((feature) => feature.key));
    const unknownKeys = input.featureKeys.filter((key) => !foundKeys.has(key));
    if (unknownKeys.length > 0) {
      return Response.json(
        {
          error: {
            code: "UNKNOWN_FEATURE",
            message: `Unknown features: ${unknownKeys.join(", ")}`,
          },
        },
        { status: 422 },
      );
    }

    const { featureKeys, ...planData } = input;
    const plan = await prisma.$transaction(async (transaction) => {
      const created = await transaction.plan.create({
        data: {
          ...planData,
          isFree: false,
          features: {
            create: features.map((feature) => ({
              featureId: feature.id,
              enabled: true,
            })),
          },
        },
        include: { features: { include: { feature: true } } },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "billing.plan.created",
          entity: "Plan",
          entityId: created.id,
          metadata: {
            code: created.code,
            amountMinor: created.amountMinor,
            currency: created.currency,
            featureKeys,
          },
        },
      });
      return created;
    });

    return Response.json({ plan }, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
