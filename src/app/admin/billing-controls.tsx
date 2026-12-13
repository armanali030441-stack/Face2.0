"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, CircleAlert, LoaderCircle } from "lucide-react";

type Feature = {
  key: string;
  name: string;
  description: string | null;
  enabled: boolean;
  freeModeIncluded: boolean;
};

type Plan = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  amountMinor: number;
  currency: string;
  interval: "MONTHLY" | "YEARLY" | "LIFETIME";
  trialDays: number;
  enabled: boolean;
  isFree: boolean;
  features: { feature: Feature; enabled: boolean }[];
  _count: { subscriptions: number };
};

type Subscription = {
  id: string;
  status: "PENDING" | "TRIALING" | "ACTIVE" | "PAST_DUE" | "CANCELED" | "EXPIRED";
  endsAt: Date | null;
  trialEndsAt: Date | null;
  createdAt: Date;
  user: { email: string; name: string | null };
  plan: { code: string; name: string };
};

type AdminBillingProps = {
  readOnly: boolean;
  freeModeEnabled: boolean;
  features: Feature[];
  plans: Plan[];
  paymentProvider: {
    providerId: string | null;
    isConfigured: boolean;
    isActive: boolean;
  };
  subscriptions: Subscription[];
};

type ApiResult = {
  error?: { message?: string };
};

