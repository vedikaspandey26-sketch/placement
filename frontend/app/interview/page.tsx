"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Code2,
  Layers,
  Loader2,
  MessageSquare,
  Mic,
  Send,
  Sparkles,
  User,
} from "lucide-react";
import { api } from "@/lib/api";
import { easeOutProfessional } from "@/lib/motion";
import ScoreCard, { type InterviewScores } from "@/components/ScoreCard";
import { Toast, type ToastTone } from "@/components/Toast";
import { ProtectedRoute } from "@/components/ProtectedRoute";

type InterviewType = "dsa" | "system_design" | "behavioral";

type TranscriptTurn = {
  role: "interviewer" | "candidate";
  content: string;
  topic?: string;
  question_index?: number;
  evaluation_note?: string;
};

type InterviewOut = {
  id: number;
  user_id: number;
  interview_type: InterviewType;
  status: "in_progress" | "completed";
  transcript: TranscriptTurn[] | null;
  scores: InterviewScores | null;
  feedback: string;
};

type Me = { id: number; name?: string; email?: string };

const INTERVIEW_TYPES: { id: InterviewType; label: string; desc: string; icon: typeof Code2 }[] = [
  { id: "dsa", label: "DSA", desc: "Algorithms, complexity & edge cases", icon: Code2 },
  { id: "system_design", label: "System Design", desc: "APIs, scaling & trade-offs", icon: Layers },
  { id: "behavioral", label: "Behavioral", desc: "STAR stories & leadership", icon: MessageSquare },
];

const MAX_QUESTIONS = 5;

