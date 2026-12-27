"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FilePlus2,
  Globe2,
  GraduationCap,
  LayoutDashboard,
  Layers3,
  Mail,
  Menu,
  Mic,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  UserRound,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { API_BASE, ApiError, api } from "@/lib/api";
import { easeOutProfessional } from "@/lib/motion";
import StatCard from "@/components/StatCard";
import { useToast } from "@/components/ToastProvider";

type Severity = "critical" | "moderate" | "strong";
type GapItem = {
  skill: string;
  proficiency: number;
  severity: Severity;
  reason: string;
};
type GapResponse = {
  user_id: number;
  gaps: GapItem[];
  overall_readiness: number;
  summary: string;
  companies: string[];
  method: string;
};
type CompanyOut = {
  id: number;
  name: string;
  role: string;
  description: string;
  is_custom: boolean;
  chunks_stored: number;
};
type Me = { id: number; name?: string; email?: string };
type PlanTaskSnapshot = {
  id: number;
  day: number;
  title: string;
  est_minutes: number;
  is_done: boolean;
};
type PlanSnapshot = {
  id: number;
  week_start: string;
  status: string;
  tasks: PlanTaskSnapshot[];
  tasks_completed: number;
  tasks_total: number;
};
type InterviewTrendPoint = {
  id: number;
  type: string;
  avg_score: number;
  completed_at?: string | null;
};
type ReportOut = {
  id: number;
  user_id: number;
  week_start: string;
  completion_pct: number;
  tasks_completed: number;
  tasks_total: number;
  skills_improved: string[];
  remaining_gaps: string[];
  interview_trend: InterviewTrendPoint[];
  narrative: string;
};
type EmailPreview = {
  to: string;
  subject: string;
  body: string;
  gmail_configured: boolean;
  mode: string;
};

const SEVERITY_META: Record<Severity, { label: string; color: string }> = {
  critical: {
    label: "High gap",
    color: "var(--accent-danger)",
  },
  moderate: {
    label: "Moderate",
    color: "var(--accent-warning)",
  },
  strong: {
    label: "On track",
    color: "var(--accent-success)",
  },
};

