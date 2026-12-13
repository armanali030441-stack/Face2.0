import Link from "next/link";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { SignUpForm } from "@/app/sign-up/sign-up-form";

export default async function SignUpPage() {
  const session = await auth();
  if (session?.user?.id) redirect("/dashboard");

  return (
    <main className="grid min-h-screen place-items-center px-5 py-12">
      <section className="w-full max-w-md rounded-3xl border border-white/10 bg-[#111522]/90 p-7 shadow-2xl shadow-black/30 sm:p-9">
        <Link href="/" className="text-sm font-semibold tracking-tight">
          FaceWeb
        </Link>
        <p className="mt-8 text-xs font-medium uppercase tracking-[0.18em] text-violet-200">
          Your studio starts here
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Create your account</h1>
        <p className="mb-7 mt-2 text-sm leading-6 text-slate-400">
          Free Mode is enabled. No payment method is needed.
        </p>
        <SignUpForm />
        <p className="mt-6 text-center text-sm text-slate-400">
          Already registered?{" "}
          <Link href="/sign-in" className="text-violet-200 hover:text-white">
            Sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
