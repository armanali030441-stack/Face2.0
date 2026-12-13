import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiError, readJson } from "@/lib/http";
import { requireAdminMutation } from "@/lib/admin/access";

const schema = z.object({ enabled: z.boolean() });

export async function PATCH(request: Request) {
  try {
    const actor = await requireAdminMutation();
    const { enabled } = await readJson(request, schema);
    const settings = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.platformSettings.upsert({
        where: { id: "global" },
        update: { freeModeEnabled: enabled },
        create: { id: "global", freeModeEnabled: enabled },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "platform.free_mode.updated",
          entity: "PlatformSettings",
          entityId: "global",
          metadata: { enabled },
        },
      });
      return updated;
    });
    return Response.json({ freeModeEnabled: settings.freeModeEnabled });
  } catch (error) {
    return apiError(error);
  }
}
