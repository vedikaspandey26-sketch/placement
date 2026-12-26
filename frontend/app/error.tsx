"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useToast } from "@/components/ToastProvider";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { notify } = useToast();

  useEffect(() => {
    notify("error", error.message || "The page could not be loaded.");
  }, [error, notify]);

  return (
    <main className="section-container py-16">
      <section className="surface-card mx-auto max-w-xl p-8 text-center">
        <AlertTriangle size={24} className="mx-auto text-accent-danger" />
        <h1 className="mt-4 text-2xl font-semibold text-text-primary">We hit a snag</h1>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          Your data is safe. Retry the page or return to your dashboard.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={reset} className="btn-primary">
            <RefreshCw size={15} />
            Try again
          </button>
          <Link href="/dashboard" className="btn-secondary">
            Dashboard
          </Link>
        </div>
      </section>
    </main>
  );
}
