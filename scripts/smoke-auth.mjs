import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import Redis from "ioredis";

const origin = process.env.APP_URL;
const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
const adminEmail = process.env.FACEWEB_TEST_ADMIN_EMAIL;
const adminPassword = process.env.FACEWEB_TEST_ADMIN_PASSWORD;
const userEmail = process.env.FACEWEB_TEST_USER_EMAIL;
const userPassword = process.env.FACEWEB_TEST_USER_PASSWORD;
const freeFeature = process.env.FACEWEB_TEST_FREE_FEATURE;
const paidFeature = process.env.FACEWEB_TEST_PAID_FEATURE;
const redisDatabaseIndex = process.env.FACEWEB_TEST_REDIS_DB;
const redisLockKey = process.env.FACEWEB_TEST_REDIS_LOCK_KEY;
const redisLockToken = process.env.FACEWEB_TEST_REDIS_LOCK_TOKEN;

function assertLoopbackTargets() {
  const allowedHosts = new Set(["127.0.0.1", "localhost", "::1"]);
  const db = new URL(databaseUrl ?? "");
  const redis = new URL(redisUrl ?? "");
  const app = new URL(origin ?? "");
  assert(allowedHosts.has(db.hostname), "Database target must be loopback.");
  assert(
    decodeURIComponent(db.pathname.slice(1)).startsWith("faceweb_integration_"),
    "Database must be a dedicated integration database.",
  );
  assert(allowedHosts.has(redis.hostname), "Redis target must be loopback.");
  assert(
    Number.isInteger(Number(redis.pathname.slice(1))) &&
      Number(redis.pathname.slice(1)) > 0 &&
      Number(redis.pathname.slice(1)) <= 15 &&
      redis.pathname.slice(1) === redisDatabaseIndex,
    "Redis must use a non-default isolated logical database.",
  );
  assert(allowedHosts.has(app.hostname), "Application target must be loopback.");
}

function updateCookies(jar, response) {
  const setCookies =
    response.headers.getSetCookie?.() ??
    [response.headers.get("set-cookie")].filter(Boolean);
  for (const header of setCookies) {
    const pair = header.split(";", 1)[0];
    const separator = pair.indexOf("=");
    if (separator < 1) continue;
    const name = pair.slice(0, separator);
    const value = pair.slice(separator + 1);
    if (!value || /(?:^|;)\s*Max-Age=0(?:;|$)/i.test(header)) {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
  }
}

function cookieHeader(jar) {
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
}

async function signIn(email, password, expectedRole) {
  const jar = new Map();
  const csrfResponse = await fetch(`${origin}/api/auth/csrf`, {
    headers: { "x-forwarded-for": "198.51.100.77" },
  });
  assert.equal(csrfResponse.status, 200, "Auth.js CSRF endpoint should respond.");
  updateCookies(jar, csrfResponse);
  const { csrfToken } = await csrfResponse.json();
  assert.equal(typeof csrfToken, "string", "Auth.js should issue a CSRF token.");

  const form = new URLSearchParams({
    csrfToken,
    email,
    password,
    callbackUrl: `${origin}/dashboard`,
    json: "true",
  });
  const callbackResponse = await fetch(
    `${origin}/api/auth/callback/credentials`,
    {
      method: "POST",
      redirect: "manual",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: cookieHeader(jar),
        "x-forwarded-for": "198.51.100.77",
      },
      body: form,
    },
  );
  updateCookies(jar, callbackResponse);
  assert(
    [200, 302, 303].includes(callbackResponse.status),
    `Credentials callback returned HTTP ${callbackResponse.status}.`,
  );

  const sessionResponse = await fetch(`${origin}/api/auth/session`, {
    headers: { cookie: cookieHeader(jar) },
  });
  assert.equal(sessionResponse.status, 200);
  const session = await sessionResponse.json();
  assert.equal(session.user?.email, email, "Credentials sign-in should create a session.");
  assert.equal(session.user?.role, expectedRole, "Session role should match the database role.");
  return { jar, session };
}

