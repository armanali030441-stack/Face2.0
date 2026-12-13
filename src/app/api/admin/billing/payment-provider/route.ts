import { z } from "zod";
import { prisma } from "@/lib/db";
import { apiError, readJson } from "@/lib/http";
import { requireAdminMutation, requireAdminRead } from "@/lib/admin/access";
import { encryptPaymentCredentials } from "@/lib/payments/credentials";
import { findPaymentGateway } from "@/lib/payments/registry";

const schema = z.object({
  providerId: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9._-]{1,79}$/),
  credentials: z.record(
    z.string().min(1).max(4096),
    z.string().min(1).max(4096),
  ).refine(
    (credentials) =>
      Object.keys(credentials).length > 0 &&
      Object.keys(credentials).length <= 32,
  ),
});

export async function GET() {
  try {
    await requireAdminRead();
    const config = await prisma.paymentProviderConfiguration.findUnique({
      where: { id: "global" },
      select: { providerId: true, isConfigured: true, isActive: true },
    });
    return Response.json({
      paymentProvider: config ?? {
        providerId: null,
        isConfigured: false,
        isActive: false,
      },
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const actor = await requireAdminMutation();
    const input = await readJson(request, schema);
    const adapter = findPaymentGateway(input.providerId);
    if (adapter) await adapter.validateCredentials(input.credentials);
    const credentialsCipher = encryptPaymentCredentials(input.credentials);

    const config = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.paymentProviderConfiguration.upsert({
        where: { id: "global" },
        update: {
          providerId: input.providerId,
          credentialsCipher,
          isConfigured: true,
          isActive: false,
          updatedById: actor.id,
        },
        create: {
          id: "global",
          providerId: input.providerId,
          credentialsCipher,
          isConfigured: true,
          isActive: false,
          updatedById: actor.id,
        },
        select: { providerId: true, isConfigured: true, isActive: true },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "billing.payment_provider.configured",
          entity: "PaymentProviderConfiguration",
          entityId: "global",
          metadata: {
            providerId: input.providerId,
            credentialFieldCount: Object.keys(input.credentials).length,
          },
        },
      });
      return updated;
    });
    return Response.json({ paymentProvider: config });
  } catch (error) {
    return apiError(error);
  }
}
