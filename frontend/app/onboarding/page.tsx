"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
  Upload,
  Github,
  Code2,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  FileText,
  AlertCircle,
  Loader2,
  Sparkles,
  Building2,
} from "lucide-react";
import { api, getToken, setToken } from "@/lib/api";
import { Toast, type ToastTone } from "@/components/Toast";

type ResumeExtract = {
  skills: string[];
  education: Record<string, unknown>[];
  projects: Record<string, unknown>[];
  experience: Record<string, unknown>[];
  raw_summary: string;
  extraction_method: string;
  warning: string;
};

type GitHubProfile = {
  username: string;
  public_repos: number;
  total_stars: number;
  commits_last_90_days: number;
  top_languages: string[];
  available: boolean;
  message: string;
};

type LeetCodeProfile = {
  handle: string;
  total_solved: number;
  easy_solved: number;
  medium_solved: number;
  hard_solved: number;
  available: boolean;
  message: string;
};

type CodeforcesProfile = {
  handle: string;
  rating: number | null;
  problems_solved: number;
  top_tags: string[];
  available: boolean;
  message: string;
};

type LiveState<T> = { data: T | null; loading: boolean; error: string };

const steps = [
  { id: 1, title: "Resume", description: "Upload & extract skills" },
  { id: 2, title: "Profiles", description: "Connect coding handles" },
  { id: 3, title: "Goals", description: "Targets & assessment" },
];

