import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiError, readJson } from "@/lib/http";
import { requireAdminMutation } from "@/lib/admin/access";
import { decryptPaymentCredentials } from "@/lib/payments/credentials";
import { getPaymentGateway } from "@/lib/payments/registry";

const schema = z.object({ active: z.boolean() });

export async function PATCH(request: Request) {
  try {
    const actor = await requireAdminMutation();
    const { active } = await readJson(request, schema);
    const current = await prisma.paymentProviderConfiguration.findUnique({
      where: { id: "global" },
    });
    if (active) {
      if (!current?.isConfigured || !current.providerId || !current.credentialsCipher) {
        return Response.json(
          {
            error: {
              code: "PAYMENT_PROVIDER_NOT_CONFIGURED",
              message: "Configure provider credentials before activation.",
            },
          },
          { status: 409 },
        );
      }

      const adapter = getPaymentGateway(current.providerId);
      await adapter.validateCredentials(
        decryptPaymentCredentials(current.credentialsCipher),
      );
    }

    const config = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.paymentProviderConfiguration.upsert({
        where: { id: "global" },
        update: { isActive: active, updatedById: actor.id },
        create: {
          id: "global",
          isActive: false,
          isConfigured: false,
          updatedById: actor.id,
        },
        select: { providerId: true, isConfigured: true, isActive: true },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: active
            ? "billing.payment_provider.activated"
            : "billing.payment_provider.deactivated",
          entity: "PaymentProviderConfiguration",
          entityId: "global",
          metadata: { providerId: updated.providerId },
        },
      });
      return updated;
    });
    return Response.json({ paymentProvider: config });
  } catch (error) {
    return apiError(error);
  }
}
