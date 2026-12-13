import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { SignInForm } from "@/app/sign-in/sign-in-form";

export default async function SignInPage() {
  const session = await auth();
  if (session?.user?.id) redirect("/dashboard");

  return (
    <main className="grid min-h-screen place-items-center px-5 py-12">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-[#111522]/90 p-7 shadow-2xl shadow-black/30 sm:p-9">
        <Link href="/" className="text-sm font-semibold tracking-tight">
          FaceWeb
        </Link>
        <p className="mt-8 text-xs font-medium uppercase tracking-[0.18em] text-violet-200">
          Welcome back
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Sign in</h1>
        <p className="mb-7 mt-2 text-sm leading-6 text-slate-400">
          Continue to your FaceWeb studio.
        </p>
        <SignInForm />
        <p className="mt-6 text-center text-sm text-slate-400">
          New to FaceWeb?{" "}
          <Link href="/sign-up" className="text-violet-200 hover:text-white">
            Create an account
          </Link>
        </p>
      </section>
    </main>
  );
}
