import { PaymentOutcome, SubscriptionStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { apiError, limitRequestBody } from "@/lib/http";
import { consumeRateLimit } from "@/lib/redis";
import { decryptPaymentCredentials } from "@/lib/payments/credentials";
import { getPaymentGateway } from "@/lib/payments/registry";
import { lockUserBilling } from "@/lib/billing/locks";
import { billingPeriodEnd } from "@/lib/billing/period";

const eventSchema = z.object({
  eventId: z.string().min(1).max(160),
  subscriptionReference: z.string().min(1).max(100),
  outcome: z.enum(["paid", "failed", "canceled"]),
  amountMinor: z.number().int().min(0).max(2_147_483_647).optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[a-zA-Z]{3}$/)
    .transform((value) => value.toUpperCase())
    .optional(),
}).superRefine((event, context) => {
  if (
    event.outcome === "paid" &&
    (event.amountMinor === undefined || event.currency === undefined)
  ) {
    context.addIssue({
      code: "custom",
      message: "Paid events must include the verified amount and currency.",
    });
  }
});

const checkoutSnapshotSchema = z.object({
  amountMinor: z.number().int().min(1).max(2_147_483_647),
  currency: z.string().regex(/^[A-Z]{3}$/),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ providerId: string }> },
) {
  try {
    const { providerId } = await context.params;
    const limit = await consumeRateLimit(`payment-webhook:${providerId}`, 300, 60);
    if (!limit.allowed) {
      throw new AppError("Webhook request limit exceeded.", 429, "RATE_LIMITED");
    }

    const config = await prisma.paymentProviderConfiguration.findUnique({
      where: { id: "global" },
    });
    if (
      !config?.isActive ||
      config.providerId !== providerId ||
      !config.credentialsCipher
    ) {
      throw new AppError(
        "No active payment adapter matches this webhook.",
        404,
        "PAYMENT_ADAPTER_UNAVAILABLE",
      );
    }

    const adapter = getPaymentGateway(providerId);
    const boundedRequest = await limitRequestBody(request, 32_768);
    const adapterEvent = await adapter.verifyWebhook(
      decryptPaymentCredentials(config.credentialsCipher),
      boundedRequest,
    );
    const parsedEvent = eventSchema.safeParse(adapterEvent);
    if (!parsedEvent.success) {
      throw new AppError(
        "Payment adapter returned an invalid verified event.",
        502,
        "INVALID_PAYMENT_EVENT",
      );
    }
    const verified = parsedEvent.data;
    const result = await prisma.$transaction(async (transaction) => {
      const priorEvent = await transaction.paymentEvent.findUnique({
        where: {
          providerId_providerEventId: {
            providerId,
            providerEventId: verified.eventId,
          },
        },
        select: { id: true },
      });
      if (priorEvent) return { duplicate: true };

      const initialSubscription = await transaction.subscription.findUnique({
        where: { id: verified.subscriptionReference },
        select: { userId: true },
      });
      if (!initialSubscription) {
        throw new AppError(
          "Payment event does not match a subscription.",
          409,
          "SUBSCRIPTION_NOT_FOUND",
        );
      }

      await lockUserBilling(transaction, initialSubscription.userId);
      const subscription = await transaction.subscription.findUnique({
        where: { id: verified.subscriptionReference },
        include: { plan: true },
      });
      if (!subscription) {
        throw new AppError(
          "Payment event does not match a subscription.",
          409,
          "SUBSCRIPTION_NOT_FOUND",
        );
      }

      const checkoutRequest = await transaction.auditLog.findFirst({
        where: {
          entity: "Subscription",
          entityId: subscription.id,
          action: "billing.checkout.requested",
        },
        select: { metadata: true },
      });
      const checkoutSnapshot = checkoutSnapshotSchema.safeParse(
        checkoutRequest?.metadata,
      );

      const inserted = await transaction.paymentEvent.createMany({
        data: {
          providerId,
          providerEventId: verified.eventId,
          subscriptionId: subscription.id,
          outcome:
            verified.outcome === "paid"
              ? PaymentOutcome.PAID
              : verified.outcome === "failed"
                ? PaymentOutcome.FAILED
                : PaymentOutcome.CANCELED,
        },
        skipDuplicates: true,
      });
      if (inserted.count === 0) return { duplicate: true };

      let transitionApplied = false;
      let resultingStatus = subscription.status;
      const receivedAt = new Date();
      const paymentAmountMatches =
        verified.outcome !== "paid" ||
        (checkoutSnapshot.success &&
          verified.amountMinor === checkoutSnapshot.data.amountMinor &&
          verified.currency === checkoutSnapshot.data.currency);
      if (
        subscription.status === SubscriptionStatus.PENDING &&
        paymentAmountMatches
      ) {
        const startsAt = receivedAt;
        const endsAt = billingPeriodEnd(startsAt, subscription.plan.interval);

        resultingStatus =
          verified.outcome === "paid"
            ? SubscriptionStatus.ACTIVE
            : verified.outcome === "failed"
              ? SubscriptionStatus.PAST_DUE
              : SubscriptionStatus.CANCELED;
        const updated = await transaction.subscription.updateMany({
          where: {
            id: subscription.id,
            status: SubscriptionStatus.PENDING,
          },
          data: {
            status: resultingStatus,
            startsAt,
            endsAt: verified.outcome === "paid" ? endsAt : startsAt,
            trialEndsAt: null,
          },
        });
        transitionApplied = updated.count === 1;

        if (transitionApplied && verified.outcome === "paid") {
          await transaction.subscription.updateMany({
            where: {
              userId: subscription.userId,
              id: { not: subscription.id },
              status: {
                in: [SubscriptionStatus.ACTIVE, SubscriptionStatus.TRIALING],
              },
            },
            data: {
              status: SubscriptionStatus.CANCELED,
              endsAt: startsAt,
            },
          });
        }
      }
      await transaction.auditLog.create({
        data: {
          actorId: null,
          action: "billing.payment.event_received",
          entity: "Subscription",
          entityId: subscription.id,
          metadata: {
            providerId,
            providerEventId: verified.eventId,
            outcome: verified.outcome,
            ...(verified.outcome === "paid" && {
              amountMinor: verified.amountMinor,
              currency: verified.currency,
              ...(checkoutSnapshot.success && {
                expectedAmountMinor: checkoutSnapshot.data.amountMinor,
                expectedCurrency: checkoutSnapshot.data.currency,
              }),
            }),
            ...(verified.outcome === "paid" && !paymentAmountMatches && {
              ignoredReason: checkoutSnapshot.success
                ? "PAYMENT_AMOUNT_MISMATCH"
                : "CHECKOUT_SNAPSHOT_UNAVAILABLE",
            }),
            transitionApplied,
            resultingStatus,
          },
        },
      });
      return { duplicate: false, transitionApplied };
    });

    return Response.json({ received: true, duplicate: result.duplicate });
  } catch (error) {
    return apiError(error);
  }
}
