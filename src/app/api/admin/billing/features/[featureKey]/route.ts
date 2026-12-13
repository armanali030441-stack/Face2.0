import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiError, readJson } from "@/lib/http";
import { requireAdminMutation } from "@/lib/admin/access";

const schema = z.object({
  enabled: z.boolean().optional(),
  freeModeIncluded: z.boolean().optional(),
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).nullable().optional(),
}).refine((value) => Object.keys(value).length > 0);

export async function PATCH(
  request: Request,
  context: { params: Promise<{ featureKey: string }> },
) {
  try {
    const actor = await requireAdminMutation();
    const { featureKey } = await context.params;
    const input = await readJson(request, schema);
    const current = await prisma.feature.findUnique({
      where: { key: featureKey },
    });
    if (!current) {
      return Response.json(
        { error: { code: "FEATURE_NOT_FOUND", message: "Feature not found." } },
        { status: 404 },
      );
    }

    const feature = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.feature.update({
        where: { id: current.id },
        data: input,
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "billing.feature.updated",
          entity: "Feature",
          entityId: featureKey,
          metadata: input,
        },
      });
      return updated;
    });
    return Response.json({ feature });
  } catch (error) {
    return apiError(error);
  }
}