export default function DashboardContent() {
  const reduceMotion = useReducedMotion();
  const { notify } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [gap, setGap] = useState<GapResponse | null>(null);
  const [companies, setCompanies] = useState<CompanyOut[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [recomputing, setRecomputing] = useState(false);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customRole, setCustomRole] = useState("Software Engineer");
  const [customDescription, setCustomDescription] = useState("");
  const [customSaving, setCustomSaving] = useState(false);
  const [customMessage, setCustomMessage] = useState<string | null>(null);
  const [report, setReport] = useState<ReportOut | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [emailPreview, setEmailPreview] = useState<EmailPreview | null>(null);
  const [roadmap, setRoadmap] = useState<PlanSnapshot | null>(null);
  const [skillFilter, setSkillFilter] = useState<"all" | "focus">("all");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const identity = await api.get<Me>("/api/auth/me");
      setMe(identity);
      const [gapData, companyList, reportData, planData] = await Promise.all([
        api.get<GapResponse>(`/api/gap/${identity.id}`),
        api.get<CompanyOut[]>("/api/companies"),
        api.get<ReportOut>(`/api/report/${identity.id}`).catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }),
        api.get<PlanSnapshot>(`/api/plan/${identity.id}`).catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        }),
      ]);
      setGap(gapData);
      setCompanies(companyList);
      setReport(reportData);
      setRoadmap(planData);
      const byName = new Map(companyList.map((c) => [c.name.toLowerCase(), c.id]));
      const matched = gapData.companies
        .map((name) => byName.get(name.toLowerCase()))
        .filter((id): id is number => id !== undefined);
      setSelectedIds(matched.length ? matched : companyList.slice(0, 3).map((c) => c.id));
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load your dashboard.";
      setError(message);
      notify("error", message);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const recompute = async (ids: number[] = selectedIds) => {
    if (!me) return;
    setRecomputing(true);
    setError(null);
    try {
      const updated = await api.post<GapResponse>("/api/gap/compute", {
        user_id: me.id,
        company_ids: ids,
      });
      setGap(updated);
      notify("success", "Your skill-gap analysis is up to date.");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not recompute your gap analysis.";
      setError(message);
      notify("error", message);
    } finally {
      setRecomputing(false);
    }
  };

  const toggleCompany = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const refreshReport = async () => {
    if (!me) return;
    setReportLoading(true);
    try {
      const fresh = await api.post<ReportOut>(`/api/report/weekly/${me.id}`);
      setReport(fresh);
      notify("success", "Your weekly report is ready.");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not generate weekly report.";
      setError(message);
      notify("error", message);
    } finally {
      setReportLoading(false);
    }
  };

  const openEmailPreview = async () => {
    if (!me) return;
    try {
      const preview = await api.post<EmailPreview>(`/api/report/${me.id}/email-preview`);
      setEmailPreview((prev) => (prev ? null : preview));
      notify("success", "Weekly email digest preview is ready.");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not load email preview.";
      setError(message);
      notify("error", message);
    }
  };

  const submitCustom = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!customName.trim() || !customDescription.trim()) {
      setCustomMessage("Enter both a company name and a job description.");
      notify("error", "Enter both a company name and a job description.");
      return;
    }
    setCustomSaving(true);
    setCustomMessage(null);
    try {
      const created = await api.post<CompanyOut>("/api/company/add-custom", {
        name: customName.trim(),
        role: customRole.trim() || "Software Engineer",
        description: customDescription.trim(),
      });
      const refreshed = await api.get<CompanyOut[]>("/api/companies");
      setCompanies(refreshed);
      setSelectedIds((prev) => [...prev, created.id]);
      setCustomName("");
      setCustomDescription("");
      setCustomMessage(
        `${created.name} stored (${created.chunks_stored} embedded chunks). It is now selected for gap analysis — click "Recompute analysis" to update your radar.`,
      );
      notify("success", `${created.name} was added to your company requirements.`);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not store the custom job description.";
      setCustomMessage(message);
      notify("error", message);
    } finally {
      setCustomSaving(false);
    }
  };

  const criticalCount = gap?.gaps.filter((g) => g.severity === "critical").length ?? 0;
  const focusGaps = (gap?.gaps || []).filter((item) => item.severity !== "strong");
  const visibleGaps = skillFilter === "focus" ? focusGaps : gap?.gaps || [];
  const nextTaskDay = roadmap?.tasks.find((task) => !task.is_done)?.day;
  const roadmapDays = Array.from({ length: 7 }, (_, index) => {
    const day = index + 1;
    const tasks = roadmap?.tasks.filter((task) => task.day === day) || [];
    return {
      day,
      tasks,
      complete: tasks.length > 0 && tasks.every((task) => task.is_done),
      minutes: tasks.reduce((total, task) => total + task.est_minutes, 0),
      title: tasks[0]?.title.split(":")[0] || "No task scheduled",
    };
  });
  const roadmapEnd = roadmap
    ? new Date(new Date(`${roadmap.week_start}T00:00:00`).getTime() + 6 * 24 * 60 * 60 * 1000)
    : null;
  const roadmapRange = roadmap
    ? `${new Date(`${roadmap.week_start}T00:00:00`).toLocaleDateString("en", { month: "short", day: "numeric" })} – ${roadmapEnd?.toLocaleDateString("en", { month: "short", day: "numeric" })}`
    : "Generate a plan to see your week";
  const profileInitials = me?.name
    ?.split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase() || "PM";

  return (
    <div className="min-h-screen bg-bg-base">
      <div className="flex min-h-screen">
        <aside className="hidden w-56 shrink-0 border-r border-border-subtle bg-bg-elevated lg:flex lg:flex-col">
          <Link href="/" className="flex h-16 items-center gap-2.5 border-b border-border-subtle px-5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-[11px] bg-accent-primary text-text-primary">
              <GraduationCap size={19} />
            </span>
            <span className="text-sm font-semibold tracking-tight text-text-primary">PlaceMentor</span>
          </Link>
          <div className="px-4 pt-7">
            <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">Workspace</p>
            <nav className="mt-3 space-y-1" aria-label="Workspace navigation">
              {[
                { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
                { href: "/plan", label: "My Plan", icon: CalendarDays },
                { href: "/interview", label: "Mock Interview", icon: Mic },
                { href: "/chat", label: "AI Mentor", icon: Sparkles },
                { href: "/onboarding", label: "Profile", icon: UserRound },
              ].map(({ href, label, icon: Icon }) => {
                const active = href === "/dashboard";
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-accent-primary/40 bg-bg-surface text-accent-light"
                        : "border-transparent text-text-secondary hover:border-border-subtle hover:bg-bg-secondary hover:text-text-primary"
                    }`}
                  >
                    <Icon size={15} />
                    {label}
                    {active ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent-light" /> : null}
                  </Link>
                );
              })}
            </nav>
          </div>
          <div className="mt-auto p-4">
            <div className="rounded-xl border border-border-subtle bg-bg-secondary p-3">
              <ShieldCheck size={18} className="text-accent-success" />
              <p className="mt-2 text-xs font-semibold text-text-primary">You’re in control</p>
              <p className="mt-1 text-xs leading-5 text-text-muted">
                Your practice and progress stay in this session.
              </p>
            </div>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border-subtle bg-bg-base px-4 sm:px-6 lg:px-7">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen((open) => !open)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle text-text-secondary lg:hidden"
                aria-label={mobileNavOpen ? "Close navigation" : "Open navigation"}
                aria-expanded={mobileNavOpen}
              >
                {mobileNavOpen ? <X size={17} /> : <Menu size={17} />}
              </button>
              <p className="text-xs text-text-muted">Workspace <span className="px-1.5">›</span> <span className="text-text-primary">Dashboard</span></p>
            </div>
            <div className="flex items-center gap-2 sm:gap-3">
              <span className="hidden items-center gap-2 rounded-pill border border-border-subtle bg-bg-secondary px-3 py-2 text-[11px] text-text-secondary sm:inline-flex">
                <Target size={13} className="text-accent-secondary" />
                Target companies
                <span className="rounded-full bg-bg-surface px-1.5 py-0.5 font-mono text-text-primary">
                  {gap?.companies.length ?? 0}
                </span>
              </span>
              <span className="hidden items-center gap-1.5 rounded-pill border border-border-subtle bg-bg-secondary px-3 py-2 text-[11px] text-text-secondary md:inline-flex">
                <Globe2 size={13} />
                English
              </span>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border-strong bg-bg-surface text-[11px] font-semibold text-accent-light">
                {profileInitials}
              </span>
            </div>
          </header>

          {mobileNavOpen ? (
            <nav className="border-b border-border-subtle bg-bg-elevated p-3 lg:hidden" aria-label="Mobile workspace navigation">
              {[
                { href: "/dashboard", label: "Dashboard" },
                { href: "/plan", label: "My Plan" },
                { href: "/interview", label: "Mock Interview" },
                { href: "/chat", label: "AI Mentor" },
                { href: "/onboarding", label: "Profile" },
              ].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileNavOpen(false)}
                  className="block rounded-lg px-3 py-2.5 text-sm text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          ) : null}

          <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-7">
            {error ? (
              <div className="mb-5 flex items-center gap-3 rounded-xl border border-border-strong bg-bg-elevated px-4 py-3 text-sm text-accent-danger">
                <AlertTriangle size={16} />
                <span>{error}</span>
                {!me ? <Link href="/onboarding" className="ml-auto underline">Complete onboarding</Link> : null}
              </div>
            ) : null}

            {loading ? (
              <div className="space-y-5" aria-label="Loading dashboard">
                <div className="surface-card h-44 p-6"><div className="skeleton h-full w-full" /></div>
                <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
                  <div className="surface-card h-[420px] p-6"><div className="skeleton h-full w-full" /></div>
                  <div className="surface-card h-[420px] p-6"><div className="skeleton h-full w-full" /></div>
                </div>
              </div>
            ) : (
              <>
                <section className="relative overflow-hidden rounded-2xl border border-border-strong bg-bg-elevated p-6 sm:p-7 lg:p-8">
                  <div className="pointer-events-none absolute -right-10 -top-24 h-80 w-80 rounded-full border border-border-subtle opacity-70" />
                  <div className="pointer-events-none absolute -right-1 -top-16 h-64 w-64 rounded-full border border-border-subtle opacity-60" />
                  <div className="pointer-events-none absolute right-8 top-4 h-52 w-52 rounded-full border border-dashed border-border-subtle opacity-60" />
                  <div className="relative flex flex-col justify-between gap-8 sm:flex-row sm:items-center">
                    <div className="max-w-2xl">
                      <p className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-accent-light">
                        <span className="h-1.5 w-1.5 rounded-full bg-accent-light" />
                        Career prep / overview
                      </p>
                      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-text-primary sm:text-4xl">
                        Placement Readiness
                      </h1>
                      <p className="mt-2 text-sm text-text-secondary">
                        Know where you stand and what to practice next.
                      </p>
                      <div className="mt-5 flex flex-wrap gap-2">
                        <span className="inline-flex items-center gap-2 rounded-pill border border-border-strong bg-bg-secondary/70 px-3 py-2 text-[11px] text-text-secondary">
                          <TrendingUp size={13} className="text-accent-secondary" />
                          Skills assessed <strong className="font-mono text-text-primary">{gap?.gaps.length ?? 0}</strong>
                        </span>
                        <span className="inline-flex items-center gap-2 rounded-pill border border-border-strong bg-bg-secondary/70 px-3 py-2 text-[11px] text-text-secondary">
                          <Target size={13} className="text-accent-warning" />
                          Priority gaps <strong className="font-mono text-text-primary">{criticalCount}</strong>
                        </span>
                        <span className="inline-flex items-center gap-2 rounded-pill border border-border-strong bg-bg-secondary/70 px-3 py-2 text-[11px] text-text-secondary">
                          <CheckCircle2 size={13} className="text-accent-success" />
                          Tasks done <strong className="font-mono text-text-primary">{roadmap ? `${roadmap.tasks_completed}/${roadmap.tasks_total}` : "0/0"}</strong>
                        </span>
                      </div>
                    </div>
                    <div className="relative mx-auto flex h-40 w-40 shrink-0 items-center justify-center sm:mr-3 sm:h-44 sm:w-44">
                      <svg viewBox="0 0 120 120" className="absolute inset-0 h-full w-full -rotate-90" role="img" aria-label={`${gap?.overall_readiness ?? 0}% readiness`}>
                        <circle cx="60" cy="60" r="48" fill="none" stroke="var(--bg-surface)" strokeWidth="7" />
                        <circle
                          cx="60"
                          cy="60"
                          r="48"
                          fill="none"
                          stroke="var(--accent-secondary)"
                          strokeWidth="7"
                          strokeLinecap="round"
                          strokeDasharray={`${(Math.max(0, Math.min(100, gap?.overall_readiness ?? 0)) / 100) * 301.6} 301.6`}
                        />
                      </svg>
                      <div className="text-center">
                        <p className="font-mono text-4xl font-semibold tracking-tight text-text-primary">{gap?.overall_readiness ?? 0}%</p>
                        <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-text-muted">Ready</p>
                      </div>
                    </div>
                  </div>
                </section>

                <div className="mt-4 grid items-start gap-4 xl:grid-cols-[1.2fr_0.8fr]">
                  <section className="surface-card p-4 sm:p-5" aria-label="Skill gap overview">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border-subtle bg-bg-secondary text-accent-secondary">
                          <TrendingUp size={16} />
                        </span>
                        <div>
                          <h2 className="text-sm font-semibold text-text-primary">Skill Gap Overview</h2>
                          <p className="mt-1 text-xs text-text-muted">See where you’re strong and where to focus.</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void recompute()}
                        disabled={recomputing || selectedIds.length === 0}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle px-2.5 py-1.5 text-[10px] text-text-muted hover:text-text-primary disabled:opacity-50"
                      >
                        <RefreshCw size={12} className={recomputing ? "animate-spin" : ""} />
                        {recomputing ? "Updating" : "Refresh"}
                      </button>
                    </div>
                    <div className="mt-4 inline-flex rounded-pill border border-border-subtle bg-bg-base p-0.5">
                      {(["all", "focus"] as const).map((filter) => (
                        <button
                          key={filter}
                          type="button"
                          onClick={() => setSkillFilter(filter)}
                          className={`rounded-pill px-3 py-1.5 text-[10px] font-medium capitalize transition-colors ${
                            skillFilter === filter ? "bg-bg-surface text-text-primary" : "text-text-muted hover:text-text-secondary"
                          }`}
                        >
                          {filter === "all" ? "All skills" : "Focus areas"}
                        </button>
                      ))}
                    </div>
                    <div className="mt-3">
                      {visibleGaps.length ? visibleGaps.map((item) => {
                        const meta = SEVERITY_META[item.severity];
                        return (
                          <div key={item.skill} className="grid gap-2 border-b border-border-subtle py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(150px,0.65fr)_auto_auto] sm:items-center sm:gap-3">
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-text-primary" title={item.skill}>{item.skill}</p>
                              <p className="mt-1 truncate text-[10px] text-text-muted" title={item.reason}>{item.reason}</p>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-pill bg-bg-surface">
                              <motion.div
                                initial={reduceMotion ? false : { width: 0 }}
                                animate={{ width: `${Math.max(0, Math.min(100, item.proficiency))}%` }}
                                transition={{ duration: 0.6, ease: easeOutProfessional }}
                                className="h-full rounded-pill"
                                style={{ backgroundColor: meta.color }}
                              />
                            </div>
                            <span className="font-mono text-[11px] text-text-secondary">{item.proficiency}%</span>
                            <span className="inline-flex w-fit items-center gap-1.5 rounded-pill border border-border-subtle bg-bg-secondary px-2 py-1 text-[9px] font-medium" style={{ color: meta.color }}>
                              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
                              {meta.label}
                            </span>
                          </div>
                        );
                      }) : (
                        <div className="py-8 text-center">
                          <p className="text-sm font-medium text-text-primary">
                            {gap?.gaps.length ? "No focus areas — you’re on track." : "No skill analysis yet"}
                          </p>
                          <p className="mt-1 text-xs text-text-muted">
                            {gap?.gaps.length ? "Switch to all skills to see your full assessment." : "Complete onboarding to assess your skills against target roles."}
                          </p>
                          {!gap?.gaps.length ? <Link href="/onboarding" className="btn-primary mt-4">Start onboarding <ArrowRight size={14} /></Link> : null}
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="surface-card p-4 sm:p-5" aria-label="7-day roadmap">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border-subtle bg-bg-secondary text-accent-secondary">
                          <CalendarDays size={16} />
                        </span>
                        <div>
                          <h2 className="text-sm font-semibold text-text-primary">Your 7-Day Roadmap</h2>
                          <p className="mt-1 text-xs text-text-muted">{roadmapRange}</p>
                        </div>
                      </div>
                      {roadmap ? (
                        <span className="rounded-pill border border-border-subtle bg-bg-secondary px-2.5 py-1 text-[10px] font-semibold text-accent-success">
                          {roadmap.tasks_completed}/{roadmap.tasks_total} done
                        </span>
                      ) : null}
                    </div>
                    {roadmap ? (
                      <div className="mt-3">
                        {roadmapDays.map(({ day, tasks, complete, minutes, title }) => {
                          const isNext = day === nextTaskDay;
                          return (
                            <div key={day} className={`relative flex gap-3 border-l pb-3 pl-3 last:border-l-transparent last:pb-0 ${isNext ? "border-accent-secondary" : "border-border-subtle"}`}>
                              <span className={`absolute -left-[7px] top-1 inline-flex h-3.5 w-3.5 items-center justify-center rounded-full border-2 ${complete ? "border-accent-success bg-accent-success" : isNext ? "border-accent-secondary bg-bg-elevated" : "border-border-strong bg-bg-base"}`}>
                                {complete ? <CheckCircle2 size={9} className="text-bg-base" /> : null}
                              </span>
                              <div className={`min-w-0 flex-1 rounded-lg px-2 py-1.5 ${isNext ? "border border-accent-primary/40 bg-bg-secondary" : ""}`}>
                                <div className="flex items-center justify-between gap-2">
                                  <p className={`text-[9px] font-semibold uppercase tracking-wider ${isNext ? "text-accent-light" : "text-text-muted"}`}>
                                    Day {day}{isNext ? " · Up next" : ""}
                                  </p>
                                  {tasks.length ? <span className="shrink-0 text-[10px] text-text-muted">{minutes}m {complete ? <CheckCircle2 size={12} className="ml-1 inline text-accent-success" /> : null}</span> : null}
                                </div>
                                <p className="mt-0.5 truncate text-[11px] text-text-secondary" title={tasks.map((task) => task.title).join(" · ")}>
                                  {tasks.length ? title : "No task scheduled"}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-8 text-center">
                        <p className="text-sm text-text-secondary">No roadmap yet. Generate a plan from your skill gaps.</p>
                        <Link href="/plan" className="btn-primary mt-4">Open My Plan <ArrowRight size={14} /></Link>
                      </div>
                    )}
                    {roadmap ? <Link href="/plan" className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-accent-light hover:text-text-primary">View full plan <ArrowRight size={13} /></Link> : null}
                  </section>
                </div>

                <section className="surface-card mt-4 flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5" aria-label="AI mentor insight">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-secondary text-accent-secondary">
                    <Sparkles size={18} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-semibold text-text-primary">AI Mentor Insight</h2>
                      <span className="badge border-border-subtle bg-bg-secondary text-text-muted">{gap?.method === "gemini" ? "Gemini" : "Local estimate"}</span>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-text-secondary">
                      {gap?.summary || "Complete your profile to get a personalized practice recommendation."}
                    </p>
                  </div>
                  <Link href="/chat" className="btn-secondary shrink-0 !px-3.5 !py-2 text-xs">
                    Ask AI Mentor <ArrowRight size={13} />
                  </Link>
                </section>
              </>
            )}

      {/* Company knowledge base & custom JD */}
      <motion.section
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, delay: 0.22, ease: easeOutProfessional }}
        className="surface-card mt-6 p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-text-primary">Company requirements</h2>
            <p className="mt-1 text-sm text-text-secondary">
              Choose companies for your next analysis, or add a custom job description to the knowledge base.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCustomForm((v) => !v)}
            className="btn-secondary"
          >
            <FilePlus2 size={15} />
            {showCustomForm ? "Close form" : "Add custom JD"}
          </button>
        </div>

        {companies.length ? (
          <div className="mt-5 flex flex-wrap gap-2">
            {companies.map((company) => {
              const active = selectedIds.includes(company.id);
              return (
                <button
                  key={company.id}
                  type="button"
                  onClick={() => toggleCompany(company.id)}
                  className="badge transition-colors"
                  style={{
                    borderColor: active ? "var(--accent-secondary)" : "var(--border-strong)",
                    backgroundColor: active ? "var(--bg-surface)" : "var(--bg-secondary)",
                    color: active ? "var(--text-primary)" : "var(--text-muted)",
                  }}
                >
                  {active ? <CheckCircle2 size={12} /> : <Layers3 size={12} />}
                  {company.name}
                  {company.is_custom ? " · custom" : ""}
                  <span className="font-mono text-[10px] opacity-70">{company.chunks_stored}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        {showCustomForm ? (
          <form onSubmit={submitCustom} className="mt-5 grid gap-3 border-t border-border-subtle pt-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="custom-company" className="mb-1.5 block text-xs font-medium text-text-secondary">
                  Company name
                </label>
                <input
                  id="custom-company"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g. Stripe"
                  className="input-field"
                />
              </div>
              <div>
                <label htmlFor="custom-role" className="mb-1.5 block text-xs font-medium text-text-secondary">
                  Role
                </label>
                <input
                  id="custom-role"
                  value={customRole}
                  onChange={(e) => setCustomRole(e.target.value)}
                  placeholder="e.g. Backend Engineer"
                  className="input-field"
                />
              </div>
            </div>
            <div>
              <label htmlFor="custom-jd" className="mb-1.5 block text-xs font-medium text-text-secondary">
                Job description
              </label>
              <textarea
                id="custom-jd"
                value={customDescription}
                onChange={(e) => setCustomDescription(e.target.value)}
                placeholder="Paste the job description, required skills, and interview process…"
                rows={4}
                className="input-field"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={customSaving} className="btn-primary disabled:opacity-60">
                <Sparkles size={15} />
                {customSaving ? "Embedding…" : "Store & embed JD"}
              </button>
              {customMessage ? <p className="text-xs text-text-secondary">{customMessage}</p> : null}
            </div>
          </form>
        ) : null}

        {gap?.gaps.length && selectedIds.length ? (
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border-subtle pt-4 text-xs text-text-muted">
            <Clock3 size={13} />
            <span>
              {selectedIds.length} {selectedIds.length === 1 ? "company" : "companies"} selected for the next
              Gemini comparison.
            </span>
            <button
              type="button"
              onClick={() => void recompute()}
              disabled={recomputing}
              className="underline transition-colors hover:text-accent-secondary disabled:opacity-60"
            >
              Recompute now
            </button>
          </div>
        ) : null}
      </motion.section>

      {/* Weekly Report & Integrations */}
      {me ? (
        <section className="surface-card mt-6 p-5 sm:p-6" aria-label="Weekly progress report">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-text-primary">Weekly progress report</h2>
              <p className="mt-1 text-sm text-text-secondary">
                Aggregated plan completion, mock interview trend, and AI-generated weekly narrative.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void refreshReport()}
                disabled={reportLoading}
                className="btn-secondary !px-3.5 !py-2 text-xs disabled:opacity-60"
              >
                <RefreshCw size={14} className={reportLoading ? "animate-spin" : ""} />
                {reportLoading ? "Generating…" : "Refresh report"}
              </button>
              <a
                href={`${API_BASE}/api/report/${me.id}/calendar.ics`}
                className="btn-secondary !px-3.5 !py-2 text-xs"
              >
                <Calendar size={14} />
                Sync Calendar (.ics)
              </a>
              <button
                type="button"
                onClick={() => void openEmailPreview()}
                className="btn-secondary !px-3.5 !py-2 text-xs"
              >
                <Mail size={14} />
                {emailPreview ? "Hide digest" : "Email digest"}
              </button>
            </div>
          </div>

          {report ? (
            <div className="mt-5 space-y-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard
                  label="Weekly completion"
                  value={`${Math.round(report.completion_pct)}%`}
                  hint={`${report.tasks_completed} of ${report.tasks_total} tasks`}
                  icon={CheckCircle2}
                />
                <StatCard
                  label="Mock interviews"
                  value={report.interview_trend.length}
                  hint={
                    report.interview_trend.length
                      ? `Latest: ${report.interview_trend[report.interview_trend.length - 1].avg_score}/10`
                      : "Complete one in /interview"
                  }
                  icon={TrendingUp}
                />
                <StatCard
                  label="Skills improved"
                  value={report.skills_improved.length}
                  hint={`${report.remaining_gaps.length} focus areas left`}
                  icon={Sparkles}
                />
              </div>

              <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
                <div className="rounded-[12px] border border-border-subtle bg-bg-secondary/40 p-4">
                  <p className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    AI weekly narrative
                  </p>
                  <p className="mt-2.5 text-sm leading-7 text-text-secondary">{report.narrative}</p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                      <p className="text-xs font-medium text-accent-success">Skills improved</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {report.skills_improved.map((s) => (
                          <span key={s} className="badge border-border-subtle bg-bg-elevated text-text-secondary">
                            {s}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-accent-warning">Remaining gaps</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {report.remaining_gaps.map((s) => (
                          <span key={s} className="badge border-border-subtle bg-bg-elevated text-text-secondary">
                            {s}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="rounded-[12px] border border-border-subtle bg-bg-secondary/40 p-4">
                  <p className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Interview score trend
                  </p>
                  {report.interview_trend.length > 0 ? (
                    <div className="mt-3 h-[180px] w-full overflow-hidden">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={report.interview_trend.map((pt, i) => ({
                            name: `#${i + 1} ${pt.type.toUpperCase()}`,
                            score: pt.avg_score,
                          }))}
                        >
                          <CartesianGrid stroke="rgba(190, 211, 232, 0.1)" strokeDasharray="3 3" />
                          <XAxis dataKey="name" tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                          <YAxis domain={[0, 10]} tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
                          <Tooltip
                            contentStyle={{
                              backgroundColor: "var(--bg-elevated)",
                              border: "1px solid rgba(190, 211, 232, 0.24)",
                              borderRadius: "10px",
                              color: "var(--text-primary)",
                              fontSize: "12px",
                            }}
                          />
                          <Line
                            type="monotone"
                            dataKey="score"
                            stroke="var(--accent-secondary)"
                            strokeWidth={2.5}
                            dot={{ r: 4, fill: "var(--accent-light)" }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="mt-6 text-sm text-text-muted">
                      Complete a mock interview to plot your score trend here.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {emailPreview ? (
            <div className="mt-5 rounded-[12px] border border-border-strong bg-bg-secondary/50 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-text-primary">{emailPreview.subject}</p>
                <span className="badge border-border-subtle bg-bg-elevated text-text-muted">
                  {emailPreview.gmail_configured
                    ? "Gmail credentials set · preview only"
                    : "Digest preview (Gmail not configured)"}
                </span>
              </div>
              <pre className="mt-3 whitespace-pre-wrap font-sans leading-5 text-text-secondary">
                {emailPreview.body}
              </pre>
            </div>
          ) : null}
        </section>
      ) : null}
          </main>
        </div>
      </div>
    </div>
  );
}
