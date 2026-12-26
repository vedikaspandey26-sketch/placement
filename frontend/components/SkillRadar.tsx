"use client";

import { motion, useReducedMotion } from "framer-motion";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { easeOutProfessional } from "@/lib/motion";

export type SkillRadarDatum = {
  skill: string;
  proficiency: number;
  severity: "critical" | "moderate" | "strong";
  reason?: string;
};

type SkillRadarProps = {
  data: SkillRadarDatum[];
  readiness: number;
};

const SEVERITY_LABEL: Record<SkillRadarDatum["severity"], string> = {
  critical: "Critical",
  moderate: "Moderate",
  strong: "Strong",
};

function RadarTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: SkillRadarDatum }>;
}) {
  if (!active || !payload?.length) return null;
  const item = payload[0].payload;
  return (
    <div
      className="rounded-[10px] px-3 py-2 text-xs shadow-card"
      style={{
        backgroundColor: "var(--bg-elevated)",
        border: "1px solid var(--border-strong)",
      }}
    >
      <p className="font-semibold text-text-primary">{item.skill}</p>
      <p className="mt-1 text-text-secondary">
        Readiness <span className="font-mono text-text-primary">{item.proficiency}%</span> ·{" "}
        <span
          style={{
            color:
              item.severity === "critical"
                ? "var(--accent-danger)"
                : item.severity === "strong"
                ? "var(--accent-success)"
                : "var(--accent-warning)",
          }}
        >
          {SEVERITY_LABEL[item.severity]}
        </span>
      </p>
      {item.reason ? <p className="mt-1.5 max-w-[240px] leading-5 text-text-muted">{item.reason}</p> : null}
    </div>
  );
}

export default function SkillRadar({ data, readiness }: SkillRadarProps) {
  const reduceMotion = useReducedMotion();

  if (!data.length) {
    return (
      <div className="surface-card flex h-[380px] items-center justify-center p-6 text-sm text-text-muted">
        Complete your profile to generate a skill radar.
      </div>
    );
  }

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, scale: 0.97 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.5, ease: easeOutProfessional }}
      className="surface-card relative p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">Skill radar</h2>
          <p className="mt-1 text-sm text-text-secondary">Your readiness against target company bars.</p>
        </div>
        <span className="badge border-border-subtle bg-bg-secondary text-text-muted">
          {data.length} skill areas
        </span>
      </div>

      <div className="relative mt-2 h-[330px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <RadarChart data={data} outerRadius="72%" cx="50%" cy="50%">
            <PolarGrid stroke="var(--border-strong)" strokeDasharray="3 3" />
            <PolarAngleAxis
              dataKey="skill"
              tickFormatter={(skill: string) =>
                skill === "Data Structures & Algorithms"
                  ? "DSA"
                  : skill === "Communication"
                    ? "Comms"
                    : skill.length > 14
                      ? `${skill.slice(0, 12)}…`
                      : skill
              }
              tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
              tickLine={false}
            />
            <PolarRadiusAxis
              angle={90}
              domain={[0, 100]}
              tickCount={5}
              tick={{ fill: "var(--text-muted)", fontSize: 10 }}
              axisLine={false}
            />
            <Tooltip content={<RadarTooltip />} />
            <Radar
              name="Readiness"
              dataKey="proficiency"
              stroke="var(--accent-secondary)"
              strokeWidth={2}
              fill="var(--accent-primary)"
              fillOpacity={0.34}
              dot={{ r: 3, fill: "var(--accent-light)", stroke: "var(--accent-secondary)", strokeWidth: 1 }}
              activeDot={{ r: 5, fill: "var(--accent-light)", stroke: "var(--accent-secondary)", strokeWidth: 2 }}
              isAnimationActive={!reduceMotion}
              animationDuration={900}
              animationEasing="ease-out"
            />
          </RadarChart>
        </ResponsiveContainer>

        {/* Center readiness label */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            className="flex h-20 w-20 flex-col items-center justify-center rounded-full shadow-soft"
            style={{
              backgroundColor: "var(--bg-elevated)",
              border: "1px solid var(--border-strong)",
            }}
          >
            <span className="font-mono text-xl font-semibold text-text-primary">{readiness}%</span>
            <span className="text-[10px] font-medium uppercase tracking-wider text-text-muted">Ready</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