async function mutate(
  path: string,
  method: "PATCH" | "POST" | "PUT",
  payload: unknown,
) {
  const response = await fetch(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = (await response.json()) as ApiResult;
  if (!response.ok) {
    throw new Error(result.error?.message ?? "The change could not be saved.");
  }
}

function SectionTitle({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-violet-200">
        {eyebrow}
      </p>
      <h2 className="mt-2 text-xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-400">{description}</p>
    </div>
  );
}

export function AdminBillingControls({
  readOnly,
  freeModeEnabled: initialFreeModeEnabled,
  features,
  plans,
  paymentProvider,
  subscriptions,
}: AdminBillingProps) {
  const router = useRouter();
  const [freeModeEnabled, setFreeModeEnabled] = useState(initialFreeModeEnabled);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pendingKey, setPendingKey] = useState("");
  const [selectedFeatures, setSelectedFeatures] = useState<string[]>([]);
  const [credentialText, setCredentialText] = useState("");

  async function run(
    key: string,
    operation: () => Promise<void>,
    success: string,
  ): Promise<boolean> {
    setPendingKey(key);
    setError("");
    setNotice("");
    try {
      await operation();
      setNotice(success);
      router.refresh();
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The change could not be saved.");
      return false;
    } finally {
      setPendingKey("");
    }
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const saved = await run(
      "plan",
      () =>
        mutate("/api/admin/billing/plans", "POST", {
          code: formData.get("code"),
          name: formData.get("name"),
          description: formData.get("description"),
          amountMinor: Number(formData.get("amountMinor")),
          currency: formData.get("currency"),
          interval: formData.get("interval"),
          trialDays: Number(formData.get("trialDays")),
          enabled: formData.get("enabled") === "on",
          featureKeys: selectedFeatures,
        }),
      "Plan created.",
    );
    if (saved) {
      form.reset();
      setSelectedFeatures([]);
    }
  }

  async function saveTrial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    await run(
      "trial",
      () =>
        mutate("/api/admin/billing/trials", "POST", {
          email: formData.get("email"),
          planCode: formData.get("planCode"),
          trialDays: formData.get("trialDays")
            ? Number(formData.get("trialDays"))
            : undefined,
        }),
      "Trial subscription created.",
    );
  }

  async function configureProvider(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    let credentials: unknown;
    try {
      credentials = JSON.parse(credentialText);
    } catch {
      setError("Credentials must be valid JSON.");
      return;
    }
    if (
      !credentials ||
      typeof credentials !== "object" ||
      Array.isArray(credentials) ||
      Object.values(credentials).some((value) => typeof value !== "string")
    ) {
      setError("Credentials must be a JSON object containing string values.");
      return;
    }

    const saved = await run(
      "provider",
      () =>
        mutate("/api/admin/billing/payment-provider", "PUT", {
          providerId: formData.get("providerId"),
          credentials,
        }),
      "Credentials encrypted and saved. The gateway remains inactive.",
    );
    if (saved) setCredentialText("");
  }

  return (
    <div className="space-y-7">
      {(error || notice) && (
        <div
          role={error ? "alert" : "status"}
          className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${error ? "border-rose-300/20 bg-rose-400/[0.07] text-rose-200" : "border-emerald-300/20 bg-emerald-300/[0.07] text-emerald-100"}`}
        >
          {error ? <CircleAlert size={17} /> : <Check size={17} />}
          {error || notice}
        </div>
      )}

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div>
            <SectionTitle
              eyebrow="Platform setting"
              title="Global Free Mode"
              description="When enabled, subscription payments are bypassed. Feature master switches and Free Mode inclusion still determine which capabilities are available."
            />
          </div>
          {!readOnly && (
            <button
              type="button"
              role="switch"
              aria-checked={freeModeEnabled}
              disabled={Boolean(pendingKey)}
              onClick={() =>
                run(
                  "free-mode",
                  async () => {
                    const enabled = !freeModeEnabled;
                    await mutate("/api/admin/billing/free-mode", "PATCH", { enabled });
                    setFreeModeEnabled(enabled);
                  },
                  "Free Mode setting updated.",
                )
              }
              className={`relative h-8 w-[58px] shrink-0 rounded-full border transition ${freeModeEnabled ? "border-violet-200/40 bg-violet-400/80" : "border-white/15 bg-slate-700"}`}
            >
              <span
                className={`absolute top-[3px] size-6 rounded-full bg-white shadow transition-all ${freeModeEnabled ? "left-[29px]" : "left-[3px]"}`}
              />
              <span className="sr-only">
                {freeModeEnabled ? "Disable Free Mode" : "Enable Free Mode"}
              </span>
            </button>
          )}
        </div>
        <p className="mt-5 border-t border-white/[0.07] pt-4 text-xs text-slate-500">
          Current state:{" "}
          <span className={freeModeEnabled ? "text-emerald-200" : "text-amber-200"}>
            {freeModeEnabled ? "Enabled" : "Disabled"}
          </span>
        </p>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 sm:p-6">
        <SectionTitle
          eyebrow="Feature access"
          title="Feature catalog"
          description="Control whether each feature is available at all and whether it is included while Free Mode is on."
        />
        <div className="mt-5 divide-y divide-white/[0.07]">
          {features.map((feature) => (
            <div
              key={feature.key}
              className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div>
                <p className="text-sm font-medium">{feature.name}</p>
                <p className="mt-1 text-xs text-slate-500">{feature.description}</p>
                <code className="mt-1 block text-[10px] text-slate-600">{feature.key}</code>
              </div>
              {!readOnly && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={Boolean(pendingKey)}
                    onClick={() =>
                      run(
                        `${feature.key}-enabled`,
                        () =>
                          mutate(`/api/admin/billing/features/${feature.key}`, "PATCH", {
                            enabled: !feature.enabled,
                          }),
                        `${feature.name} availability updated.`,
                      )
                    }
                    className={`rounded-lg border px-3 py-2 text-xs ${feature.enabled ? "border-emerald-300/20 text-emerald-100" : "border-white/10 text-slate-400"}`}
                  >
                    {feature.enabled ? "Feature on" : "Feature off"}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(pendingKey) || !feature.enabled}
                    onClick={() =>
                      run(
                        `${feature.key}-free`,
                        () =>
                          mutate(`/api/admin/billing/features/${feature.key}`, "PATCH", {
                            freeModeIncluded: !feature.freeModeIncluded,
                          }),
                        `${feature.name} Free Mode access updated.`,
                      )
                    }
                    className={`rounded-lg border px-3 py-2 text-xs ${feature.freeModeIncluded ? "border-violet-300/25 text-violet-100" : "border-white/10 text-slate-400"}`}
                  >
                    {feature.freeModeIncluded ? "Included in Free" : "Paid access"}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 sm:p-6">
        <SectionTitle
          eyebrow="Commercial access"
          title="Plans"
          description="Create admin-controlled paid plans with explicit feature entitlements and optional trial length."
        />
        <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {plans.map((plan) => (
            <article key={plan.id} className="rounded-xl border border-white/[0.08] p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{plan.name}</p>
                  <p className="mt-1 text-[10px] text-slate-500">{plan.code}</p>
                </div>
                <span className="rounded-full bg-white/[0.06] px-2 py-1 text-[10px] text-slate-300">
                  {plan.isFree ? "Free" : plan.enabled ? "Enabled" : "Disabled"}
                </span>
              </div>
              <p className="mt-4 text-lg font-semibold">
                {plan.isFree
                  ? "Free"
                  : `${(plan.amountMinor / 100).toFixed(2)} ${plan.currency}`}
                {!plan.isFree && (
                  <span className="ml-1 text-xs font-normal text-slate-500">
                    / {plan.interval.toLowerCase()}
                  </span>
                )}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {plan._count.subscriptions} subscriptions · {plan.trialDays} default
                trial days
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {plan.features.map(({ feature, enabled }) => (
                  <span
                    key={feature.key}
                    className={`rounded-md px-2 py-1 text-[10px] ${enabled ? "bg-violet-300/10 text-violet-100" : "bg-white/[0.05] text-slate-500"}`}
                  >
                    {feature.name}
                  </span>
                ))}
              </div>
              {!readOnly && !plan.isFree && (
                <button
                  type="button"
                  disabled={Boolean(pendingKey)}
                  onClick={() =>
                    run(
                      `plan-${plan.id}`,
                      () =>
                        mutate(`/api/admin/billing/plans/${plan.id}`, "PATCH", {
                          enabled: !plan.enabled,
                        }),
                      `${plan.name} plan ${plan.enabled ? "disabled" : "enabled"}.`,
                    )
                  }
                  className="admin-secondary mt-4 w-full py-2"
                >
                  {plan.enabled ? "Disable plan" : "Enable plan"}
                </button>
              )}
            </article>
          ))}
        </div>

        {!readOnly && (
          <form
            onSubmit={savePlan}
            className="mt-6 grid gap-3 rounded-xl border border-white/[0.07] bg-black/10 p-4 md:grid-cols-2"
          >
          <p className="md:col-span-2 text-sm font-medium">Add a paid plan</p>
          <input name="name" required minLength={2} maxLength={100} placeholder="Plan name" className="admin-input" />
          <input name="code" required pattern="[a-zA-Z0-9_-]+" placeholder="Unique plan code" className="admin-input" />
          <input name="amountMinor" required type="number" min={1} step={1} placeholder="Price in minor units (e.g. cents)" className="admin-input" />
          <input name="currency" required minLength={3} maxLength={3} defaultValue="USD" placeholder="Currency code" className="admin-input" />
          <label className="relative">
            <span className="sr-only">Billing interval</span>
            <select name="interval" className="admin-input appearance-none">
              <option value="MONTHLY">Monthly</option>
              <option value="YEARLY">Yearly</option>
              <option value="LIFETIME">Lifetime</option>
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute right-3 top-3.5 text-slate-500" />
          </label>
          <input name="trialDays" required type="number" min={0} max={90} defaultValue={0} placeholder="Trial days (0–90)" className="admin-input" />
          <input name="description" maxLength={500} placeholder="Short description (optional)" className="admin-input md:col-span-2" />
          <label className="flex items-center gap-2 text-xs text-slate-300 md:col-span-2">
            <input type="checkbox" name="enabled" defaultChecked className="accent-violet-400" />
            Enable this plan for Super Admin assignment
          </label>
          <div className="md:col-span-2">
            <p className="mb-2 text-xs text-slate-400">Included features</p>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {features.map((feature) => (
                <label key={feature.key} className="flex items-center gap-2 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={selectedFeatures.includes(feature.key)}
                    onChange={(event) =>
                      setSelectedFeatures((current) =>
                        event.target.checked
                          ? [...current, feature.key]
                          : current.filter((key) => key !== feature.key),
                      )
                    }
                    className="accent-violet-400"
                  />
                  {feature.name}
                </label>
              ))}
            </div>
          </div>
          <button
            type="submit"
            disabled={Boolean(pendingKey)}
            className="admin-primary md:col-span-2"
          >
            {pendingKey === "plan" ? <LoaderCircle className="animate-spin" size={16} /> : null}
            Create plan
          </button>
          </form>
        )}
      </section>

      <section className="grid gap-5 xl:grid-cols-[0.9fr_1.1fr]">
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 sm:p-6">
          <SectionTitle
            eyebrow="Trial access"
            title="Assign a trial"
            description="Grant a user time-limited access to an enabled paid plan."
          />
          {!readOnly ? (
            <form onSubmit={saveTrial} className="mt-5 space-y-3">
            <input name="email" type="email" required placeholder="User email" className="admin-input" />
            <label className="relative block">
              <span className="sr-only">Paid plan</span>
              <select name="planCode" required className="admin-input appearance-none">
                <option value="">Select a paid plan</option>
                {plans.filter((plan) => plan.enabled && !plan.isFree).map((plan) => (
                  <option key={plan.id} value={plan.code}>{plan.name}</option>
                ))}
              </select>
              <ChevronDown size={14} className="pointer-events-none absolute right-3 top-3.5 text-slate-500" />
            </label>
            <input name="trialDays" type="number" min={1} max={90} placeholder="Trial days (uses plan default)" className="admin-input" />
            <p className="text-[11px] leading-5 text-slate-500">
              Leave blank to use the selected plan&apos;s default trial length.
            </p>
            <button type="submit" disabled={Boolean(pendingKey)} className="admin-primary w-full">
              {pendingKey === "trial" ? <LoaderCircle className="animate-spin" size={16} /> : null}
              Start trial
            </button>
            </form>
          ) : (
            <p className="mt-5 text-xs leading-5 text-slate-500">
              Trial assignments are managed by a Super Admin.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 sm:p-6">
          <SectionTitle
            eyebrow="Payment capability"
            title="Gateway configuration"
            description="The gateway architecture is required, but no provider ships enabled. Provider-specific adapters must be installed before activation."
          />
          <div className="mt-4 rounded-xl border border-amber-200/15 bg-amber-100/[0.04] p-3 text-xs leading-5 text-amber-100/80">
            Use sandbox-only credentials. Credentials are encrypted at rest and never
            returned. Do not enter live payment secrets during this foundation phase.
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-white/10 px-2.5 py-1 text-slate-300">
              Provider: {paymentProvider.providerId ?? "None configured"}
            </span>
            <span className={`rounded-full px-2.5 py-1 ${paymentProvider.isActive ? "bg-emerald-300/10 text-emerald-100" : "bg-slate-400/10 text-slate-400"}`}>
              {paymentProvider.isActive ? "Active" : "Inactive"}
            </span>
          </div>
          {!readOnly && (
            <form onSubmit={configureProvider} className="mt-4 space-y-3">
            <input name="providerId" required minLength={2} maxLength={80} pattern="[a-zA-Z0-9._-]+" placeholder="Provider adapter ID" className="admin-input" />
            <textarea
              value={credentialText}
              onChange={(event) => setCredentialText(event.target.value)}
              required
              rows={4}
              spellCheck={false}
              placeholder={'{"sandboxKey":"your-test-key"}'}
              className="admin-input resize-y font-mono text-xs"
            />
            <button type="submit" disabled={Boolean(pendingKey)} className="admin-secondary w-full">
              {pendingKey === "provider" ? <LoaderCircle className="animate-spin" size={16} /> : null}
              Save encrypted credentials (inactive)
            </button>
            </form>
          )}
          {!readOnly && (
            <button
              type="button"
              disabled={Boolean(pendingKey) || !paymentProvider.isConfigured}
              onClick={() =>
                run(
                  "activate",
                  () =>
                    mutate("/api/admin/billing/payment-provider/activate", "PATCH", {
                      active: !paymentProvider.isActive,
                    }),
                  paymentProvider.isActive ? "Gateway deactivated." : "Gateway activated.",
                )
              }
              className="admin-secondary mt-2 w-full"
            >
              {paymentProvider.isActive ? "Deactivate gateway" : "Attempt activation"}
            </button>
          )}
          <p className="mt-3 text-[11px] leading-5 text-slate-500">
            No adapters are bundled, so activation remains blocked until a provider
            integration is separately reviewed and installed.
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-5 sm:p-6">
        <SectionTitle
          eyebrow="Subscription operations"
          title="Recent subscriptions"
          description={readOnly
            ? "Review recent access. Subscription changes are reserved for a Super Admin."
            : "Review recent access and adjust subscription status or feature-level overrides."}
        />
        {subscriptions.length === 0 ? (
          <p className="mt-5 rounded-xl border border-dashed border-white/10 p-5 text-sm text-slate-500">
            No subscriptions yet. Assign a trial above to begin.
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {subscriptions.map((subscription) => (
              <SubscriptionRow
                key={subscription.id}
                subscription={subscription}
                features={features}
                pending={Boolean(pendingKey)}
                readOnly={readOnly}
                run={run}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function SubscriptionRow({
  subscription,
  features,
  pending,
  readOnly,
  run,
}: {
  subscription: Subscription;
  features: Feature[];
  pending: boolean;
  readOnly: boolean;
  run: (
    key: string,
    operation: () => Promise<void>,
    success: string,
  ) => Promise<boolean>;
}) {
  const [status, setStatus] = useState(subscription.status);
  const [trialEndsAt, setTrialEndsAt] = useState(
    subscription.trialEndsAt
      ? toDateTimeLocal(subscription.trialEndsAt)
      : "",
  );
  const [featureKey, setFeatureKey] = useState(features[0]?.key ?? "");
  const [featureEnabled, setFeatureEnabled] = useState(true);

  return (
    <div className="grid gap-3 rounded-xl border border-white/[0.07] p-4 lg:grid-cols-[1fr_auto] lg:items-center">
      <div>
        <p className="text-sm font-medium">{subscription.user.name || subscription.user.email}</p>
        <p className="mt-1 text-xs text-slate-500">
          {subscription.user.email} · {subscription.plan.name} ·{" "}
          {subscription.createdAt.toISOString().slice(0, 10)}
        </p>
        {subscription.trialEndsAt && (
          <p className="mt-1 text-[10px] text-slate-500">
            Trial ends {subscription.trialEndsAt.toISOString().slice(0, 10)}
          </p>
        )}
      </div>
      {readOnly ? (
        <span className="rounded-full bg-white/[0.06] px-3 py-2 text-xs text-slate-300">
          {subscription.status.replace("_", " ")}
        </span>
      ) : (
        <div className="flex flex-wrap gap-2">
        <select
          aria-label={`Subscription status for ${subscription.user.email}`}
          value={status}
          onChange={(event) => setStatus(event.target.value as typeof status)}
          className="admin-input min-w-[135px] py-2"
        >
          {["TRIALING", "ACTIVE", "PAST_DUE", "CANCELED", "EXPIRED"].map((item) => (
            <option key={item} value={item}>{item.replace("_", " ")}</option>
          ))}
        </select>
        {status === "TRIALING" && (
          <input
            aria-label={`Trial end date for ${subscription.user.email}`}
            type="datetime-local"
            value={trialEndsAt}
            onChange={(event) => setTrialEndsAt(event.target.value)}
            className="admin-input"
          />
        )}
        <button
          type="button"
          disabled={pending || (status === "TRIALING" && !trialEndsAt)}
          onClick={() =>
            run(
              `subscription-${subscription.id}`,
              () =>
                mutate(`/api/admin/billing/subscriptions/${subscription.id}`, "PATCH", {
                  status,
                  ...(status === "TRIALING" && trialEndsAt && {
                    trialEndsAt: new Date(trialEndsAt).toISOString(),
                    endsAt: new Date(trialEndsAt).toISOString(),
                  }),
                }),
              "Subscription updated.",
            )
          }
          className="admin-secondary py-2"
        >
          Save status
        </button>
        <select
          aria-label={`Feature override for ${subscription.user.email}`}
          value={featureKey}
          onChange={(event) => setFeatureKey(event.target.value)}
          className="admin-input min-w-[145px] py-2"
        >
          {features.map((feature) => (
            <option key={feature.key} value={feature.key}>{feature.name}</option>
          ))}
        </select>
        <select
          aria-label={`Feature access value for ${subscription.user.email}`}
          value={String(featureEnabled)}
          onChange={(event) => setFeatureEnabled(event.target.value === "true")}
          className="admin-input py-2"
        >
          <option value="true">Grant</option>
          <option value="false">Revoke</option>
        </select>
        <button
          type="button"
          disabled={pending || !featureKey}
          onClick={() =>
            run(
              `override-${subscription.id}`,
              () =>
                mutate("/api/admin/billing/feature-access", "PUT", {
                  subscriptionId: subscription.id,
                  featureKey,
                  enabled: featureEnabled,
                }),
              "Feature override saved.",
            )
          }
          className="admin-secondary py-2"
        >
          Save override
        </button>
        </div>
      )}
    </div>
  );
}

function toDateTimeLocal(value: Date) {
  const local = new Date(value);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  return local.toISOString().slice(0, 16);
}
