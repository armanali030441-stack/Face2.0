import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  Fingerprint,
  Layers3,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { auth } from "@/auth";
import { canReadAdminConsole } from "@/lib/auth/roles";
import { prisma } from "@/lib/db";
import { AdminBillingControls } from "@/app/admin/billing-controls";
import { SignOutButton } from "@/components/sign-out-button";

export const metadata = { title: "Admin console" };

export default async function AdminPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const actor = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, role: true, isActive: true },
  });
  if (!actor?.isActive) redirect("/sign-in");
  if (!canReadAdminConsole(actor.role)) redirect("/dashboard");

  const [settings, features, plans, paymentProvider, subscriptions, userCount] =
    await Promise.all([
      prisma.platformSettings.findUnique({ where: { id: "global" } }),
      prisma.feature.findMany({ orderBy: { name: "asc" } }),
      prisma.plan.findMany({
        include: {
          features: { include: { feature: true } },
          _count: { select: { subscriptions: true } },
        },
        orderBy: [{ isFree: "desc" }, { amountMinor: "asc" }],
      }),
      prisma.paymentProviderConfiguration.findUnique({
        where: { id: "global" },
        select: { providerId: true, isConfigured: true, isActive: true },
      }),
      prisma.subscription.findMany({
        include: {
          user: { select: { email: true, name: true } },
          plan: { select: { code: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      prisma.user.count(),
    ]);

  const freeModeEnabled = settings?.freeModeEnabled ?? true;

  return (
    <main className="mx-auto min-h-screen max-w-[1440px] px-5 py-6 sm:px-8 lg:px-12">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div className="flex items-center gap-3">
          <Link href="/dashboard" className="grid size-9 place-items-center rounded-xl bg-[#9b8cff] text-[#11101b]">
            <Fingerprint size={19} />
          </Link>
          <div>
            <p className="text-sm font-semibold">FaceWeb</p>
            <p className="text-[10px] text-slate-500">
              {actor.role === "SUPER_ADMIN" ? "Super Admin console" : "Admin console"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-slate-400 sm:block">{actor.email}</span>
          <SignOutButton />
        </div>
      </header>

      <div className="mx-auto max-w-6xl py-9">
        <Link href="/dashboard" className="inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white">
          <ArrowLeft size={14} /> Back to workspace
        </Link>
        <div className="mt-7 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-violet-200">
              Platform governance
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Billing & access
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400">
              Manage the free experience, paid plans, trials, subscription access,
              and the provider-neutral payment capability.
            </p>
          </div>
          <span className="rounded-full border border-violet-200/20 bg-violet-300/[0.07] px-3 py-2 text-xs text-violet-100">
            Free Mode {freeModeEnabled ? "enabled" : "disabled"}
          </span>
        </div>

        <div className="mt-7 grid gap-3 sm:grid-cols-3">
          <Metric icon={UsersRound} label="Registered accounts" value={userCount.toLocaleString()} />
          <Metric icon={Layers3} label="Plans available" value={String(plans.filter((plan) => plan.enabled).length)} />
          <Metric
            icon={ShieldCheck}
            label="Payment capability"
            value={
              paymentProvider?.isActive
                ? "Active"
                : paymentProvider?.isConfigured
                  ? "Configured"
                  : "Unconfigured"
            }
          />
        </div>

        <div className="mt-7">
          <AdminBillingControls
            readOnly={actor.role === "ADMIN"}
            freeModeEnabled={freeModeEnabled}
            features={features}
            plans={plans}
            paymentProvider={paymentProvider ?? {
              providerId: null,
              isConfigured: false,
              isActive: false,
            }}
            subscriptions={subscriptions}
          />
        </div>
      </div>
    </main>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <article className="flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4">
      <span className="grid size-10 place-items-center rounded-xl bg-violet-300/10 text-violet-200">
        <Icon size={18} />
      </span>
      <div>
        <p className="text-lg font-semibold">{value}</p>
        <p className="mt-0.5 text-xs text-slate-500">{label}</p>
      </div>
    </article>
  );
}