const TARGET_COMPANIES = [
  "Amazon",
  "Google",
  "Microsoft",
  "TCS",
  "Infosys",
  "Flipkart",
  "Adobe",
  "Uber",
  "Salesforce",
  "Goldman Sachs",
  "Atlassian",
  "Stripe",
  "PayPal",
  "Oracle",
  "IBM",
  "Samsung",
  "Intel",
  "Qualcomm",
  "Netflix",
  "Meta",
];
const HANDLE_PATTERN = /^[A-Za-z0-9_-]{1,39}$/;

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [userId, setUserId] = useState<number | null>(null);
  const [sessionError, setSessionError] = useState("");
  const [toast, setToast] = useState<{ tone: ToastTone; message: string } | null>(null);

  const [resumeFile, setResumeFile] = useState<string | null>(null);
  const [resume, setResume] = useState<ResumeExtract | null>(null);
  const [resumeLoading, setResumeLoading] = useState(false);

  const [handles, setHandles] = useState({ github: "", leetcode: "", codeforces: "" });
  const [github, setGithub] = useState<LiveState<GitHubProfile>>({ data: null, loading: false, error: "" });
  const [leetcode, setLeetcode] = useState<LiveState<LeetCodeProfile>>({ data: null, loading: false, error: "" });
  const [codeforces, setCodeforces] = useState<LiveState<CodeforcesProfile>>({ data: null, loading: false, error: "" });

  const [form, setForm] = useState({
    name: "",
    role: "Software Engineer",
    companies: ["Amazon", "Google", "Microsoft"] as string[],
  });
  const [skills, setSkills] = useState({
    dsa: 50,
    systemDesign: 35,
    csFundamentals: 55,
    communication: 60,
  });
  const [saving, setSaving] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((tone: ToastTone, message: string) => {
    setToast({ tone, message });
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!getToken()) {
          const session = await api.post<{ access_token: string }>("/api/auth/guest");
          setToken(session.access_token);
        }
        const me = await api.get<{ id: number; name: string }>("/api/auth/me");
        if (!active) return;
        setUserId(me.id);
        setForm((f) => ({ ...f, name: me.name === "Guest" ? "" : me.name }));
      } catch (e) {
        if (active) {
          setSessionError(e instanceof Error ? e.message : "Unable to connect to the backend");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const uploadResume = useCallback(
    async (file: File) => {
      if (!file.name.match(/\.(pdf|docx?|txt|md)$/i)) {
        notify("error", "Please upload a PDF, DOCX, or text resume.");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        notify("error", "Resume must be under 5MB.");
        return;
      }
      setResumeFile(file.name);
      setResume(null);
      setResumeLoading(true);
      const formData = new FormData();
      formData.append("file", file);
      try {
        const result = await api.upload<ResumeExtract>("/api/profile/upload-resume", formData);
        setResume(result);
        if (result.extraction_method === "gemini") {
          notify("success", `Extracted ${result.skills.length} skills with Gemini.`);
        } else {
          notify("error", result.warning || "Gemini unavailable; used basic extraction fallback.");
        }
      } catch (e) {
        notify("error", e instanceof Error ? e.message : "Resume upload failed");
      } finally {
        setResumeLoading(false);
      }
    },
    [notify]
  );

  // Debounced live profile validation (Phase 2 API wiring)
  useEffect(() => {
    const handle = handles.github.trim();
    if (!handle) {
      setGithub({ data: null, loading: false, error: "" });
      return;
    }
    if (!HANDLE_PATTERN.test(handle)) {
      setGithub({ data: null, loading: false, error: "Use letters, numbers, hyphens, or underscores." });
      return;
    }
    let active = true;
    setGithub((s) => ({ ...s, loading: true, error: "" }));
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<GitHubProfile>(`/api/profile/github/${encodeURIComponent(handle)}`);
        if (!active) return;
        setGithub({
          data,
          loading: false,
          error: data.available ? "" : data.message || "Could not load GitHub profile",
        });
      } catch (e) {
        if (active) setGithub({ data: null, loading: false, error: e instanceof Error ? e.message : "Lookup failed" });
      }
    }, 550);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [handles.github]);

  useEffect(() => {
    const handle = handles.leetcode.trim();
    if (!handle) {
      setLeetcode({ data: null, loading: false, error: "" });
      return;
    }
    if (!HANDLE_PATTERN.test(handle)) {
      setLeetcode({ data: null, loading: false, error: "Use letters, numbers, hyphens, or underscores." });
      return;
    }
    let active = true;
    setLeetcode((s) => ({ ...s, loading: true, error: "" }));
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<LeetCodeProfile>(`/api/profile/leetcode/${encodeURIComponent(handle)}`);
        if (!active) return;
        setLeetcode({
          data,
          loading: false,
          error: data.available ? "" : data.message || "Could not load LeetCode profile",
        });
      } catch (e) {
        if (active) setLeetcode({ data: null, loading: false, error: e instanceof Error ? e.message : "Lookup failed" });
      }
    }, 550);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [handles.leetcode]);

  useEffect(() => {
    const handle = handles.codeforces.trim();
    if (!handle) {
      setCodeforces({ data: null, loading: false, error: "" });
      return;
    }
    if (!HANDLE_PATTERN.test(handle)) {
      setCodeforces({ data: null, loading: false, error: "Use letters, numbers, hyphens, or underscores." });
      return;
    }
    let active = true;
    setCodeforces((s) => ({ ...s, loading: true, error: "" }));
    const timer = setTimeout(async () => {
      try {
        const data = await api.get<CodeforcesProfile>(`/api/profile/codeforces/${encodeURIComponent(handle)}`);
        if (!active) return;
        setCodeforces({
          data,
          loading: false,
          error: data.available ? "" : data.message || "Could not load Codeforces profile",
        });
      } catch (e) {
        if (active) setCodeforces({ data: null, loading: false, error: e instanceof Error ? e.message : "Lookup failed" });
      }
    }, 550);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [handles.codeforces]);

  const toggleCompany = (company: string) => {
    setForm((prev) => ({
      ...prev,
      companies: prev.companies.includes(company)
        ? prev.companies.filter((c) => c !== company)
        : prev.companies.length < 3
        ? [...prev.companies, company]
        : prev.companies,
    }));
  };

  const finishSetup = async () => {
    if (!userId) {
      notify("error", "Session is still initializing. Please try again.");
      return;
    }
    setSaving(true);
    try {
      await api.post("/api/profile/", {
        user_id: userId,
        name: form.name.trim() || undefined,
        github_handle: handles.github.trim() || undefined,
        leetcode_handle: handles.leetcode.trim() || undefined,
        codeforces_handle: handles.codeforces.trim() || undefined,
        resume: resume || undefined,
        github: github.data || undefined,
        leetcode: leetcode.data || undefined,
        codeforces: codeforces.data || undefined,
        self_assessment: skills,
        target_roles: [form.role, ...form.companies],
        target_companies: form.companies,
      });
      notify("success", "Profile saved. Opening your dashboard...");
      setTimeout(() => router.push("/dashboard"), 800);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Failed to save profile");
    } finally {
      setSaving(false);
    }
  };

  if (sessionError) {
    return (
      <main className="section-container py-14">
        <div className="surface-card mx-auto max-w-xl p-8 text-center">
          <AlertCircle size={26} className="mx-auto text-accent-danger" />
          <h1 className="mt-4 text-xl font-semibold text-text-primary">Couldn’t reach PlaceMentor API</h1>
          <p className="mt-2 text-sm text-text-secondary">{sessionError}</p>
          <p className="mt-2 text-xs text-text-muted">Make sure the backend is running on http://localhost:8000.</p>
          <button className="btn-primary mt-6" onClick={() => window.location.reload()}>Retry</button>
        </div>
      </main>
    );
  }

  return (
    <main className="section-container py-10 sm:py-14">
      <div className="mx-auto max-w-3xl">
        <div className="mb-8">
          <p className="text-sm font-medium text-accent-secondary">Get started</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-text-primary sm:text-4xl">
            Build your placement profile
          </h1>
          <p className="mt-3 text-base leading-7 text-text-secondary">
            We’ll analyze your resume and coding activity to identify your skill gaps and generate a focused 7-day plan.
          </p>
        </div>

        {/* Animated step indicator */}
        <div className="mb-8 grid grid-cols-3 gap-2 sm:gap-4">
          {steps.map((s) => {
            const active = step === s.id;
            const done = step > s.id;
            return (
              <div key={s.id} className="flex items-center gap-2 sm:gap-3">
                <motion.div
                  animate={{ scale: active ? 1.04 : 1 }}
                  transition={{ duration: 0.2 }}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-sm font-semibold transition-colors ${
                    done
                      ? "border-[rgba(100,181,138,0.4)] bg-[rgba(100,181,138,0.12)] text-accent-success"
                      : active
                      ? "border-[rgba(71,125,187,0.5)] bg-[rgba(71,125,187,0.15)] text-accent-light"
                      : "border-border-subtle bg-bg-secondary text-text-muted"
                  }`}
                >
                  {done ? <CheckCircle2 size={16} /> : s.id}
                </motion.div>
                <div className="min-w-0">
                  <p className={`text-sm font-medium ${active || done ? "text-text-primary" : "text-text-muted"}`}>
                    {s.title}
                  </p>
                  <p className="hidden text-xs text-text-muted sm:block">{s.description}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Progress rail */}
        <div className="mb-6 h-1 w-full overflow-hidden rounded-full bg-bg-secondary">
          <motion.div
            className="h-full rounded-full bg-accent-primary"
            animate={{ width: `${(step / 3) * 100}%` }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          />
        </div>

        <div className="surface-card p-5 sm:p-8">
          {!userId ? (
            <div className="space-y-4 py-6" aria-label="Initializing session">
              <div className="skeleton h-5 w-48" />
              <div className="skeleton h-32 w-full" />
              <div className="skeleton h-10 w-40" />
            </div>
          ) : (
            <AnimatePresence mode="wait">
              {step === 1 && (
                <motion.div
                  key="step1"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                >
                  <h2 className="text-lg font-semibold text-text-primary">Upload your resume</h2>
                  <p className="mt-1.5 text-sm text-text-secondary">
                    Gemini extracts skills, education, projects, and experience into a validated profile.
                  </p>

                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f) uploadResume(f);
                    }}
                    className={`mt-6 rounded-card border border-dashed px-6 py-10 text-center transition-colors ${
                      isDragging
                        ? "border-accent-secondary bg-[rgba(71,125,187,0.12)]"
                        : "border-border-strong bg-bg-secondary/40 hover:bg-bg-secondary/70"
                    }`}
                  >
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] border border-border-subtle bg-bg-elevated text-accent-secondary">
                      {resumeLoading ? (
                        <Loader2 size={22} className="animate-spin" />
                      ) : resumeFile ? (
                        <FileText size={22} />
                      ) : (
                        <Upload size={22} />
                      )}
                    </div>
                    <p className="mt-4 text-sm font-medium text-text-primary">
                      {resumeLoading
                        ? "Analyzing resume with Gemini..."
                        : resumeFile
                        ? resumeFile
                        : "Drop your resume here, or click to browse"}
                    </p>
                    <p className="mt-1.5 text-xs text-text-muted">PDF, DOCX, or TXT · up to 5MB</p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.doc,.docx,.txt,.md"
                      className="hidden"
                      aria-label="Upload resume"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadResume(f);
                        e.target.value = "";
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={resumeLoading}
                      className="btn-secondary mt-4 !py-2"
                    >
                      {resumeFile ? "Choose another file" : "Select file"}
                    </button>
                  </div>

                  {resumeLoading && (
                    <div className="mt-5 space-y-3 rounded-[12px] border border-border-subtle bg-bg-secondary/40 p-4">
                      <div className="skeleton h-4 w-44" />
                      <div className="flex flex-wrap gap-2">
                        {[1, 2, 3, 4, 5].map((n) => <div key={n} className="skeleton h-6 w-20 rounded-pill" />)}
                      </div>
                    </div>
                  )}

                  {resume && (
                    <motion.div
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-5 rounded-[12px] border border-border-subtle bg-bg-secondary/40 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-medium text-text-primary">
                          {resume.extraction_method === "gemini" ? (
                            <>
                              <Sparkles size={15} className="text-accent-secondary" />
                              Gemini structured extraction
                            </>
                          ) : (
                            <>
                              <AlertCircle size={15} className="text-accent-warning" />
                              Basic extraction fallback
                            </>
                          )}
                        </div>
                        <span className="text-xs text-text-muted">
                          {resume.education.length} education · {resume.projects.length} projects ·{" "}
                          {resume.experience.length} experience
                        </span>
                      </div>
                      {resume.warning ? (
                        <p className="mt-2 text-xs text-accent-warning">{resume.warning}</p>
                      ) : null}
                      <p className="mt-3 text-xs font-medium uppercase tracking-wider text-text-muted">
                        Extracted skills ({resume.skills.length})
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {resume.skills.map((skill) => (
                          <span key={skill} className="badge border-border-strong bg-bg-elevated text-text-secondary">
                            {skill}
                          </span>
                        ))}
                      </div>
                      {resume.raw_summary ? (
                        <p className="mt-4 text-sm leading-6 text-text-secondary">{resume.raw_summary}</p>
                      ) : null}
                    </motion.div>
                  )}
                </motion.div>
              )}

              {step === 2 && (
                <motion.div
                  key="step2"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                >
                  <h2 className="text-lg font-semibold text-text-primary">Connect your coding profiles</h2>
                  <p className="mt-1.5 text-sm text-text-secondary">
                    Handles are validated live. If an external API is unavailable, we’ll note it and continue.
                  </p>

                  <div className="mt-6 space-y-5">
                    {/* GitHub */}
                    <div>
                      <label htmlFor="github-handle" className="mb-2 flex items-center gap-2 text-sm font-medium text-text-primary">
                        <Github size={15} className="text-text-muted" /> GitHub username
                      </label>
                      <div className="relative">
                        <input
                          id="github-handle"
                          className="input-field pr-10"
                          placeholder="e.g. octocat"
                          value={handles.github}
                          onChange={(e) => setHandles({ ...handles, github: e.target.value })}
                        />
                        <StatusIcon loading={github.loading} error={github.error} ok={Boolean(github.data?.available)} />
                      </div>
                      <ValidationNote
                        error={github.error}
                        ok={github.data?.available ? `${github.data.public_repos} repos · ${github.data.total_stars} stars · ${github.data.commits_last_90_days} commits (90d)` : ""}
                        loading={github.loading}
                      />
                      {github.data?.top_languages?.length ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {github.data.top_languages.slice(0, 5).map((lang) => (
                            <span key={lang} className="badge border-border-subtle bg-bg-secondary text-text-muted">{lang}</span>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    {/* LeetCode */}
                    <div>
                      <label htmlFor="leetcode-handle" className="mb-2 flex items-center gap-2 text-sm font-medium text-text-primary">
                        <Code2 size={15} className="text-text-muted" /> LeetCode handle
                      </label>
                      <div className="relative">
                        <input
                          id="leetcode-handle"
                          className="input-field pr-10"
                          placeholder="e.g. your_handle"
                          value={handles.leetcode}
                          onChange={(e) => setHandles({ ...handles, leetcode: e.target.value })}
                        />
                        <StatusIcon loading={leetcode.loading} error={leetcode.error} ok={Boolean(leetcode.data?.available)} />
                      </div>
                      <ValidationNote
                        error={leetcode.error}
                        ok={leetcode.data?.available ? `${leetcode.data.total_solved} solved · ${leetcode.data.easy_solved}E / ${leetcode.data.medium_solved}M / ${leetcode.data.hard_solved}H` : ""}
                        loading={leetcode.loading}
                      />
                    </div>

                    {/* Codeforces */}
                    <div>
                      <label htmlFor="codeforces-handle" className="mb-2 flex items-center gap-2 text-sm font-medium text-text-primary">
                        <Code2 size={15} className="text-text-muted" /> Codeforces handle
                      </label>
                      <div className="relative">
                        <input
                          id="codeforces-handle"
                          className="input-field pr-10"
                          placeholder="e.g. tourist"
                          value={handles.codeforces}
                          onChange={(e) => setHandles({ ...handles, codeforces: e.target.value })}
                        />
                        <StatusIcon loading={codeforces.loading} error={codeforces.error} ok={Boolean(codeforces.data?.available)} />
                      </div>
                      <ValidationNote
                        error={codeforces.error}
                        ok={codeforces.data?.available ? `Rating ${codeforces.data.rating ?? "unrated"} · ${codeforces.data.problems_solved} problems solved` : ""}
                        loading={codeforces.loading}
                      />
                    </div>
                  </div>
                </motion.div>
              )}

              {step === 3 && (
                <motion.div
                  key="step3"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                >
                  <h2 className="text-lg font-semibold text-text-primary">Goals & self-assessment</h2>
                  <p className="mt-1.5 text-sm text-text-secondary">
                    Select up to three target companies and calibrate your starting confidence.
                  </p>

                  <div className="mt-6 space-y-6">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-2 block text-sm font-medium text-text-primary">Your name</span>
                        <input
                          className="input-field"
                          placeholder="e.g. Ananya Sharma"
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                        />
                      </label>
                      <label className="block">
                        <span className="mb-2 block text-sm font-medium text-text-primary">Target role</span>
                        <select
                          className="input-field"
                          value={form.role}
                          onChange={(e) => setForm({ ...form, role: e.target.value })}
                        >
                          <option>Software Engineer</option>
                          <option>Backend Engineer</option>
                          <option>Frontend Engineer</option>
                          <option>Data Analyst</option>
                          <option>SDE Intern</option>
                        </select>
                      </label>
                    </div>

                    <div>
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-sm font-medium text-text-primary">
                          <Building2 size={15} className="text-text-muted" /> Target companies
                        </span>
                        <span className="text-xs text-text-muted">{form.companies.length} / 3 selected</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {TARGET_COMPANIES.map((company) => {
                          const selected = form.companies.includes(company);
                          return (
                            <button
                              key={company}
                              type="button"
                              onClick={() => toggleCompany(company)}
                              aria-pressed={selected}
                              className={`rounded-[10px] border px-3 py-2.5 text-sm font-medium transition-colors ${
                                selected
                                  ? "border-accent-primary/50 bg-[rgba(71,125,187,0.15)] text-text-primary"
                                  : "border-border-subtle bg-bg-secondary/40 text-text-secondary hover:bg-bg-secondary/70"
                              }`}
                            >
                              {company}
                            </button>
                          );
                        })}
                      </div>
                      {form.companies.length === 0 ? (
                        <p className="mt-2 text-xs text-accent-warning">Select at least one target company.</p>
                      ) : null}
                    </div>

                    <div className="space-y-5 border-t border-border-subtle pt-5">
                      {[
                        { key: "dsa", label: "Data Structures & Algorithms" },
                        { key: "systemDesign", label: "System Design" },
                        { key: "csFundamentals", label: "CS Fundamentals" },
                        { key: "communication", label: "Communication & Behavioral" },
                      ].map((item) => {
                        const value = skills[item.key as keyof typeof skills];
                        return (
                          <div key={item.key}>
                            <div className="mb-2 flex items-center justify-between gap-4">
                              <span className="text-sm font-medium text-text-primary">{item.label}</span>
                              <span className="font-mono text-sm text-text-muted">{value}%</span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={value}
                              onChange={(e) => setSkills({ ...skills, [item.key]: Number(e.target.value) })}
                              className="range-input w-full"
                              aria-label={item.label}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          )}

          <div className="mt-8 flex items-center justify-between gap-3 border-t border-border-subtle pt-5">
            <button
              type="button"
              onClick={back}
              disabled={step === 1 || saving}
              className="btn-secondary disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ChevronLeft size={16} />
              Back
            </button>
            {step < 3 ? (
              <button
                type="button"
                onClick={next}
                disabled={step === 1 && (!resume || resumeLoading)}
                className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                Continue
                <ChevronRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={finishSetup}
                disabled={saving || form.companies.length === 0}
                className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : null}
                {saving ? "Saving profile..." : "Finish setup"}
                {!saving ? <ChevronRight size={16} /> : null}
              </button>
            )}
          </div>
        </div>

        {step === 1 ? (
          <p className="mt-4 text-xs text-text-muted">
            Your resume is analyzed with Gemini in structured JSON mode. If Gemini is unavailable, a basic local
            extraction is used and clearly flagged.
          </p>
        ) : null}
      </div>

      {toast ? (
        <div className="fixed bottom-5 right-5 z-50 w-[min(380px,calc(100vw-2rem))]">
          <Toast tone={toast.tone} message={toast.message} onClose={() => setToast(null)} />
        </div>
      ) : null}
    </main>
  );

  function back() {
    setStep((s) => Math.max(1, s - 1));
  }

  function next() {
    setStep((s) => Math.min(3, s + 1));
  }
}

function StatusIcon({ loading, error, ok }: { loading: boolean; error: string; ok: boolean }) {
  if (loading) {
    return <Loader2 size={16} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-accent-secondary" />;
  }
  if (error) {
    return <AlertCircle size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-accent-warning" />;
  }
  if (ok) {
    return <CheckCircle2 size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-accent-success" />;
  }
  return null;
}

function ValidationNote({ error, ok, loading }: { error: string; ok: string; loading: boolean }) {
  if (loading) return <p className="mt-1.5 text-xs text-text-muted">Checking profile…</p>;
  if (error) return <p className="mt-1.5 text-xs text-accent-warning">{error}</p>;
  if (ok) return <p className="mt-1.5 text-xs text-accent-success">{ok}</p>;
  return null;
}
