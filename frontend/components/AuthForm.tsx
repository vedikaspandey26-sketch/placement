"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, LockKeyhole, Mail, UserRound } from "lucide-react";
import { api, setToken } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";

type AuthFormProps = { mode: "login" | "signup" };
type TokenResponse = { access_token: string };

function safeNextPath(): string | null {
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next?.startsWith("/") || next.startsWith("//")) return null;
  const destination = new URL(next, window.location.origin);
  return destination.origin === window.location.origin
    ? `${destination.pathname}${destination.search}${destination.hash}`
    : null;
}

export default function AuthForm({ mode }: AuthFormProps) {
  const isSignup = mode === "signup";
  const router = useRouter();
  const { notify } = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    try {
      const token = await api.post<TokenResponse>(
        isSignup ? "/api/auth/signup" : "/api/auth/login",
        isSignup ? { name: name.trim(), email: email.trim(), password } : { email: email.trim(), password }
      );
      setToken(token.access_token);
      notify("success", isSignup ? "Your account is ready." : "You’re signed in.");
      router.replace(safeNextPath() || (isSignup ? "/onboarding" : "/dashboard"));
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not authenticate. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="section-container flex min-h-[calc(100vh-4rem)] items-center justify-center py-10">
      <section className="surface-card w-full max-w-md p-6 sm:p-8">
        <div className="mb-7">
          <p className="text-sm font-medium text-accent-secondary">PlaceMentor account</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-text-primary">
            {isSignup ? "Create your account" : "Welcome back"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            {isSignup
              ? "Save your profile and build a preparation plan for your goals."
              : "Sign in to continue your placement preparation."}
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          {isSignup ? (
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-text-secondary">Name</span>
              <span className="relative block">
                <UserRound size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
                <input
                  autoComplete="name"
                  required
                  maxLength={255}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className="input-field pl-9"
                  placeholder="Your name"
                />
              </span>
            </label>
          ) : null}

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-text-secondary">Email</span>
            <span className="relative block">
              <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                type="email"
                autoComplete="email"
                required
                maxLength={255}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="input-field pl-9"
                placeholder="you@example.com"
              />
            </span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-text-secondary">Password</span>
            <span className="relative block">
              <LockKeyhole size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
              <input
                type="password"
                autoComplete={isSignup ? "new-password" : "current-password"}
                required
                minLength={isSignup ? 8 : 1}
                maxLength={72}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="input-field pl-9"
                placeholder={isSignup ? "At least 8 characters" : "Your password"}
              />
            </span>
            {isSignup ? (
              <span className="mt-1.5 block text-xs text-text-muted">Use 8–72 characters.</span>
            ) : null}
          </label>

          <button type="submit" disabled={submitting} className="btn-primary mt-2 w-full disabled:opacity-60">
            {submitting ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
            {submitting ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-text-secondary">
          {isSignup ? "Already have an account?" : "New to PlaceMentor?"}{" "}
          <Link
            href={isSignup ? "/login" : "/signup"}
            className="font-medium text-accent-light transition-colors hover:text-text-primary"
          >
            {isSignup ? "Sign in" : "Create an account"}
          </Link>
        </p>
        <p className="mt-3 text-center text-xs text-text-muted">
          <Link href="/onboarding" className="underline underline-offset-4 hover:text-text-secondary">
            Explore onboarding as a guest
          </Link>
        </p>
      </section>
    </main>
  );
}
