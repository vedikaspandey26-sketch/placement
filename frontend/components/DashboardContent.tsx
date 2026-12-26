"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock3,
  FilePlus2,
  Layers3,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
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
import { API_BASE, api } from "@/lib/api";
import { easeOutProfessional, staggerContainer, staggerItem } from "@/lib/motion";
import SkillRadar, { type SkillRadarDatum } from "@/components/SkillRadar";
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

const SEVERITY_META: Record<Severity, { label: string; color: string; border: string }> = {
  critical: {
    label: "Critical",
    color: "var(--accent-danger)",
    border: "rgba(216, 121, 121, 0.35)",
  },
  moderate: {
    label: "Moderate",
    color: "var(--accent-warning)",
    border: "rgba(213, 173, 98, 0.35)",
  },
  strong: {
    label: "Strong",
    color: "var(--accent-success)",
    border: "rgba(100, 181, 138, 0.35)",
  },
};

function SeverityBadge({ severity }: { severity: Severity }) {
  const meta = SEVERITY_META[severity];
  return (
    <span
      className="badge"
      style={{ color: meta.color, borderColor: meta.border, backgroundColor: "var(--bg-secondary)" }}
    >
      {meta.label}
    </span>
  );
}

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

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const identity = await api.get<Me>("/api/auth/me");
      setMe(identity);
      const [gapData, companyList, reportData] = await Promise.all([
        api.get<GapResponse>(`/api/gap/${identity.id}`),
        api.get<CompanyOut[]>("/api/companies"),
        api.get<ReportOut>(`/api/report/${identity.id}`),
      ]);
      setGap(gapData);
      setCompanies(companyList);
      setReport(reportData);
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

  const radarData: SkillRadarDatum[] = (gap?.gaps || []).map((g) => ({
    skill: g.skill,
    proficiency: g.proficiency,
    severity: g.severity,
    reason: g.reason,
  }));
  const criticalCount = gap?.gaps.filter((g) => g.severity === "critical").length ?? 0;
  const moderateCount = gap?.gaps.filter((g) => g.severity === "moderate").length ?? 0;
  const strongCount = gap?.gaps.filter((g) => g.severity === "strong").length ?? 0;
  const priorityGaps = (gap?.gaps || []).slice(0, 4);

  return (
    <main className="section-container py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-accent-secondary">Dashboard</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-text-primary">
            {me?.name ? `${me.name.split(" ")[0]}'s placement readiness` : "Your placement readiness"}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
            {gap?.companies?.length
              ? `Computed against ${gap.companies.join(", ")} using your resume, self-assessment, and coding activity.`
              : "Your personalized skill gaps and readiness radar, grounded in real company requirements."}
          </p>
        </div>
        {gap?.gaps.length ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <Link href="/plan" className="btn-primary">
              My 7-day plan
              <ArrowRight size={15} />
            </Link>
            <button
              type="button"
              onClick={() => void recompute()}
              disabled={recomputing || selectedIds.length === 0}
              className="btn-secondary disabled:opacity-60"
            >
              <RefreshCw size={15} className={recomputing ? "animate-spin" : ""} />
              {recomputing ? "Analyzing…" : "Recompute analysis"}
            </button>
          </div>
        ) : null}
      </div>

      {error ? (
        <div
          className="mb-6 flex items-center gap-3 rounded-card border px-4 py-3 text-sm text-accent-danger"
          style={{ borderColor: "rgba(216, 121, 121, 0.4)", backgroundColor: "var(--bg-elevated)" }}
        >
          <AlertTriangle size={16} />
          <span>{error}</span>
          {!me ? <Link href="/onboarding" className="ml-auto underline">Complete onboarding</Link> : null}
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-6" aria-label="Loading dashboard">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="surface-card p-5">
                <div className="skeleton h-4 w-24" />
                <div className="skeleton mt-4 h-8 w-20" />
                <div className="skeleton mt-3 h-3 w-32" />
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="surface-card h-[420px] p-6"><div className="skeleton h-full w-full" /></div>
            <div className="surface-card h-[420px] p-6"><div className="skeleton h-full w-full" /></div>
          </div>
        </div>
      ) : !gap?.gaps.length ? (
        <div className="surface-card flex flex-col items-start gap-5 p-8 sm:p-10">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-[12px] border border-border-strong bg-bg-secondary text-accent-secondary">
            <Target size={22} />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-text-primary">No skill analysis yet</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-text-secondary">
              Add your resume, self-assessment, and target companies during onboarding to generate a real
              AI-driven skill gap report against the company knowledge base.
            </p>
          </div>
          <Link href="/onboarding" className="btn-primary">
            Start onboarding
            <ArrowRight size={15} />
          </Link>
        </div>
      ) : (
        <>
          <motion.div
            variants={staggerContainer}
            initial={reduceMotion ? false : "hidden"}
            animate="visible"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <motion.div variants={staggerItem}>
              <StatCard
                label="Overall readiness"
                value={`${gap.overall_readiness}%`}
                hint={`Average across ${gap.gaps.length} skill areas`}
                icon={Target}
              />
            </motion.div>
            <motion.div variants={staggerItem}>
              <StatCard
                label="Critical gaps"
                value={criticalCount}
                hint="Prioritize these first"
                icon={AlertTriangle}
              />
            </motion.div>
            <motion.div variants={staggerItem}>
              <StatCard
                label="Moderate gaps"
                value={moderateCount}
                hint="Build consistency here"
                icon={TrendingUp}
              />
            </motion.div>
            <motion.div variants={staggerItem}>
              <StatCard
                label="Strong areas"
                value={strongCount}
                hint="Maintain your edge"
                icon={ShieldCheck}
              />
            </motion.div>
          </motion.div>

          <div className="mt-6 grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
            <SkillRadar data={radarData} readiness={gap.overall_readiness} />

            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.1, ease: easeOutProfessional }}
              className="surface-card flex flex-col p-5 sm:p-6"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-text-primary">AI gap explanation</h2>
                  <p className="mt-1 text-sm text-text-secondary">Where you stand and what to fix first.</p>
                </div>
                <span className="badge border-border-subtle bg-bg-secondary text-text-muted">
                  {gap.method === "gemini" ? "Gemini" : "Local estimate"}
                </span>
              </div>
              <p className="mt-5 text-sm leading-7 text-text-secondary">{gap.summary}</p>
              {gap.companies.length ? (
                <div className="mt-auto pt-5">
                  <p className="text-xs font-medium uppercase tracking-wider text-text-muted">Target companies</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {gap.companies.map((name) => (
                      <span key={name} className="badge border-border-strong bg-bg-secondary text-text-primary">
                        {name}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </motion.div>
          </div>

          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.16, ease: easeOutProfessional }}
            className="surface-card mt-6 p-5 sm:p-6"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-text-primary">Top priorities</h2>
                <p className="mt-1 text-sm text-text-secondary">
                  Severity follows your current proficiency against each company bar.
                </p>
              </div>
              <span className="badge border-border-subtle bg-bg-secondary text-text-muted">
                Hover radar points for details
              </span>
            </div>
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {priorityGaps.map((item) => {
                const meta = SEVERITY_META[item.severity];
                return (
                  <div
                    key={item.skill}
                    className="rounded-[12px] border border-border-subtle bg-bg-secondary/40 p-4"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-medium text-text-primary">{item.skill}</p>
                      <SeverityBadge severity={item.severity} />
                    </div>
                    <div className="mt-3 flex items-center gap-3">
                      <div
                        className="h-1.5 flex-1 overflow-hidden rounded-pill"
                        style={{ backgroundColor: "var(--bg-surface)" }}
                      >
                        <motion.div
                          initial={reduceMotion ? false : { width: 0 }}
                          animate={{ width: `${item.proficiency}%` }}
                          transition={{ duration: 0.7, ease: easeOutProfessional }}
                          className="h-full rounded-pill"
                          style={{ backgroundColor: meta.color }}
                        />
                      </div>
                      <span className="font-mono text-xs text-text-primary">{item.proficiency}%</span>
                    </div>
                    <p className="mt-3 text-sm leading-6 text-text-secondary">{item.reason}</p>
                  </div>
                );
              })}
            </div>
          </motion.div>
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
                    <div className="mt-3 h-[180px] w-full">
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
  );
}
