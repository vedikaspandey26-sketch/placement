"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { ApiError, api } from "@/lib/api";
import { easeOutProfessional } from "@/lib/motion";
import ProgressTracker from "@/components/ProgressTracker";
import TaskCard, { type PlanTask } from "@/components/TaskCard";
import { Toast, type ToastTone } from "@/components/Toast";
import { ProtectedRoute } from "@/components/ProtectedRoute";

type QuizQuestion = {
  id: string;
  skill: string;
  question: string;
  options: string[];
};

type PlanOut = {
  id: number;
  user_id: number;
  week_start: string;
  status: string;
  summary: string;
  tasks: PlanTask[];
  completion_pct: number;
  tasks_completed: number;
  tasks_total: number;
  quiz_avg: number | null;
  quiz_attempts: number;
  replan_reason: string;
  method: string;
  quiz: QuizQuestion[];
};

type PlanVerifyResponse = {
  plan: PlanOut;
  completion_pct: number;
  quiz_avg: number | null;
  needs_replan: boolean;
  replanned: boolean;
  replan_reason: string;
  verification_id: number;
};

type QuizQuestionFeedback = {
  question_id: string;
  skill: string;
  selected_index: number;
  correct_index: number;
  is_correct: boolean;
  explanation: string;
};

type QuizSubmitResponse = {
  verification_id: number;
  plan_id: number | null;
  score: number;
  correct_count: number;
  total_questions: number;
  quiz_avg: number;
  completion_pct: number;
  replan_recommended: boolean;
  replan_reason: string;
  feedback: QuizQuestionFeedback[];
};

type Me = { id: number; name?: string; email?: string };

