import Link from "next/link";
import { ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <main className="section-container py-16">
      <section className="surface-card mx-auto max-w-xl p-8 text-center">
        <p className="font-mono text-sm text-accent-secondary">404</p>
        <h1 className="mt-3 text-2xl font-semibold text-text-primary">Page not found</h1>
        <p className="mt-2 text-sm leading-6 text-text-secondary">
          That PlaceMentor page does not exist or may have moved.
        </p>
        <Link href="/" className="btn-primary mt-6">
          <ArrowLeft size={15} />
          Back home
        </Link>
      </section>
    </main>
  );
}