async function main() {
  assertLoopbackTargets();
  assert(
    adminEmail && adminPassword && userEmail && userPassword && freeFeature && paidFeature,
    "Integration fixture values are required.",
  );

  const prisma = new PrismaClient();
  const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  const rateLimitKeys = new Set(["faceweb:ratelimit:signin:198.51.100.77"]);
  let adminCookie;
  let adminId;
  let freeModeWasDisabled = false;
  try {
    assert(redisLockKey && redisLockToken, "Redis reservation settings are required.");
    await redis.connect();
    assert.equal(
      await redis.get(redisLockKey),
      redisLockToken,
      "The integration runner must own the reserved Redis database.",
    );
    assert.equal(
      await redis.dbsize(),
      1,
      "The reserved Redis database must contain only the runner's lock before smoke tests.",
    );

    let homepage;
    let startupError;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      try {
        homepage = await fetch(origin, { signal: AbortSignal.timeout(3000) });
        if (homepage.status === 200) break;
        startupError = new Error(`Homepage returned HTTP ${homepage.status}.`);
      } catch (error) {
        startupError = error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    assert.equal(homepage?.status, 200, startupError?.message ?? "Application did not start.");

    const anonymousBilling = await fetch(`${origin}/api/admin/billing`);
    const anonymousEntitlement = await fetch(
      `${origin}/api/entitlements/${encodeURIComponent(freeFeature)}`,
    );
    assert.equal(anonymousBilling.status, 401, "Admin API must reject anonymous requests.");
    assert.equal(
      anonymousEntitlement.status,
      401,
      "Entitlement API must reject anonymous requests.",
    );

    const userLogin = await signIn(userEmail, userPassword, "USER");
    const userCookie = cookieHeader(userLogin.jar);
    const deniedAdminResponse = await fetch(`${origin}/api/admin/billing`, {
      headers: { cookie: userCookie },
    });
    assert.equal(deniedAdminResponse.status, 403, "USER must not read Admin APIs.");

    const adminLogin = await signIn(adminEmail, adminPassword, "SUPER_ADMIN");
    adminCookie = cookieHeader(adminLogin.jar);
    adminId = adminLogin.session.user.id;
    rateLimitKeys.add(`faceweb:ratelimit:admin:${adminId}`);
    const adminResponse = await fetch(`${origin}/api/admin/billing`, {
      headers: { cookie: adminCookie },
    });
    assert.equal(adminResponse.status, 200, "Super Admin should read the billing console.");
    const adminData = await adminResponse.json();
    assert.equal(adminData.freeModeEnabled, true);
    assert.equal(adminData.paymentProvider.isConfigured, false);
    assert.equal(
      Object.hasOwn(adminData.paymentProvider, "credentialsCipher"),
      false,
      "Admin API must not expose encrypted provider credentials.",
    );

    const entitlement = async (featureKey) => {
      const response = await fetch(
        `${origin}/api/entitlements/${encodeURIComponent(featureKey)}`,
        { headers: { cookie: userCookie } },
      );
      assert.equal(response.status, 200);
      return response.json();
    };

    assert.equal((await entitlement(freeFeature)).allowed, true);
    assert.equal((await entitlement(paidFeature)).allowed, false);

    const patchFreeMode = async (enabled) => {
      const response = await fetch(`${origin}/api/admin/billing/free-mode`, {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          cookie: adminCookie,
          "x-forwarded-for": "198.51.100.78",
        },
        body: JSON.stringify({ enabled }),
      });
      assert.equal(response.status, 200, `Super Admin Free Mode change to ${enabled} failed.`);
      assert.equal((await response.json()).freeModeEnabled, enabled);
    };

    try {
      freeModeWasDisabled = true;
      await patchFreeMode(false);
      assert.equal((await entitlement(paidFeature)).allowed, true);
      assert.equal((await entitlement(freeFeature)).allowed, false);
      await patchFreeMode(true);
      freeModeWasDisabled = false;
      assert.equal((await entitlement(freeFeature)).allowed, true);
      assert.equal((await entitlement(paidFeature)).allowed, false);
    } finally {
      if (freeModeWasDisabled) {
        await patchFreeMode(true);
        freeModeWasDisabled = false;
      }
    }

    const audits = await prisma.auditLog.findMany({
      where: { actorId: adminId, action: "platform.free_mode.updated" },
      select: { metadata: true },
    });
    const values = audits.map((entry) => entry.metadata?.enabled);
    assert(values.includes(false), "Free Mode disable should write an audit event.");
    assert(values.includes(true), "Free Mode enable should write an audit event.");

    console.log(
      "HTTP integration passed: startup, registration fixture sign-in, session roles, API authorization, Free Mode entitlements, and audit logging.",
    );
  } finally {
    if (freeModeWasDisabled && adminCookie) {
      try {
        const restoreResponse = await fetch(
          `${origin}/api/admin/billing/free-mode`,
          {
            method: "PATCH",
            headers: {
              "content-type": "application/json",
              cookie: adminCookie,
              "x-forwarded-for": "198.51.100.78",
            },
            body: JSON.stringify({ enabled: true }),
          },
        );
        if (!restoreResponse.ok) {
          console.error("Integration cleanup could not restore Free Mode.");
        }
      } catch {
        console.error("Integration cleanup could not reach the Free Mode API.");
      }
    }
    await prisma.$disconnect();
    if (adminId) rateLimitKeys.add(`faceweb:ratelimit:admin:${adminId}`);
    if (redis.status === "wait") await redis.connect();
    try {
      if (redis.status === "ready") {
        await redis.del(...rateLimitKeys);
        assert.equal(await redis.get(redisLockKey), redisLockToken);
        assert.equal(
          await redis.dbsize(),
          1,
          "Smoke tests left unexpected keys in the reserved Redis database.",
        );
      }
    } finally {
      if (redis.status !== "end") await redis.quit();
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Integration smoke test failed.");
  process.exitCode = 1;
});