export default function PlanPage() {
  const reduceMotion = useReducedMotion();
  const [me, setMe] = useState<Me | null>(null);
  const [plan, setPlan] = useState<PlanOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ tone: ToastTone; message: string } | null>(null);

  const [quizOpen, setQuizOpen] = useState(false);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [quizResult, setQuizResult] = useState<QuizSubmitResponse | null>(null);
  const planLoadId = useRef(0);

  const notify = useCallback((tone: ToastTone, message: string) => {
    setToast({ tone, message });
  }, []);

  const loadPlan = useCallback(async () => {
    const requestId = ++planLoadId.current;
    setLoading(true);
    setError(null);
    setMe(null);
    setPlan(null);
    setSelectedDay(null);
    setQuizOpen(false);
    setAnswers({});
    setQuizResult(null);
    try {
      const identity = await api.get<Me>("/api/auth/me");
      if (requestId !== planLoadId.current) return;
      setMe(identity);
      try {
        const data = await api.get<PlanOut>(`/api/plan/${identity.id}`);
        if (requestId === planLoadId.current) setPlan(data);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          if (requestId === planLoadId.current) setPlan(null);
        } else {
          throw err;
        }
      }
    } catch (e) {
      if (requestId === planLoadId.current) {
        setError(e instanceof Error ? e.message : "Could not load your 7-day plan.");
      }
    } finally {
      if (requestId === planLoadId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlan();
    return () => {
      planLoadId.current += 1;
    };
  }, [loadPlan]);

  const handleGenerate = async () => {
    if (!me) return;
    setGenerating(true);
    setError(null);
    try {
      const created = await api.post<PlanOut>("/api/plan/generate", { user_id: me.id });
      setPlan(created);
      setSelectedDay(null);
      setQuizResult(null);
      setAnswers({});
      notify("success", `Generated your 7-day plan (${created.tasks_total} tasks).`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to generate plan";
      setError(msg);
      notify("error", msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleToggleTask = async (task: PlanTask) => {
    if (!plan) return;
    const nextDone = !task.is_done;
    const prevTasks = plan.tasks;
    const updatedTasks = plan.tasks.map((t) => (t.id === task.id ? { ...t, is_done: nextDone } : t));
    const completed = updatedTasks.filter((t) => t.is_done).length;
    const pct = updatedTasks.length ? Math.round((completed / updatedTasks.length) * 1000) / 10 : 0;

    setPlan({ ...plan, tasks: updatedTasks, tasks_completed: completed, completion_pct: pct });
    setTogglingId(task.id);
    try {
      await api.post(`/api/plan/task/${task.id}/toggle`, { is_done: nextDone });
    } catch (e) {
      setPlan({
        ...plan,
        tasks: prevTasks,
        tasks_completed: prevTasks.filter((t) => t.is_done).length,
        completion_pct: plan.completion_pct,
      });
      notify("error", e instanceof Error ? e.message : "Could not update task status");
    } finally {
      setTogglingId(null);
    }
  };

  const handleVerify = async () => {
    if (!me || !plan) return;
    setVerifying(true);
    try {
      const res = await api.post<PlanVerifyResponse>("/api/plan/verify", {
        user_id: me.id,
        plan_id: plan.id,
      });
      setPlan(res.plan);
      if (res.replanned) {
        setQuizResult(null);
        setAnswers({});
        setSelectedDay(null);
        notify("info", `Plan adapted by LangGraph: ${res.replan_reason}.`);
      } else {
        notify("success", `Verified (${Math.round(res.completion_pct)}% complete). You're on track.`);
      }
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Verification failed");
    } finally {
      setVerifying(false);
    }
  };

  const handleSubmitQuiz = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!me || !plan || !plan.quiz.length) return;
    const payloadAnswers = plan.quiz
      .filter((q) => answers[q.id] !== undefined)
      .map((q) => ({ question_id: q.id, selected_index: answers[q.id] }));
    if (payloadAnswers.length < plan.quiz.length) {
      notify("error", "Please answer all quiz questions before submitting.");
      return;
    }

    setQuizSubmitting(true);
    try {
      const res = await api.post<QuizSubmitResponse>("/api/quiz/submit", {
        user_id: me.id,
        plan_id: plan.id,
        answers: payloadAnswers,
      });
      setQuizResult(res);
      setPlan((prev) =>
        prev
          ? {
              ...prev,
              quiz_avg: res.quiz_avg,
              quiz_attempts: prev.quiz_attempts + 1,
            }
          : prev
      );
      notify(
        res.replan_recommended ? "info" : "success",
        `Quiz scored ${Math.round(res.score)}% (${res.correct_count}/${res.total_questions}).`
      );
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Quiz submission failed");
    } finally {
      setQuizSubmitting(false);
    }
  };

  const groupedDays = useMemo(() => {
    if (!plan) return [];
    const days = selectedDay ? [selectedDay] : [1, 2, 3, 4, 5, 6, 7];
    return days
      .map((day) => ({
        day,
        tasks: plan.tasks.filter((t) => t.day === day),
      }))
      .filter((g) => g.tasks.length > 0);
  }, [plan, selectedDay]);

  return (
    <ProtectedRoute>
    <main className="section-container py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-accent-secondary">My Plan</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-text-primary">
            Your 7-day placement plan
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
            {plan
              ? plan.summary
              : "A focused 7-day roadmap generated by LangGraph from your skill gaps and target companies."}
          </p>
        </div>

        {plan ? (
          <div className="flex flex-wrap items-center gap-2.5">
            {plan.quiz.length > 0 && (
              <button
                type="button"
                onClick={() => setQuizOpen((v) => !v)}
                className="btn-secondary"
              >
                <ClipboardCheck size={15} />
                {quizOpen ? "Hide quiz" : "Take checkpoint quiz"}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleVerify()}
              disabled={verifying}
              className="btn-primary disabled:opacity-60"
            >
              {verifying ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
              {verifying ? "Verifying…" : "Verify & adapt"}
            </button>
            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={generating}
              className="btn-secondary disabled:opacity-60"
              title="Generate a fresh 7-day plan"
            >
              <RefreshCw size={15} className={generating ? "animate-spin" : ""} />
              Regenerate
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
          {!me ? (
            <Link href="/onboarding" className="ml-auto underline">
              Complete onboarding
            </Link>
          ) : null}
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-6" aria-label="Loading plan">
          <div className="surface-card p-6">
            <div className="skeleton h-6 w-48" />
            <div className="skeleton mt-4 h-3 w-full" />
            <div className="mt-5 flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="skeleton h-7 w-20 rounded-pill" />
              ))}
            </div>
          </div>
          <div className="surface-card space-y-4 p-6">
            <div className="skeleton h-5 w-32" />
            <div className="skeleton h-24 w-full" />
            <div className="skeleton h-24 w-full" />
          </div>
        </div>
      ) : !plan ? (
        <div className="surface-card p-8 sm:p-10">
          <div className="flex flex-col items-start gap-5">
            <div className="flex h-12 w-12 items-center justify-center rounded-[12px] border border-border-strong bg-bg-secondary text-accent-secondary">
              <CalendarDays size={22} />
            </div>
            <div>
              <h2 className="text-xl font-semibold text-text-primary">No 7-day plan generated yet</h2>
              <p className="mt-2 max-w-xl text-sm leading-6 text-text-secondary">
                Generate a personalized 7-day plan tailored to your skill gaps and target companies. You can check off
                tasks daily, take a checkpoint quiz, and let LangGraph adapt the week if needed.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void handleGenerate()}
                disabled={generating || !me}
                className="btn-primary disabled:opacity-60"
              >
                {generating ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
                {generating ? "Generating plan…" : "Generate 7-day plan"}
              </button>
              <Link href="/dashboard" className="btn-secondary">
                View skill radar
                <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {plan.status === "replanned" && plan.replan_reason ? (
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: easeOutProfessional }}
              className="flex flex-wrap items-center gap-3 rounded-card border px-4 py-3 text-sm"
              style={{
                borderColor: "rgba(213, 173, 98, 0.38)",
                backgroundColor: "var(--bg-elevated)",
              }}
            >
              <ShieldAlert size={17} className="shrink-0 text-accent-warning" />
              <p className="text-text-secondary">
                <span className="font-medium text-text-primary">Adaptive replan active:</span> {plan.replan_reason}.
                Daily tasks have been trimmed and refocused.
              </p>
            </motion.div>
          ) : null}

          <ProgressTracker
            tasks={plan.tasks}
            completionPct={plan.completion_pct}
            quizAvg={plan.quiz_avg}
            quizAttempts={plan.quiz_attempts}
            status={plan.status}
            selectedDay={selectedDay}
            onSelectDay={setSelectedDay}
          />

          {quizOpen && plan.quiz.length > 0 ? (
            <motion.section
              initial={reduceMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, ease: easeOutProfessional }}
              className="surface-card p-5 sm:p-6"
              aria-label="Checkpoint quiz"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-text-primary">Checkpoint quiz</h2>
                  <p className="mt-1 text-sm text-text-secondary">
                    5 quick questions grounded in your top gap areas. Scoring below 70% recommends an adaptive replan.
                  </p>
                </div>
                <span className="badge border-border-subtle bg-bg-secondary text-text-muted">
                  {Object.keys(answers).length} / {plan.quiz.length} answered
                </span>
              </div>

              <form onSubmit={handleSubmitQuiz} className="mt-6 space-y-5">
                {plan.quiz.map((q, idx) => {
                  const fb = quizResult?.feedback.find((f) => f.question_id === q.id);
                  return (
                    <div
                      key={q.id}
                      className="rounded-[12px] border border-border-subtle bg-bg-secondary/40 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium uppercase tracking-wider text-accent-secondary">
                          Question {idx + 1} · {q.skill}
                        </span>
                        {fb ? (
                          <span
                            className="badge !py-0.5 !text-[11px]"
                            style={{
                              borderColor: fb.is_correct
                                ? "rgba(100, 181, 138, 0.4)"
                                : "rgba(216, 121, 121, 0.4)",
                              color: fb.is_correct ? "var(--accent-success)" : "var(--accent-danger)",
                            }}
                          >
                            {fb.is_correct ? "Correct" : "Needs review"}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-sm font-medium text-text-primary">{q.question}</p>
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {q.options.map((opt, optIdx) => {
                          const picked = answers[q.id] === optIdx;
                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                              className={`rounded-[10px] border px-3 py-2 text-left text-sm transition-colors ${
                                picked
                                  ? "border-accent-primary/60 bg-[rgba(71,125,187,0.18)] text-text-primary"
                                  : "border-border-subtle bg-bg-elevated text-text-secondary hover:border-border-strong"
                              }`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                      {fb ? (
                        <p className="mt-3 text-xs leading-5 text-text-secondary">{fb.explanation}</p>
                      ) : null}
                    </div>
                  );
                })}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="submit"
                    disabled={quizSubmitting}
                    className="btn-primary disabled:opacity-60"
                  >
                    {quizSubmitting ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                    {quizSubmitting ? "Grading…" : "Submit quiz"}
                  </button>
                  {quizResult ? (
                    <p className="text-sm text-text-secondary">
                      Score: <span className="font-mono font-semibold text-text-primary">{Math.round(quizResult.score)}%</span>
                      {" · "}Avg:{" "}
                      <span className="font-mono font-semibold text-text-primary">{Math.round(quizResult.quiz_avg)}%</span>
                    </p>
                  ) : null}
                  {quizResult?.replan_recommended ? (
                    <button
                      type="button"
                      onClick={() => void handleVerify()}
                      disabled={verifying}
                      className="btn-secondary"
                    >
                      <Sparkles size={15} />
                      Adapt plan now
                    </button>
                  ) : null}
                </div>
              </form>
            </motion.section>
          ) : null}

          <div className="space-y-6">
            {groupedDays.map((group) => {
              const doneInDay = group.tasks.filter((t) => t.is_done).length;
              return (
                <section key={group.day} className="surface-card p-5 sm:p-6">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-7 w-7 items-center justify-center rounded-[8px] border border-border-strong bg-bg-secondary font-mono text-xs font-semibold text-accent-light">
                        D{group.day}
                      </span>
                      <h2 className="text-base font-semibold text-text-primary">Day {group.day}</h2>
                    </div>
                    <span className="font-mono text-xs text-text-muted">
                      {doneInDay} / {group.tasks.length} done
                    </span>
                  </div>
                  <div className="space-y-3">
                    {group.tasks.map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        onToggle={(t) => void handleToggleTask(t)}
                        busy={togglingId === task.id}
                      />
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {toast ? (
        <div className="fixed bottom-5 right-5 z-50 w-[min(380px,calc(100vw-2rem))]">
          <Toast tone={toast.tone} message={toast.message} onClose={() => setToast(null)} />
        </div>
      ) : null}
    </main>
    </ProtectedRoute>
  );
}