export default function InterviewPage() {
  const reduceMotion = useReducedMotion();
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedType, setSelectedType] = useState<InterviewType>("dsa");
  const [session, setSession] = useState<InterviewOut | null>(null);
  const [answer, setAnswer] = useState("");
  const [starting, setStarting] = useState(false);
  const [sending, setSending] = useState(false);
  const [ending, setEnding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ tone: ToastTone; message: string } | null>(null);

  const notify = useCallback((tone: ToastTone, message: string) => {
    setToast({ tone, message });
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const identity = await api.get<Me>("/api/auth/me");
        if (!active) return;
        setMe(identity);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Could not load your session.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleStart = async () => {
    if (!me) return;
    setStarting(true);
    setError(null);
    try {
      const started = await api.post<InterviewOut>("/api/interview/start", {
        user_id: me.id,
        type: selectedType,
      });
      setSession(started);
      setAnswer("");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to start mock interview";
      setError(msg);
      notify("error", msg);
    } finally {
      setStarting(false);
    }
  };

  const handleSendAnswer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!session || !answer.trim()) return;
    setSending(true);
    try {
      const updated = await api.post<InterviewOut>("/api/interview/answer", {
        interview_id: session.id,
        answer: answer.trim(),
      });
      setSession(updated);
      setAnswer("");
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not submit answer");
    } finally {
      setSending(false);
    }
  };

  const handleEnd = async () => {
    if (!session) return;
    setEnding(true);
    try {
      const completed = await api.post<InterviewOut>("/api/interview/end", {
        interview_id: session.id,
      });
      setSession(completed);
      notify("success", "Interview scored and saved.");
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "Could not score interview");
    } finally {
      setEnding(false);
    }
  };

  const transcript = session?.transcript || [];
  const questionCount = transcript.filter((t) => t.role === "interviewer").length;
  const progressPct = Math.min(100, Math.round((questionCount / MAX_QUESTIONS) * 100));

  return (
    <ProtectedRoute>
    <main className="section-container py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-accent-secondary">Mock Interview</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight text-text-primary">
            Practice with AI feedback
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
            Questions are tailored to your skill gaps and target companies. Answer follow-ups, then end to get a 0–10 scorecard.
          </p>
        </div>

        {session ? (
          <div className="flex flex-wrap items-center gap-2.5">
            {session.status === "in_progress" ? (
              <button
                type="button"
                onClick={() => void handleEnd()}
                disabled={ending}
                className="btn-primary disabled:opacity-60"
              >
                {ending ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
                {ending ? "Scoring…" : "End & score interview"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSession(null);
                  setAnswer("");
                }}
                className="btn-primary"
              >
                <Sparkles size={15} />
                Start another interview
              </button>
            )}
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
        <div className="surface-card space-y-4 p-8" aria-label="Loading interview">
          <div className="skeleton h-6 w-48" />
          <div className="skeleton h-28 w-full" />
        </div>
      ) : !session ? (
        <div className="surface-card p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-[12px] border border-border-strong bg-bg-secondary text-accent-secondary">
              <Mic size={20} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-text-primary">Choose your interview round</h2>
              <p className="text-sm text-text-secondary">Select a focus area and start a 5-question interactive round.</p>
            </div>
          </div>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {INTERVIEW_TYPES.map((item) => {
              const Icon = item.icon;
              const active = selectedType === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedType(item.id)}
                  aria-pressed={active}
                  className={`rounded-[14px] border p-4 text-left transition-colors ${
                    active
                      ? "border-accent-primary/60 bg-[rgba(71,125,187,0.16)]"
                      : "border-border-subtle bg-bg-secondary/40 hover:border-border-strong"
                  }`}
                >
                  <Icon size={18} className={active ? "text-accent-light" : "text-text-muted"} />
                  <p className="mt-3 text-sm font-semibold text-text-primary">{item.label}</p>
                  <p className="mt-1 text-xs leading-5 text-text-secondary">{item.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleStart()}
              disabled={starting || !me}
              className="btn-primary disabled:opacity-60"
            >
              {starting ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
              {starting ? "Preparing question…" : "Start mock interview"}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Progress indicator */}
          <div className="surface-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-text-primary">
                {session.interview_type.replace("_", " ").toUpperCase()} Round · Question {Math.min(questionCount, MAX_QUESTIONS)} of {MAX_QUESTIONS}
              </span>
              <span className="font-mono text-text-muted">{progressPct}%</span>
            </div>
            <div
              className="mt-2.5 h-2 w-full overflow-hidden rounded-pill"
              style={{ backgroundColor: "var(--bg-secondary)" }}
            >
              <motion.div
                initial={reduceMotion ? false : { width: 0 }}
                animate={{ width: `${progressPct}%` }}
                transition={{ duration: 0.4, ease: easeOutProfessional }}
                className="h-full rounded-pill bg-accent-primary"
              />
            </div>
          </div>

          {/* Scorecard when completed */}
          {session.status === "completed" && session.scores ? (
            <ScoreCard
              scores={session.scores}
              feedback={session.feedback}
              interviewType={session.interview_type}
            />
          ) : null}

          {/* Chat-style transcript */}
          <section className="surface-card p-5 sm:p-6" aria-label="Interview transcript">
            <div className="space-y-4">
              {transcript.map((turn, idx) => {
                const isInterviewer = turn.role === "interviewer";
                return (
                  <div
                    key={idx}
                    className={`flex gap-3 ${isInterviewer ? "items-start" : "items-start justify-end"}`}
                  >
                    {isInterviewer ? (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-border-strong bg-bg-secondary text-accent-secondary">
                        <Bot size={16} />
                      </div>
                    ) : null}

                    <div
                      className={`max-w-[85%] rounded-[14px] border p-4 text-sm leading-6 ${
                        isInterviewer
                          ? "border-border-subtle bg-bg-secondary/50 text-text-primary"
                          : "border-accent-primary/40 bg-[rgba(71,125,187,0.14)] text-text-primary"
                      }`}
                    >
                      {turn.evaluation_note ? (
                        <p className="mb-2 border-b border-border-subtle pb-2 text-xs text-accent-light">
                          {turn.evaluation_note}
                        </p>
                      ) : null}
                      <p className="whitespace-pre-wrap">{turn.content}</p>
                    </div>

                    {!isInterviewer ? (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] border border-border-strong bg-bg-elevated text-text-secondary">
                        <User size={16} />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            {session.status === "in_progress" ? (
              <form onSubmit={handleSendAnswer} className="mt-6 border-t border-border-subtle pt-5">
                <label htmlFor="interview-answer" className="mb-2 block text-xs font-medium uppercase tracking-wider text-text-muted">
                  Your response
                </label>
                <textarea
                  id="interview-answer"
                  rows={4}
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Explain your approach, complexity, trade-offs, and edge cases…"
                  className="input-field"
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-text-muted">
                    {questionCount >= MAX_QUESTIONS
                      ? "Final question reached — submit or click End & score interview."
                      : "Submit to receive a targeted follow-up question."}
                  </span>
                  <button
                    type="submit"
                    disabled={sending || !answer.trim()}
                    className="btn-primary disabled:opacity-60"
                  >
                    {sending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                    {sending ? "Evaluating…" : "Send answer"}
                  </button>
                </div>
              </form>
            ) : null}
          </section>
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
