export type EntitlementStatus =
  | "PENDING"
  | "TRIALING"
  | "ACTIVE"
  | "PAST_DUE"
  | "CANCELED"
  | "EXPIRED";

export type EntitlementInput = {
  freeModeEnabled: boolean;
  featureEnabled: boolean;
  freeModeIncluded: boolean;
  planAllowsFeature: boolean;
  subscription?: {
    status: EntitlementStatus;
    startsAt: Date;
    endsAt: Date | null;
    trialEndsAt: Date | null;
  };
  override?: boolean;
  now?: Date;
};

export function canAccessFeature(input: EntitlementInput): boolean {
  if (!input.featureEnabled) return false;
  if (input.freeModeEnabled) return input.freeModeIncluded;
  if (!input.subscription) return false;

  const now = input.now ?? new Date();
  if (input.subscription.startsAt > now) return false;
  if (input.subscription.status === "TRIALING") {
    const trialIsValid =
      input.subscription.trialEndsAt !== null &&
      input.subscription.trialEndsAt > now &&
      (input.subscription.endsAt === null || input.subscription.endsAt > now);
    if (!trialIsValid) return false;
  } else if (
    input.subscription.status !== "ACTIVE" ||
    (input.subscription.endsAt !== null && input.subscription.endsAt <= now)
  ) {
    return false;
  }

  if (input.override !== undefined) return input.override;
  return input.planAllowsFeature;
}
