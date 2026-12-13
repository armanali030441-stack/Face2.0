"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";

type ErrorResponse = {
  error?: { message?: string };
};

export function SignUpForm() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setPending(true);
    const formData = new FormData(event.currentTarget);
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: formData.get("name"),
          email: formData.get("email"),
          password: formData.get("password"),
        }),
      });
      const body = (await response.json()) as ErrorResponse;
      if (!response.ok) {
        setError(body.error?.message ?? "Account creation failed.");
        return;
      }

      const result = await signIn("credentials", {
        email: formData.get("email"),
        password: formData.get("password"),
        redirect: false,
      });
      if (result?.error) {
        router.replace("/sign-in");
        return;
      }
      router.replace("/dashboard");
      router.refresh();
    } catch {
      setError("Account creation is temporarily unavailable. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={submit}>
      <label className="block text-sm text-slate-300">
        Name
        <input
          name="name"
          autoComplete="name"
          required
          minLength={2}
          maxLength={80}
          className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b0e18] px-4 py-3 text-sm text-white outline-none transition focus:border-violet-300/60"
        />
      </label>
      <label className="block text-sm text-slate-300">
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b0e18] px-4 py-3 text-sm text-white outline-none transition focus:border-violet-300/60"
        />
      </label>
      <label className="block text-sm text-slate-300">
        Password
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={128}
          className="mt-2 w-full rounded-xl border border-white/10 bg-[#0b0e18] px-4 py-3 text-sm text-white outline-none transition focus:border-violet-300/60"
        />
        <span className="mt-1 block text-xs text-slate-500">
          Use 12+ characters with uppercase, lowercase, a number, and a symbol.
        </span>
      </label>
      {error && (
        <p role="alert" className="rounded-lg border border-rose-300/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-xl bg-[#a99aff] px-4 py-3 text-sm font-semibold text-[#171426] transition hover:bg-[#c4b8ff] disabled:cursor-wait disabled:opacity-60"
      >
        {pending ? "Creating account..." : "Create free account"}
      </button>
    </form>
  );
}
