import Link from "next/link";
import {
  ArrowUpRight,
  AudioLines,
  Check,
  CirclePlay,
  Fingerprint,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

const highlights = [
  {
    icon: Fingerprint,
    title: "Face-first workspace",
    description:
      "A focused home for face capture, creative tools, and future AI workflows.",
  },
  {
    icon: Sparkles,
    title: "Local-first AI foundation",
    description:
      "Designed around open-source models and processing that can stay on your device.",
  },
  {
    icon: ShieldCheck,
    title: "Admin-owned access",
    description:
      "Free Mode starts on. Plans, trials, and feature access stay under Super Admin control.",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-[1440px] flex-col px-5 sm:px-8 lg:px-14">
      <header className="flex h-20 items-center justify-between border-b border-[var(--line)]">
        <Link href="/" className="flex items-center gap-3" aria-label="FaceWeb home">
          <span className="grid size-9 place-items-center rounded-xl bg-[#9b8cff] text-[#11101b]">
            <Fingerprint size={19} strokeWidth={2.5} />
          </span>
          <span className="text-[17px] font-semibold tracking-tight">FaceWeb</span>
          <span className="hidden rounded-full border border-[var(--line)] px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.18em] text-[var(--muted)] sm:inline-flex">
            Studio
          </span>
        </Link>
        <nav className="flex shrink-0 items-center gap-2">
          <Link
            href="/sign-in"
            className="hidden rounded-xl px-4 py-2.5 text-sm text-slate-300 transition hover:bg-white/[0.06] hover:text-white sm:inline-flex"
          >
            Sign in
          </Link>
          <Link
            href="/sign-up"
            className="rounded-xl bg-white px-2.5 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-violet-100 sm:px-4 sm:text-sm"
          >
            <span className="sm:hidden">Join</span>
            <span className="hidden sm:inline">Create account</span>
            <ArrowUpRight className="ml-1 hidden sm:inline" size={15} />
          </Link>
        </nav>
      </header>

      <section className="grid flex-1 items-center gap-16 py-20 lg:grid-cols-[1.05fr_0.95fr] lg:py-28">
        <div className="max-w-2xl">
          <div className="mb-7 inline-flex max-w-full items-center gap-2 rounded-full border border-violet-300/20 bg-violet-300/[0.07] px-3 py-2 text-[11px] font-medium text-violet-100 sm:px-3.5 sm:text-xs">
            <span className="size-1.5 rounded-full bg-emerald-300" />
            <span className="sm:hidden">Free Mode default</span>
            <span className="hidden sm:inline">Free Mode is on by default</span>
          </div>
          <h1 className="text-[clamp(1.5rem,9vw,3rem)] font-semibold leading-[1.04] tracking-[-0.055em] sm:text-6xl lg:text-[76px]">
            Your face.
            <br />
            <span className="bg-gradient-to-r from-[#c7bdff] via-[#a994ff] to-[#84d9e8] bg-clip-text text-transparent">
              Your creative
            </span>
            <br />
            workspace.
          </h1>
          <p className="mt-7 max-w-xl text-base leading-7 text-slate-400 sm:text-lg sm:leading-8">
            FaceWeb brings face-centric creative tools and open AI workflows into
            one calm, local-first studio. Start with the essentials, and
            grow into more when you need it.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link
              href="/sign-up"
              className="rounded-xl bg-[#a99aff] px-3 py-3.5 text-xs font-semibold text-[#171426] shadow-[0_8px_35px_rgba(123,99,240,.25)] transition hover:bg-[#c4b8ff] sm:px-5 sm:text-sm"
            >
              Enter the studio <ArrowUpRight className="ml-2 inline" size={16} />
            </Link>
            <Link
              href="/sign-in"
              className="rounded-xl border border-white/10 px-3 py-3.5 text-xs font-medium text-slate-200 transition hover:border-white/20 hover:bg-white/[0.04] sm:px-5 sm:text-sm"
            >
              Sign in instead
            </Link>
          </div>
          <div className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-xs text-slate-400">
            <span className="inline-flex max-w-full min-w-0 items-center gap-2">
              <Check size={14} className="text-emerald-300" /> No payment provider
              is connected
            </span>
            <span className="inline-flex max-w-full min-w-0 items-center gap-2">
              <Check size={14} className="text-emerald-300" /> Open-source model
              architecture
            </span>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[560px] overflow-x-clip">
          <div className="absolute -inset-8 rounded-[40px] bg-violet-500/10 blur-3xl" />
          <div className="relative overflow-hidden rounded-[26px] border border-white/10 bg-[#111522]/90 p-3 shadow-2xl shadow-black/40">
            <div className="flex items-center gap-2 border-b border-white/[0.07] px-3 pb-3 pt-1">
              <span className="size-2 rounded-full bg-[#ff7878]" />
              <span className="size-2 rounded-full bg-[#f7c96a]" />
              <span className="size-2 rounded-full bg-[#78d3a8]" />
              <span className="ml-3 text-[11px] text-slate-500">faceweb.studio</span>
            </div>
            <div className="grid min-h-[370px] grid-cols-1 gap-3 p-3 sm:grid-cols-[116px_minmax(0,1fr)]">
              <aside className="hidden rounded-2xl border border-white/[0.06] bg-[#0b0e18] p-3 sm:block">
                <div className="mb-6 flex items-center gap-2">
                  <span className="size-6 rounded-lg bg-violet-400/20" />
                  <span className="h-2 w-12 rounded bg-white/15" />
                </div>
                {[1, 2, 3, 4].map((item) => (
                  <div
                    key={item}
                    className={`mb-2 flex items-center gap-2 rounded-lg px-2 py-2 ${item === 1 ? "bg-violet-400/15" : ""}`}
                  >
                    <span className="size-3 rounded bg-white/10" />
                    <span className="h-1.5 w-12 rounded bg-white/10" />
                  </div>
                ))}
                <div className="mt-14 rounded-lg border border-white/[0.06] p-2">
                  <div className="h-1.5 w-14 rounded bg-emerald-300/50" />
                  <div className="mt-2 h-1 w-16 rounded bg-white/10" />
                </div>
              </aside>
              <div className="space-y-3">
                <div className="flex items-center justify-between px-1 py-1">
                  <div>
                    <p className="text-sm font-medium">Your studio</p>
                    <p className="mt-1 text-[10px] text-slate-500">
                      A space to make something yours
                    </p>
                  </div>
                  <span className="size-7 rounded-full bg-gradient-to-br from-violet-300 to-cyan-300" />
                </div>
                <div className="relative flex h-[168px] items-center justify-center overflow-hidden rounded-2xl border border-violet-300/10 bg-[radial-gradient(ellipse_at_55%_20%,rgba(124,105,234,.26),transparent_58%),linear-gradient(140deg,#171b2d,#101522)]">
                  <div className="absolute bottom-0 left-0 right-0 h-20 bg-gradient-to-t from-[#090b12]/50 to-transparent" />
                  <div className="grid size-24 place-items-center rounded-full border border-violet-100/20 bg-violet-200/[0.07] text-violet-100 shadow-[0_0_70px_rgba(145,125,255,.2)]">
                    <CirclePlay size={35} strokeWidth={1.2} />
                  </div>
                  <span className="absolute bottom-3 left-4 text-[10px] text-slate-400">
                    Local model ready when you are
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3">
                    <AudioLines size={17} className="text-violet-200" />
                    <div className="mt-5 h-1.5 w-16 rounded bg-white/20" />
                    <div className="mt-2 h-1 w-24 rounded bg-white/[0.08]" />
                  </div>
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3">
                    <Sparkles size={17} className="text-cyan-200" />
                    <div className="mt-5 h-1.5 w-14 rounded bg-white/20" />
                    <div className="mt-2 h-1 w-20 rounded bg-white/[0.08]" />
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="absolute -right-4 -top-5 hidden items-center gap-2 rounded-xl border border-white/10 bg-[#171b29]/90 px-3 py-2.5 text-[11px] text-slate-300 shadow-xl sm:flex">
            <span className="size-1.5 rounded-full bg-emerald-300" />
            Designed for local inference
          </div>
        </div>
      </section>

      <section className="grid gap-4 border-t border-[var(--line)] py-10 md:grid-cols-3">
        {highlights.map(({ icon: Icon, title, description }) => (
          <article
            key={title}
            className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-5"
          >
            <div className="mb-4 grid size-9 place-items-center rounded-xl bg-violet-300/10 text-violet-200">
              <Icon size={18} />
            </div>
            <h2 className="text-sm font-semibold">{title}</h2>
            <p className="mt-2 max-w-xs text-xs leading-5 text-slate-400">
              {description}
            </p>
          </article>
        ))}
      </section>

      <footer className="flex flex-col justify-between gap-3 border-t border-[var(--line)] py-6 text-[11px] text-slate-500 sm:flex-row">
        <span>FaceWeb · Phase 1 foundation</span>
        <span className="inline-flex items-center gap-1">
          <CirclePlay size={12} /> No model or payment service is active by default
        </span>
      </footer>
    </main>
  );
}
