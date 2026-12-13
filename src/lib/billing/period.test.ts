import { describe, expect, it } from "vitest";
import { billingPeriodEnd } from "./period";

describe("billingPeriodEnd", () => {
  it("clamps monthly renewals to the last day of shorter months", () => {
    expect(
      billingPeriodEnd(new Date("2026-01-31T12:30:00.000Z"), "MONTHLY"),
    ).toEqual(new Date("2026-02-28T12:30:00.000Z"));
    expect(
      billingPeriodEnd(new Date("2024-01-31T12:30:00.000Z"), "MONTHLY"),
    ).toEqual(new Date("2024-02-29T12:30:00.000Z"));
  });

  it("clamps leap-day annual renewals and leaves lifetime plans unbounded", () => {
    expect(
      billingPeriodEnd(new Date("2024-02-29T12:30:00.000Z"), "YEARLY"),
    ).toEqual(new Date("2025-02-28T12:30:00.000Z"));
    expect(
      billingPeriodEnd(new Date("2024-02-29T12:30:00.000Z"), "LIFETIME"),
    ).toBeNull();
  });
});
