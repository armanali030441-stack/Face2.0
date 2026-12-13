import { describe, expect, it } from "vitest";
import { canAccessFeature } from "./entitlements";

const now = new Date("2026-01-01T00:00:00.000Z");
const startedAt = new Date("2025-12-01T00:00:00.000Z");

describe("canAccessFeature", () => {
  it("allows Free Mode features included in the free catalog without a subscription", () => {
    expect(
      canAccessFeature({
        freeModeEnabled: true,
        featureEnabled: true,
        freeModeIncluded: true,
        planAllowsFeature: false,
        now,
      }),
    ).toBe(true);
  });

  it("keeps features unavailable in Free Mode behind an active paid entitlement", () => {
    const base = {
      freeModeEnabled: true,
      featureEnabled: true,
      freeModeIncluded: false,
      planAllowsFeature: true,
      now,
    };

    expect(canAccessFeature(base)).toBe(false);
    expect(
      canAccessFeature({
        ...base,
        freeModeEnabled: false,
        subscription: {
          status: "ACTIVE",
          startsAt: startedAt,
          endsAt: null,
          trialEndsAt: null,
        },
      }),
    ).toBe(true);
  });

  it("limits trial access to the trial period and included plan features", () => {
    const base = {
      freeModeEnabled: false,
      featureEnabled: true,
      freeModeIncluded: false,
      planAllowsFeature: true,
      now,
    };

    expect(
      canAccessFeature({
        ...base,
        subscription: {
          status: "TRIALING",
          startsAt: startedAt,
          endsAt: new Date("2026-01-04T00:00:00.000Z"),
          trialEndsAt: new Date("2026-01-04T00:00:00.000Z"),
        },
      }),
    ).toBe(true);
    expect(
      canAccessFeature({
        ...base,
        subscription: {
          status: "TRIALING",
          startsAt: startedAt,
          endsAt: null,
          trialEndsAt: now,
        },
      }),
    ).toBe(false);
    expect(
      canAccessFeature({
        ...base,
        planAllowsFeature: false,
        subscription: {
          status: "TRIALING",
          startsAt: startedAt,
          endsAt: new Date("2026-01-04T00:00:00.000Z"),
          trialEndsAt: new Date("2026-01-04T00:00:00.000Z"),
        },
      }),
    ).toBe(false);
  });

  it("honors valid subscription overrides but not Free Mode or feature switches", () => {
    const base = {
      freeModeEnabled: false,
      featureEnabled: true,
      freeModeIncluded: false,
      planAllowsFeature: false,
      now,
      subscription: {
        status: "ACTIVE" as const,
        startsAt: startedAt,
        endsAt: null,
        trialEndsAt: null,
      },
    };

    expect(canAccessFeature({ ...base, override: true })).toBe(true);
    expect(canAccessFeature({ ...base, override: false })).toBe(false);
    expect(
      canAccessFeature({
        ...base,
        freeModeEnabled: true,
        freeModeIncluded: true,
        override: false,
      }),
    ).toBe(true);
    expect(
      canAccessFeature({
        ...base,
        featureEnabled: false,
        override: true,
      }),
    ).toBe(false);
  });

  it("does not grant access for invalid status or expired subscriptions", () => {
    const base = {
      freeModeEnabled: false,
      featureEnabled: true,
      freeModeIncluded: false,
      planAllowsFeature: true,
      now,
    };

    for (const status of ["CANCELED", "EXPIRED", "PAST_DUE"] as const) {
      expect(
        canAccessFeature({
          ...base,
          subscription: {
            status,
            startsAt: startedAt,
            endsAt: null,
            trialEndsAt: null,
          },
        }),
      ).toBe(false);
    }

    expect(
      canAccessFeature({
        ...base,
        subscription: {
          status: "ACTIVE",
          startsAt: startedAt,
          endsAt: new Date("2025-12-31T23:59:59.000Z"),
          trialEndsAt: null,
        },
      }),
    ).toBe(false);
  });

  it("rejects access before a subscription starts and after either trial end", () => {
    const base = {
      freeModeEnabled: false,
      featureEnabled: true,
      freeModeIncluded: false,
      planAllowsFeature: true,
      now,
      override: true,
    };

    expect(
      canAccessFeature({
        ...base,
        subscription: {
          status: "ACTIVE",
          startsAt: new Date("2026-01-02T00:00:00.000Z"),
          endsAt: null,
          trialEndsAt: null,
        },
      }),
    ).toBe(false);
    expect(
      canAccessFeature({
        ...base,
        subscription: {
          status: "TRIALING",
          startsAt: startedAt,
          endsAt: new Date("2025-12-31T23:59:59.000Z"),
          trialEndsAt: new Date("2026-01-04T00:00:00.000Z"),
        },
      }),
    ).toBe(false);
  });
});
