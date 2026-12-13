import { SubscriptionStatus } from "@prisma/client";
import { z } from "zod";
import { requireUser } from "@/lib/auth/permissions";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { apiError, readJson } from "@/lib/http";
import { consumeRateLimit } from "@/lib/redis";
import { decryptPaymentCredentials } from "@/lib/payments/credentials";
import { getPaymentGateway } from "@/lib/payments/registry";
import {
  ensureNoPendingCheckout,
  lockUserBilling,
} from "@/lib/billing/locks";

const schema = z.object({
  planCode: z.string().trim().toLowerCase().min(2).max(80),
});

export async function POST(request: Request) {
  try {
    const actor = await requireUser();
    const limit = await consumeRateLimit(`checkout:${actor.id}`, 10, 3600);
    if (!limit.allowed) {
      throw new AppError("Too many checkout attempts.", 429, "RATE_LIMITED");
    }

    const settings = await prisma.platformSettings.findUnique({
      where: { id: "global" },
      select: { freeModeEnabled: true },
    });
    if (settings?.freeModeEnabled ?? true) {
      throw new AppError(
        "Checkout is unavailable while Global Free Mode is enabled.",
        409,
        "FREE_MODE_ENABLED",
      );
    }

    const { planCode } = await readJson(request, schema);
    const plan = await prisma.plan.findUnique({ where: { code: planCode } });
    if (!plan || !plan.enabled || plan.isFree || plan.amountMinor < 1) {
      throw new AppError("The selected paid plan is unavailable.", 404, "PLAN_NOT_FOUND");
    }

    const provider = await prisma.paymentProviderConfiguration.findUnique({
      where: { id: "global" },
    });
    if (
      !provider?.isActive ||
      !provider.isConfigured ||
      !provider.providerId ||
      !provider.credentialsCipher
    ) {
      throw new AppError(
        "No payment provider is configured and active.",
        503,
        "PAYMENT_PROVIDER_UNAVAILABLE",
      );
    }

    const adapter = getPaymentGateway(provider.providerId);
    const credentials = decryptPaymentCredentials(provider.credentialsCipher);
    if (!process.env.APP_URL) {
      throw new AppError(
        "APP_URL must be set before payment checkout can be created.",
        503,
        "APP_URL_NOT_CONFIGURED",
      );
    }
    const appUrl = new URL(process.env.APP_URL);
    if (
      appUrl.protocol !== "https:" &&
      !(appUrl.protocol === "http:" && appUrl.hostname === "localhost")
    ) {
      throw new AppError("APP_URL must use HTTPS.", 500, "INVALID_APP_URL");
    }
    const subscription = await prisma.$transaction(async (transaction) => {
      await lockUserBilling(transaction, actor.id);
      await ensureNoPendingCheckout(transaction, actor.id);
      const created = await transaction.subscription.create({
        data: {
          userId: actor.id,
          planId: plan.id,
          status: SubscriptionStatus.PENDING,
        },
      });
      await transaction.auditLog.create({
        data: {
          actorId: actor.id,
          action: "billing.checkout.requested",
          entity: "Subscription",
          entityId: created.id,
          metadata: {
            planCode: plan.code,
            amountMinor: plan.amountMinor,
            currency: plan.currency.trim().toUpperCase(),
          },
        },
      });
      return created;
    });

    let checkoutUrl: URL;
    try {
      const checkout = await adapter.createCheckout(credentials, {
        userId: actor.id,
        subscriptionId: subscription.id,
        planCode: plan.code,
        amountMinor: plan.amountMinor,
        currency: plan.currency.trim().toUpperCase(),
        successUrl: new URL("/dashboard?billing=success", appUrl).toString(),
        cancelUrl: new URL("/dashboard?billing=cancelled", appUrl).toString(),
      });
      checkoutUrl = new URL(checkout.checkoutUrl);
      if (checkoutUrl.protocol !== "https:" || checkout.externalReference.length > 200) {
        throw new AppError(
          "Payment adapter returned an invalid checkout response.",
          502,
          "INVALID_CHECKOUT_RESPONSE",
        );
      }

    } catch (error) {
      await prisma.$transaction(async (transaction) => {
        await transaction.subscription.update({
          where: { id: subscription.id },
          data: { status: SubscriptionStatus.CANCELED, endsAt: new Date() },
        });
        await transaction.auditLog.create({
          data: {
            actorId: actor.id,
            action: "billing.checkout.failed",
            entity: "Subscription",
            entityId: subscription.id,
            metadata: {
              planCode: plan.code,
              failureCode:
                error instanceof AppError ? error.code : "CHECKOUT_CREATION_FAILED",
            },
          },
        });
      });
      throw error;
    }

    await prisma.auditLog.create({
      data: {
        actorId: actor.id,
        action: "billing.checkout.created",
        entity: "Subscription",
        entityId: subscription.id,
        metadata: {
          planCode: plan.code,
          amountMinor: plan.amountMinor,
          currency: plan.currency.trim().toUpperCase(),
        },
      },
    });
    return Response.json({
      checkoutUrl: checkoutUrl.toString(),
      subscriptionId: subscription.id,
    });
  } catch (error) {
    return apiError(error);
  }
}
