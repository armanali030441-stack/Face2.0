import type { BillingInterval } from "@prisma/client";

export function billingPeriodEnd(
  startsAt: Date,
  interval: BillingInterval,
): Date | null {
  if (interval === "LIFETIME") return null;

  const end = new Date(startsAt);
  const dayOfMonth = end.getUTCDate();
  const monthsToAdd = interval === "MONTHLY" ? 1 : 12;
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + monthsToAdd);

  const lastDayOfMonth = new Date(
    Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0),
  ).getUTCDate();
  end.setUTCDate(Math.min(dayOfMonth, lastDayOfMonth));
  return end;
}
