import { randomUUID, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { Queue } from "bullmq";
import Redis from "ioredis";
import {
  BillingInterval,
  SubscriptionStatus,
  UserRole,
} from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { userCanAccessFeature } from "@/lib/billing/service";
import { consumeRateLimit, getRedis } from "@/lib/redis";
import { getCachedJson, setCachedJson, deleteCachedJson } from "@/lib/cache";
import { writeAuditLog } from "@/lib/audit";
import {
  closeFaceAnalysisQueue,
  createFaceAnalysisWorker,
  enqueueFaceAnalysis,
  faceAnalysisQueueName,
} from "@/lib/jobs/face-analysis";
import {
  decryptPaymentCredentials,
  encryptPaymentCredentials,
} from "@/lib/payments/credentials";
import {
  findPaymentGateway,
  getPaymentGateway,
  registerPaymentGateway,
} from "@/lib/payments/registry";
import type {
  PaymentGatewayAdapter,
  VerifiedPaymentEvent,
} from "@/lib/payments/types";
import { AppError } from "@/lib/errors";
import { POST as registerPOST } from "@/app/api/auth/register/route";
import { POST as webhookPOST } from "@/app/api/payments/webhook/[providerId]/route";

vi.mock("server-only", () => ({}));
vi.mock("@/auth", () => ({ auth: vi.fn().mockResolvedValue(null) }));

const isEnabled = process.env.FACEWEB_RUN_INTEGRATION === "1";
const runId = randomUUID().replaceAll("-", "");
const redisKeysToDelete = new Set<string>();
const cacheKey = `integration-${runId}`;
const paymentProviderId = `integration-${runId.slice(0, 20)}`;

let testUserId = "";
let superAdminId = "";
let planId = "";
let freeFeatureKey = "";
let paidFeatureKey = "";
let encryptionKeyBefore: string | undefined;
let queueInspector: Queue | undefined;
let worker: Awaited<ReturnType<typeof createFaceAnalysisWorker>> | undefined;

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing integration-test setting: ${name}`);
  return value;
}

function assertSafeIntegrationTargets() {
  const databaseUrl = new URL(requiredEnv("DATABASE_URL"));
  const databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
  if (
    !["127.0.0.1", "localhost", "::1"].includes(databaseUrl.hostname) ||
    !databaseName.startsWith("faceweb_integration_")
  ) {
    throw new Error("Integration tests require a dedicated loopback PostgreSQL database.");
  }

  const redisUrl = new URL(requiredEnv("REDIS_URL"));
  const redisDatabase = Number(redisUrl.pathname.slice(1));
  if (
    !["127.0.0.1", "localhost", "::1"].includes(redisUrl.hostname) ||
    !Number.isInteger(redisDatabase) ||
    redisDatabase < 1 ||
    redisDatabase > 15 ||
    String(redisDatabase) !== process.env.FACEWEB_TEST_REDIS_DB
  ) {
    throw new Error("Integration tests require an isolated loopback Redis database.");
  }
}

describe.skipIf(!isEnabled)("Phase 1 local integration", () => {
  beforeAll(async () => {
    assertSafeIntegrationTargets();
    const adminEmail = requiredEnv("FACEWEB_TEST_ADMIN_EMAIL");
    const adminPassword = requiredEnv("FACEWEB_TEST_ADMIN_PASSWORD");
    const userEmail = requiredEnv("FACEWEB_TEST_USER_EMAIL");
    const userPassword = requiredEnv("FACEWEB_TEST_USER_PASSWORD");
    freeFeatureKey = requiredEnv("FACEWEB_TEST_FREE_FEATURE");
    paidFeatureKey = requiredEnv("FACEWEB_TEST_PAID_FEATURE");

    const databaseRows = await prisma.$queryRaw<
      { database_name: string }[]
    >`SELECT current_database() AS database_name`;
    expect(databaseRows[0]?.database_name).toBe(
      decodeURIComponent(new URL(requiredEnv("DATABASE_URL")).pathname.slice(1)),
    );

    const migrations = await prisma.$queryRaw<
      { migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[]
    >`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY migration_name`;
    expect(
      migrations
        .filter((migration) => migration.finished_at && !migration.rolled_back_at)
        .map((migration) => migration.migration_name)
        .sort(),
    ).toEqual([
      "20261211120500_phase1_foundation",
      "20261212142200_admin_role",
    ]);

    const redis = getRedis();
    expect(await redis.ping()).toBe("PONG");
    expect(await redis.get(requiredEnv("FACEWEB_TEST_REDIS_LOCK_KEY"))).toBe(
      requiredEnv("FACEWEB_TEST_REDIS_LOCK_TOKEN"),
    );
    expect(await redis.dbsize()).toBe(1);

    encryptionKeyBefore = process.env.PAYMENT_ENCRYPTION_KEY;
    process.env.PAYMENT_ENCRYPTION_KEY = randomBytes(32).toString("base64");

    const superAdmin = await prisma.user.create({
      data: {
        email: adminEmail,
        name: "Integration Super Admin",
        passwordHash: await bcrypt.hash(adminPassword, 12),
        role: UserRole.SUPER_ADMIN,
      },
      select: { id: true },
    });
    superAdminId = superAdmin.id;

    const user = await prisma.user.create({
      data: {
        email: userEmail,
        name: "Integration User",
        passwordHash: await bcrypt.hash(userPassword, 12),
        role: UserRole.USER,
      },
      select: { id: true },
    });
    testUserId = user.id;

    const settings = await prisma.platformSettings.create({
      data: { id: "global" },
    });
    expect(settings.freeModeEnabled).toBe(true);

    const freeFeature = await prisma.feature.create({
      data: {
        key: freeFeatureKey,
        name: "Integration Free Feature",
        enabled: true,
        freeModeIncluded: true,
      },
    });
    const paidFeature = await prisma.feature.create({
      data: {
        key: paidFeatureKey,
        name: "Integration Paid Feature",
        enabled: true,
        freeModeIncluded: false,
      },
    });

    const plan = await prisma.plan.create({
      data: {
        code: `integration-${runId}`,
        name: "Integration Test Plan",
        amountMinor: 1299,
        currency: "USD",
        interval: BillingInterval.MONTHLY,
        enabled: true,
        isFree: false,
      },
    });
    planId = plan.id;
    await prisma.planFeature.create({
      data: { planId: plan.id, featureId: paidFeature.id, enabled: true },
    });
    await prisma.subscription.create({
      data: {
        userId: user.id,
        planId: plan.id,
        status: SubscriptionStatus.ACTIVE,
        startsAt: new Date(Date.now() - 60_000),
        endsAt: new Date(Date.now() + 86_400_000),
      },
    });

    expect(freeFeature.key).toBe(freeFeatureKey);
    expect(paidFeature.key).toBe(paidFeatureKey);
  }, 30_000);

  afterAll(async () => {
    if (worker) await worker.close();
    await closeFaceAnalysisQueue();
    if (queueInspector) {
      await queueInspector.obliterate({ force: true });
      await queueInspector.close();
    }

    const providerConfiguration =
      await prisma.paymentProviderConfiguration.findUnique({
        where: { id: "global" },
        select: { providerId: true },
      });
    if (providerConfiguration?.providerId === paymentProviderId) {
      await prisma.paymentProviderConfiguration.update({
        where: { id: "global" },
        data: {
          providerId: null,
          credentialsCipher: null,
          isConfigured: false,
          isActive: false,
          updatedById: null,
        },
      });
    }

    const redis = getRedis();
    if (redis.status === "ready") {
      const keys = [...redisKeysToDelete];
      if (keys.length > 0) await redis.del(...keys);
      await deleteCachedJson(cacheKey);
      await redis.quit();
    } else {
      redis.disconnect();
    }
    await prisma.$disconnect();

    if (encryptionKeyBefore === undefined) {
      delete process.env.PAYMENT_ENCRYPTION_KEY;
    } else {
      process.env.PAYMENT_ENCRYPTION_KEY = encryptionKeyBefore;
    }
  });

  it("uses the migrated PostgreSQL schema and expected defaults", async () => {
    const settings = await prisma.platformSettings.findUniqueOrThrow({
      where: { id: "global" },
    });
    expect(settings.freeModeEnabled).toBe(true);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: testUserId },
    });
    expect(user.role).toBe(UserRole.USER);
    expect(user.isActive).toBe(true);
  });

  it("enforces Free Mode and paid entitlements against persisted records", async () => {
    expect(await userCanAccessFeature(testUserId, freeFeatureKey)).toBe(true);
    expect(await userCanAccessFeature(testUserId, paidFeatureKey)).toBe(false);

    await prisma.platformSettings.update({
      where: { id: "global" },
      data: { freeModeEnabled: false },
    });
    try {
      expect(await userCanAccessFeature(testUserId, paidFeatureKey)).toBe(true);
      expect(await userCanAccessFeature(testUserId, freeFeatureKey)).toBe(false);
    } finally {
      await prisma.platformSettings.update({
        where: { id: "global" },
        data: { freeModeEnabled: true },
      });
    }
  });

  it("uses Redis for rate limiting, JSON caching, and isolated BullMQ work", async () => {
    const redisRateKey = `faceweb:ratelimit:integration:${runId}`;
    redisKeysToDelete.add(redisRateKey);

    expect((await consumeRateLimit(`integration:${runId}`, 2, 60)).allowed).toBe(true);
    expect((await consumeRateLimit(`integration:${runId}`, 2, 60)).allowed).toBe(true);
    expect((await consumeRateLimit(`integration:${runId}`, 2, 60)).allowed).toBe(false);

    await setCachedJson(cacheKey, { runId, status: "cached" }, 60);
    await expect(getCachedJson(cacheKey)).resolves.toEqual({
      runId,
      status: "cached",
    });

    queueInspector = new Queue(faceAnalysisQueueName, {
      connection: new Redis(requiredEnv("REDIS_URL"), {
        maxRetriesPerRequest: null,
        enableReadyCheck: false,
      }),
    });
    worker = createFaceAnalysisWorker(
      async (job) => ({ receivedAssetId: job.data.assetId }),
    );
    await worker.waitUntilReady();
    const completed = new Promise<{ receivedAssetId: string }>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error("Integration BullMQ job did not complete in time.")),
        15_000,
      );
      worker?.once("completed", (_job, result) => {
        clearTimeout(timeout);
        resolve(result as { receivedAssetId: string });
      });
      worker?.once("failed", (_job, error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });
    await enqueueFaceAnalysis({
      userId: testUserId,
      assetId: runId,
      modelId: "integration-probe",
    });
    await expect(completed).resolves.toEqual({ receivedAssetId: runId });
  }, 30_000);

  it("registers users through the real API and persists only password hashes", async () => {
    const email = `registration-${runId}@example.invalid`;
    const password = `Integration-${runId}-Aa9!`;
    redisKeysToDelete.add(
      `faceweb:ratelimit:register:integration-${runId}`,
    );
    const request = () =>
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-real-ip": `integration-${runId}`,
        },
        body: JSON.stringify({ name: "API Integration User", email, password }),
      });

    const response = await registerPOST(request());
    expect(response.status).toBe(201);
    const responseBody = await response.json();
    expect(responseBody.user).not.toHaveProperty("passwordHash");
    expect(JSON.stringify(responseBody)).not.toContain(password);

    const persisted = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(persisted.passwordHash).not.toBe(password);
    expect(await bcrypt.compare(password, persisted.passwordHash ?? "")).toBe(true);
    expect(persisted.role).toBe(UserRole.USER);

    const duplicateResponse = await registerPOST(request());
    expect(duplicateResponse.status).toBe(409);
  });

  it("round-trips authenticated credential ciphertext and rejects tampering", () => {
    const encrypted = encryptPaymentCredentials({
      privateKey: `integration-only-${runId}`,
    });
    expect(encrypted).not.toContain(`integration-only-${runId}`);
    expect(decryptPaymentCredentials(encrypted)).toEqual({
      privateKey: `integration-only-${runId}`,
    });
    expect(() =>
      decryptPaymentCredentials(`${encrypted.slice(0, -2)}AA`),
    ).toThrow(AppError);
  });

  it("fails closed without an adapter and verifies webhook signatures, price, and idempotency", async () => {
    expect(findPaymentGateway(paymentProviderId)).toBeUndefined();
    expect(() => getPaymentGateway(`missing-${runId}`)).toThrow(AppError);
    redisKeysToDelete.add(
      `faceweb:ratelimit:payment-webhook:${paymentProviderId}`,
    );

    const webhookUser = await prisma.user.create({
      data: {
        email: `webhook-${runId}@example.invalid`,
        name: "Webhook Integration User",
        role: UserRole.USER,
      },
      select: { id: true },
    });
    const expectedCredentials = { integrationSecret: `not-a-real-key-${runId}` };
    const credentialsCipher = encryptPaymentCredentials(expectedCredentials);
    await prisma.paymentProviderConfiguration.create({
      data: {
        id: "global",
        providerId: paymentProviderId,
        credentialsCipher,
        isConfigured: true,
        isActive: true,
      },
    });

    const adapter: PaymentGatewayAdapter = {
      providerId: paymentProviderId,
      validateCredentials: async () => {},
      createCheckout: async () => {
        throw new Error("Checkout is outside this webhook integration test.");
      },
      verifyWebhook: async (credentials, request) => {
        if (
          credentials.integrationSecret !== expectedCredentials.integrationSecret ||
          request.headers.get("x-integration-signature") !== "valid-test-signature"
        ) {
          throw new AppError("Invalid test signature.", 401, "INVALID_SIGNATURE");
        }
        return (await request.json()) as VerifiedPaymentEvent;
      },
    };
    registerPaymentGateway(adapter);

    const successfulSubscription = await prisma.subscription.create({
      data: {
        userId: webhookUser.id,
        planId,
        status: SubscriptionStatus.PENDING,
      },
    });
    await prisma.auditLog.create({
      data: {
        actorId: superAdminId,
        action: "billing.checkout.requested",
        entity: "Subscription",
        entityId: successfulSubscription.id,
        metadata: { amountMinor: 1299, currency: "USD" },
      },
    });
    const successfulEvent: VerifiedPaymentEvent = {
      eventId: `paid-${runId}`,
      subscriptionReference: successfulSubscription.id,
      outcome: "paid",
      amountMinor: 1299,
      currency: "USD",
    };
    const postWebhook = (event: VerifiedPaymentEvent, signature: string) =>
      webhookPOST(
        new Request(`http://localhost/api/payments/webhook/${paymentProviderId}`, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-integration-signature": signature,
          },
          body: JSON.stringify(event),
        }),
        { params: Promise.resolve({ providerId: paymentProviderId }) },
      );

    const invalidSignature = await postWebhook(
      successfulEvent,
      "invalid-test-signature",
    );
    expect(invalidSignature.status).toBe(401);
    expect(
      await prisma.paymentEvent.count({
        where: { providerId: paymentProviderId },
      }),
    ).toBe(0);

    const firstDelivery = await postWebhook(
      successfulEvent,
      "valid-test-signature",
    );
    expect(firstDelivery.status).toBe(200);
    await expect(firstDelivery.json()).resolves.toMatchObject({
      received: true,
      duplicate: false,
    });

    const replay = await postWebhook(successfulEvent, "valid-test-signature");
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      received: true,
      duplicate: true,
    });
    await expect(
      prisma.subscription.findUniqueOrThrow({
        where: { id: successfulSubscription.id },
      }),
    ).resolves.toMatchObject({ status: SubscriptionStatus.ACTIVE });

    const mismatchSubscription = await prisma.subscription.create({
      data: {
        userId: webhookUser.id,
        planId,
        status: SubscriptionStatus.PENDING,
      },
    });
    await prisma.auditLog.create({
      data: {
        actorId: superAdminId,
        action: "billing.checkout.requested",
        entity: "Subscription",
        entityId: mismatchSubscription.id,
        metadata: { amountMinor: 1299, currency: "USD" },
      },
    });
    await postWebhook(
      {
        eventId: `mismatch-${runId}`,
        subscriptionReference: mismatchSubscription.id,
        outcome: "paid",
        amountMinor: 1,
        currency: "USD",
      },
      "valid-test-signature",
    );
    await expect(
      prisma.subscription.findUniqueOrThrow({
        where: { id: mismatchSubscription.id },
      }),
    ).resolves.toMatchObject({ status: SubscriptionStatus.PENDING });

    const concurrentSubscription = await prisma.subscription.create({
      data: {
        userId: webhookUser.id,
        planId,
        status: SubscriptionStatus.PENDING,
      },
    });
    await prisma.auditLog.create({
      data: {
        actorId: superAdminId,
        action: "billing.checkout.requested",
        entity: "Subscription",
        entityId: concurrentSubscription.id,
        metadata: { amountMinor: 1299, currency: "USD" },
      },
    });
    const concurrentEvent: VerifiedPaymentEvent = {
      eventId: `concurrent-${runId}`,
      subscriptionReference: concurrentSubscription.id,
      outcome: "paid",
      amountMinor: 1299,
      currency: "USD",
    };
    const concurrentResponses = await Promise.all([
      postWebhook(concurrentEvent, "valid-test-signature"),
      postWebhook(concurrentEvent, "valid-test-signature"),
    ]);
    expect(concurrentResponses.map((response) => response.status)).toEqual([
      200,
      200,
    ]);
    const concurrentBodies = await Promise.all(
      concurrentResponses.map((response) => response.json()),
    );
    expect(
      concurrentBodies.filter((body) => body.duplicate === false),
    ).toHaveLength(1);
    expect(
      concurrentBodies.filter((body) => body.duplicate === true),
    ).toHaveLength(1);
    await expect(
      prisma.subscription.findUniqueOrThrow({
        where: { id: concurrentSubscription.id },
      }),
    ).resolves.toMatchObject({ status: SubscriptionStatus.ACTIVE });

    const paymentAudits = await prisma.auditLog.findMany({
      where: {
        entity: "Subscription",
        entityId: {
          in: [
            successfulSubscription.id,
            mismatchSubscription.id,
            concurrentSubscription.id,
          ],
        },
        action: "billing.payment.event_received",
      },
      select: { metadata: true },
    });
    expect(paymentAudits).toHaveLength(3);
    expect(JSON.stringify(paymentAudits)).not.toContain(
      expectedCredentials.integrationSecret,
    );
    expect(JSON.stringify(paymentAudits)).toContain("PAYMENT_AMOUNT_MISMATCH");
    expect(
      await prisma.paymentEvent.count({
        where: { providerId: paymentProviderId },
      }),
    ).toBe(3);

  }, 30_000);

  it("persists audit records linked to the acting user", async () => {
    const action = `integration.audit.${runId}`;
    await writeAuditLog({
      actorId: testUserId,
      action,
      entity: "IntegrationProbe",
      entityId: runId,
      metadata: { verified: true },
    });

    await expect(
      prisma.auditLog.findFirstOrThrow({
        where: { actorId: testUserId, action, entityId: runId },
        select: { metadata: true },
      }),
    ).resolves.toMatchObject({ metadata: { verified: true } });
  });
});
