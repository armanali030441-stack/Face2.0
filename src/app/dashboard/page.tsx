import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRight, Fingerprint, ScanFace, Sparkles, Video } from "lucide-react";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";
import { userCanAccessFeature } from "@/lib/billing/service";
import { SignOutButton } from "@/components/sign-out-button";

const starterFeatures = [
  { key: "face_studio", title: "Face Studio", icon: ScanFace },
  { key: "ai_processing", title: "AI Processing", icon: Sparkles },
  { key: "live_sessions", title: "Live Sessions", icon: Video },
];

export default async function DashboardPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/sign-in");

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, name: true, role: true, isActive: true },
  });
  if (!user?.isActive) redirect("/sign-in");

  const [settings, featureAccess] = await Promise.all([
    prisma.platformSettings.findUnique({ where: { id: "global" } }),
    Promise.all(
      starterFeatures.map(async (feature) => ({
        ...feature,
        allowed: await userCanAccessFeature(user.id, feature.key),
      })),
    ),
  ]);
  const firstName = user.name?.split(" ")[0] || user.email.split("@")[0];

  return (
    <main className="mx-auto min-h-screen max-w-[1440px] px-5 py-7 sm:px-8 lg:px-12">
      <header className="flex items-center justify-between border-b border-[var(--line)] pb-5">
        <Link href="/" className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-[#9b8cff] text-[#11101b]">
            <Fingerprint size={19} />
          </span>
          <span className="font-semibold">FaceWeb</span>
        </Link>
        <div className="flex items-center gap-3">
          <span className="hidden text-sm text-slate-400 sm:block">{user.email}</span>
          {(user.role === "ADMIN" || user.role === "SUPER_ADMIN") && (
            <Link
              href="/admin"
              className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-200 hover:bg-white/[0.05]"
            >
              Admin console
            </Link>
          )}
          <SignOutButton />
        </div>
      </header>

      <section className="mx-auto max-w-5xl py-14 sm:py-20">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-sm text-violet-200">Your FaceWeb workspace</p>
            <h1 className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">
              Good to see you, {firstName}.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-6 text-slate-400">
              Your foundation is ready. FaceWeb features are controlled by your
              account access and the platform&apos;s Free Mode settings.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/[0.07] px-3 py-2 text-xs text-emerald-100">
            <span className="size-1.5 rounded-full bg-emerald-300" />
            {(settings?.freeModeEnabled ?? true)
              ? "Free Mode enabled"
              : "Subscription access"}
          </div>
        </div>

        <div className="mt-10 grid gap-4 md:grid-cols-3">
          {featureAccess.map(({ key, title, icon: Icon, allowed }) => (
            <article
              key={key}
              className="rounded-2xl border border-white/[0.09] bg-white/[0.025] p-5"
            >
              <div className="flex items-center justify-between">
                <span className="grid size-10 place-items-center rounded-xl bg-violet-300/10 text-violet-200">
                  <Icon size={19} />
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${allowed ? "bg-emerald-300/10 text-emerald-200" : "bg-slate-400/10 text-slate-400"}`}
                >
                  {allowed ? "Available" : "Not included"}
                </span>
              </div>
              <h2 className="mt-6 text-base font-semibold">{title}</h2>
              <p className="mt-2 text-xs leading-5 text-slate-400">
                {allowed
                  ? "Available in your current access."
                  : "Ask your Super Admin about this feature."}
              </p>
            </article>
          ))}
        </div>

        <div className="mt-8 flex items-center justify-between rounded-2xl border border-violet-200/10 bg-violet-300/[0.045] p-5">
          <div>
            <h2 className="text-sm font-medium">Built to grow with your ideas</h2>
            <p className="mt-1 text-xs text-slate-400">
              AI and live experiences will be enabled as their providers are configured.
            </p>
          </div>
          <ArrowUpRight size={18} className="text-violet-200" />
        </div>
      </section>
    </main>
  );
}
