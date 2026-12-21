"use client";

import { useEffect, useState } from "react";
import { Check, FileSearch, Loader2, PenLine, ShieldCheck } from "lucide-react";
import type { PipelineStage } from "@/lib/schemas";
import { cn } from "@/lib/utils";

type StepKey = "searching" | "drafting" | "checking";

const STEPS: {
  key: StepKey;
  label: string;
  detail: (clauses?: number) => string;
  icon: typeof FileSearch;
}[] = [
  {
    key: "searching",
    label: "Searching the regulations",
    detail: (n) =>
      n
        ? `Keyword + meaning search across ${n.toLocaleString("en-IN")} indexed clauses`
        : "Keyword + meaning search across every indexed clause",
    icon: FileSearch,
  },
  {
    key: "drafting",
    label: "Drafting a cited answer",
    detail: () => "Each statement must quote the clause it relies on",
    icon: PenLine,
  },
  {
    key: "checking",
    label: "Verifying every quote",
    detail: () => "Code matches each quote word-for-word against the source text",
    icon: ShieldCheck,
  },
];

function stepIndex(stage: PipelineStage): number {
  if (stage === "repairing") return 1; // loops back through drafting → checking
  if (stage === "done") return STEPS.length;
  return STEPS.findIndex((s) => s.key === stage);
}

export function ProgressSteps({
  stage,
  attempt,
  clauses,
}: {
  stage: PipelineStage;
  attempt?: number;
  clauses?: number;
}) {
  const current = stepIndex(stage);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <div className="space-y-4" aria-live="polite">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-navy">Working on it</p>
        <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground tabular-nums">
          {elapsed}s
        </span>
      </div>
      <ol className="relative space-y-4">
        {STEPS.map((s, i) => {
          const done = i < current;
          const active = i === current;
          const Icon = s.icon;
          const label =
            s.key === "drafting" && stage === "repairing" && attempt
              ? `Fixing citations that didn't match (attempt ${attempt - 1} of 2)`
              : s.label;
          return (
            <li key={s.key} className="relative flex gap-3">
              {i < STEPS.length - 1 ? (
                <span
                  className={cn(
                    "absolute top-8 left-[15px] h-[calc(100%-16px)] w-px",
                    done ? "bg-verified/50" : "bg-border",
                  )}
                  aria-hidden
                />
              ) : null}
              <span
                className={cn(
                  "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border transition-colors",
                  done && "border-verified/30 bg-verified/10 text-verified",
                  active && "border-primary bg-primary text-primary-foreground shadow-md",
                  !done && !active && "bg-card text-muted-foreground/60",
                )}
              >
                {done ? (
                  <Check className="size-4" aria-hidden />
                ) : active ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Icon className="size-4" aria-hidden />
                )}
              </span>
              <div className="pt-1">
                <p
                  className={cn(
                    "text-sm",
                    active ? "font-medium text-foreground" : "text-muted-foreground",
                  )}
                >
                  {label}
                </p>
                <p className="text-xs text-muted-foreground">{s.detail(clauses)}</p>
              </div>
            </li>
          );
        })}
      </ol>
      <div className="space-y-2 pt-1" aria-hidden>
        <div className="h-3 w-11/12 animate-pulse rounded bg-muted" />
        <div className="h-3 w-9/12 animate-pulse rounded bg-muted" />
        <div className="h-3 w-10/12 animate-pulse rounded bg-muted" />
      </div>
    </div>
  );
}
