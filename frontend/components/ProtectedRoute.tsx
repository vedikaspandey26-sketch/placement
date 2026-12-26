"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ApiError, clearToken, getToken, api } from "@/lib/api";
import { useToast } from "@/components/ToastProvider";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { notify } = useToast();
  const [authorized, setAuthorized] = useState(false);
  const [retry, setRetry] = useState(0);
  const [sessionError, setSessionError] = useState(false);

  useEffect(() => {
    let active = true;
    if (!getToken()) {
      router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
      return () => {
        active = false;
      };
    }

    api
      .get("/api/auth/me")
      .then(() => {
        if (active) setAuthorized(true);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          clearToken();
          router.replace(`/login?next=${encodeURIComponent(pathname || "/dashboard")}`);
        } else {
          setSessionError(true);
          notify("error", error instanceof Error ? error.message : "Could not verify your session.");
        }
      });

    return () => {
      active = false;
    };
  }, [notify, pathname, retry, router]);

  if (!authorized && sessionError) {
    return (
      <main className="section-container py-10">
        <div className="surface-card mx-auto max-w-2xl p-7">
          <h1 className="text-lg font-semibold text-text-primary">Unable to verify your session</h1>
          <p className="mt-2 text-sm leading-6 text-text-secondary">
            Check your connection and try again. Your sign-in will be preserved.
          </p>
          <button
            type="button"
            onClick={() => {
              setSessionError(false);
              setRetry((value) => value + 1);
            }}
            className="btn-primary mt-5"
          >
            Retry
          </button>
        </div>
      </main>
    );
  }

  if (!authorized) {
    return (
      <main className="section-container py-10" aria-label="Checking your session">
        <div className="surface-card mx-auto max-w-3xl space-y-4 p-6">
          <div className="skeleton h-6 w-48" />
          <div className="skeleton h-36 w-full" />
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
