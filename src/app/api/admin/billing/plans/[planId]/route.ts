import { BillingInterval } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiError, readJson } from "@/lib/http";
import { requireAdminMutation } from "@/lib/admin/access";

const schema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    amountMinor: z.number().int().min(1).max(100_000_000).optional(),
    currency: z
      .string()
      .trim()
      .regex(/^[a-zA-Z]{3}$/)
      .transform((value) => value.toUpperCase())
      .optional(),
    interval: z.enum(BillingInterval).optional(),
    trialDays: z.number().int().min(0).max(90).optional(),
    enabled: z.boolean().optional(),
    featureKeys: z.array(z.string().trim().min(2).max(80)).max(100).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ planId: string }> },
) {
  try {
    const actor = await requireAdminMutation();
    const { planId } = await context.params;
    const input = await readJson(request, schema);
    const current = await prisma.plan.findUnique({ where: { id: planId } });
    if (!current) {
      return Response.json(
        { error: { code: "PLAN_NOT_FOUND", message: "Plan not found." } },
        { status: 404 },
      );
    }
    if (current.isFree) {
      return Response.json(
        {
          error: {
            code: "FREE_PLAN_READ_ONLY",
            message: "The default Free plan is managed by platform settings.",
          },
        },
        { status: 409 },
      );
    }

    const { featureKeys, ...changes } = input;
    const features =
      featureKeys === undefined
        ? []
        : await prisma.feature.findMany({
            where: { key: { in: featureKeys } },
            select: { id: true, key: true },
          });
    if (featureKeys !== undefined) {
      const foundKeys = new Set(features.map((feature) => feature.key));
      const unknownKeys = featureKeys.filter((key) => !foundKeys.has(key));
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
    }

    const plan = await prisma.$transaction(async (transaction) => {
      if (featureKeys !== undefined) {
        await transaction.planFeature.deleteMany({ where: { planId } });
        await transaction.planFeature.createMany({
          data: features.map((feature) => ({
            planId,
            featureId: feature.id,
            enabled: true,
          })),
        });
      }
      const updated = await transaction.plan.update({
        where: { id: planId },
        data: changes,
        include: { features: { include: { feature: true } } },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "billing.plan.updated",
          entity: "Plan",
          entityId: planId,
          metadata: {
            ...changes,
            ...(featureKeys !== undefined && { featureKeys }),
          },
        },
      });
      return updated;
    });

    return Response.json({ plan });
  } catch (error) {
    return apiError(error);
  }
}
